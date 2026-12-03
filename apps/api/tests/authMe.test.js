import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { SESSION_COOKIE_NAME } from '../src/config/auth.js'
import { hashSessionToken } from '../src/utils/sessionToken.js'

const token = Buffer.alloc(32, 13).toString('base64url')
const createdAt = new Date('2026-01-10T12:00:00.000Z')

function makePrisma({ sessionOverrides = {}, findError, findErrors = [], membershipError, membershipErrors = [], noSession = false, memberships = [] } = {}) {
  const session = {
    id: 'session-current',
    userId: 'user-1',
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    lastSeenAt: new Date(),
    revokedAt: null,
    user: {
      id: 'user-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      createdAt,
      passwordHash: '$argon2id$must-not-be-returned',
    },
    ...sessionOverrides,
  }
  const state = { lookups: [], updates: [], membershipLookups: [] }

  return {
    state,
    session: {
      async findUnique({ where, select }) {
        state.lookups.push({ where, select })
        const nextError = findErrors.shift() || findError
        if (nextError) throw nextError
        return noSession ? null : session
      },
      async updateMany(args) {
        state.updates.push(args)
        return { count: 1 }
      },
    },
    workspaceMember: {
      async findMany(args) {
        state.membershipLookups.push(args)
        const nextError = membershipErrors.shift() || membershipError
        if (nextError) throw nextError
        return memberships
      },
    },
  }
}

async function getMe({ prisma = makePrisma(), includeCookie = true, requestHeaders = {} } = {}) {
  const app = createApp({
    getPrismaClient: async () => prisma,
    requestLogger: (_req, _res, next) => next(),
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()

  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/auth/me`, {
      headers: { ...(includeCookie ? { cookie: `${SESSION_COOKIE_NAME}=${token}` } : {}), ...requestHeaders },
    })
    return {
      status: response.status,
      body: await response.json(),
      setCookie: response.headers.get('set-cookie'),
      etag: response.headers.get('etag'),
      cacheControl: response.headers.get('cache-control'),
      prisma,
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

async function getMeConcurrently(prisma = makePrisma()) {
  const app = createApp({ getPrismaClient: async () => prisma, requestLogger: (_req, _res, next) => next() })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  try {
    return await Promise.all([1, 2].map(async () => {
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/auth/me`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      })
      return { status: response.status, body: await response.json() }
    }))
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

test('GET /auth/me returns the safe identity for a valid authenticated session', async () => {
  const result = await getMe()

  assert.equal(result.status, 200)
  assert.deepEqual(result.body, {
    user: {
      id: 'user-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      createdAt: createdAt.toISOString(),
    },
    session: { expiresAt: result.body.session.expiresAt },
    workspaces: [],
  })
  assert.ok(Number.isFinite(Date.parse(result.body.session.expiresAt)))
  assert.equal(result.prisma.state.lookups.length, 1)
  assert.equal(result.prisma.state.updates.length, 0)
  assert.deepEqual(result.prisma.state.membershipLookups, [{
    where: { userId: 'user-1' },
    select: { workspace: { select: { id: true, name: true } } },
    orderBy: { joinedAt: 'asc' },
  }])
  assert.equal(result.setCookie, null)
})

test('GET /auth/me returns only workspace IDs and names for the authenticated user memberships', async () => {
  const result = await getMe({ prisma: makePrisma({ memberships: [
    { workspace: { id: 'workspace-1', name: 'Production', slug: 'production', createdAt, members: [] } },
    { workspace: { id: 'workspace-2', name: 'Staging', slug: 'staging', createdAt, members: [] } },
  ] }) })

  assert.equal(result.status, 200)
  assert.deepEqual(result.body.workspaces, [
    { id: 'workspace-1', name: 'Production' },
    { id: 'workspace-2', name: 'Staging' },
  ])
  assert.deepEqual(Object.keys(result.body.workspaces[0]).sort(), ['id', 'name'])
  assert.deepEqual(result.prisma.state.membershipLookups[0].where, { userId: 'user-1' })
})

test('GET /auth/me returns an empty workspace list for a user without memberships', async () => {
  const result = await getMe()
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.workspaces, [])
})

test('GET /auth/me never returns password hashes, token hashes, or raw tokens', async () => {
  const result = await getMe({ prisma: makePrisma({ memberships: [
    { workspace: { id: 'workspace-safe', name: 'Safe Name', slug: 'private-slug', createdAt, members: [] } },
  ] }) })
  const serialized = JSON.stringify(result.body)

  assert.deepEqual(Object.keys(result.body.user).sort(), ['createdAt', 'email', 'id', 'name'])
  assert.deepEqual(Object.keys(result.body.session), ['expiresAt'])
  assert.deepEqual(Object.keys(result.body.workspaces[0]).sort(), ['id', 'name'])
  assert.equal(serialized.includes('private-slug'), false)
  assert.equal(serialized.includes('$argon2id$'), false)
  assert.equal(serialized.includes(hashSessionToken(token)), false)
  assert.equal(serialized.includes(token), false)
  assert.deepEqual(result.body.workspaces, [{ id: 'workspace-safe', name: 'Safe Name' }])
})

test('GET /auth/me returns the consistent 401 when the cookie is missing', async () => {
  const result = await getMe({ includeCookie: false })

  assert.equal(result.status, 401)
  assert.deepEqual(result.body.error, {
    code: 'UNAUTHENTICATED',
    message: 'Authentication is required.',
  })
  assert.equal(result.prisma.state.lookups.length, 0)
})

test('GET /auth/me rejects invalid and expired sessions with the same 401', async () => {
  const invalid = await getMe({ prisma: makePrisma({ noSession: true }) })
  const expired = await getMe({ prisma: makePrisma({
    sessionOverrides: { expiresAt: new Date(Date.now() - 1000) },
  }) })

  assert.equal(invalid.status, 401)
  assert.equal(invalid.body.error.code, 'UNAUTHENTICATED')
  assert.equal(expired.status, 401)
  assert.equal(expired.body.error.code, 'UNAUTHENTICATED')
})

test('GET /auth/me rejects a revoked session with the consistent 401', async () => {
  const result = await getMe({ prisma: makePrisma({
    sessionOverrides: { revokedAt: new Date() },
  }) })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'UNAUTHENTICATED')
})

test('GET /auth/me sends database failures to the generic error handler', async () => {
  const result = await getMe({ prisma: makePrisma({ findError: new Error('private database detail') }) })

  assert.equal(result.status, 500)
  assert.equal(result.body.error.code, 'INTERNAL_ERROR')
  assert.equal(result.body.error.message, 'An unexpected error occurred.')
  if (result.body.error.debug) assert.equal(result.body.error.debug.message, 'private database detail')
})

test('GET /auth/me does not expose workspace lookup failures', async () => {
  const result = await getMe({ prisma: makePrisma({ membershipError: new Error('private membership detail') }) })

  assert.equal(result.status, 500)
  assert.equal(result.body.error.code, 'INTERNAL_ERROR')
  assert.equal(result.body.error.message, 'An unexpected error occurred.')
  if (result.body.error.debug) assert.equal(result.body.error.debug.message, 'private membership detail')
})

test('GET /auth/me recovers from a transient session lookup failure without rejecting a valid session', async () => {
  const prisma = makePrisma({ findErrors: [Object.assign(new Error('temporary connection failure'), { code: 'P1001' })] })
  const result = await getMe({ prisma })

  assert.equal(result.status, 200)
  assert.equal(result.body.user.id, 'user-1')
  assert.equal(prisma.state.lookups.length, 2)
})

test('persistent database failure during session restoration returns 503 rather than 401', async () => {
  const transientErrors = Array.from({ length: 3 }, () => Object.assign(new Error('private database detail'), { code: 'P1001' }))
  const result = await getMe({ prisma: makePrisma({ findErrors: transientErrors }) })

  assert.equal(result.status, 503)
  assert.equal(result.body.error.code, 'DATABASE_UNAVAILABLE')
  assert.equal(result.body.error.message.includes('private'), false)
  assert.equal(result.prisma.state.lookups.length, 3)
})

test('GET /auth/me retries transient membership reads without creating or extending sessions', async () => {
  const prisma = makePrisma({ membershipErrors: [Object.assign(new Error('connection reset'), { code: 'ECONNRESET' })] })
  const result = await getMe({ prisma })

  assert.equal(result.status, 200)
  assert.equal(prisma.state.membershipLookups.length, 2)
  assert.equal(prisma.state.updates.length, 0)
})

test('GET /auth/me never returns 304 for a conditional request and forbids caching', async () => {
  const second = await getMe({ requestHeaders: { 'if-none-match': '*' } })

  assert.equal(second.status, 200)
  assert.match(second.cacheControl, /no-store/)
  assert.equal(second.body.user.id, 'user-1')
})

test('simultaneous GET /auth/me requests both validate a valid session without creating new sessions', async () => {
  const prisma = makePrisma()
  const results = await getMeConcurrently(prisma)
  assert.deepEqual(results.map(({ status }) => status), [200, 200])
  assert.deepEqual(results.map(({ body }) => body.user.id), ['user-1', 'user-1'])
  assert.equal(prisma.state.lookups.length, 2)
})
