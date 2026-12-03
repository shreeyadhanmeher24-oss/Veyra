import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { createRequireAuth } from '../src/middleware/requireAuth.js'
import { SESSION_COOKIE_NAME } from '../src/config/auth.js'
import { hashSessionToken } from '../src/utils/sessionToken.js'

const now = new Date('2026-11-29T00:00:00.000Z')
const token = Buffer.alloc(32, 7).toString('base64url')

function makeSession(overrides = {}) {
  return {
    id: 'session-1',
    userId: 'user-1',
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    lastSeenAt: new Date(now.getTime() - 60 * 1000),
    revokedAt: null,
    user: {
      id: 'user-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      createdAt: new Date('2026-01-10T12:00:00.000Z'),
      passwordHash: '$argon2id$must-not-be-attached',
    },
    ...overrides,
  }
}

function makePrisma({ session = makeSession(), findError, updateError, updateCount = 1 } = {}) {
  const state = { lookups: [], updates: [] }
  return {
    state,
    session: {
      async findUnique({ where, select }) {
        state.lookups.push({ where, select })
        if (findError) throw findError
        return session ? { ...session } : null
      },
      async updateMany({ where, data }) {
        state.updates.push({ where, data })
        if (updateError) throw updateError
        if (updateCount > 0 && session) session.lastSeenAt = data.lastSeenAt
        return { count: updateCount }
      },
    },
  }
}

async function getProtectedResponse({ prisma = makePrisma(), cookie, intervalMs } = {}) {
  const app = express()
  const middleware = createRequireAuth({
    getPrismaClient: async () => prisma,
    clock: () => now,
    ...(intervalMs ? { lastSeenUpdateIntervalMs: intervalMs } : {}),
  })
  app.get('/protected', middleware, (req, res) => res.json(req.auth))
  app.use(errorHandler)

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  try {
    const headers = cookie === undefined ? {} : { cookie }
    const response = await fetch(`http://127.0.0.1:${port}/protected`, { headers })
    return { status: response.status, body: await response.json(), prisma }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

test('requireAuth authenticates a valid session and attaches only safe user/session data', async () => {
  const prisma = makePrisma()
  const result = await getProtectedResponse({ prisma, cookie: `${SESSION_COOKIE_NAME}=${token}` })

  assert.equal(result.status, 200)
  assert.deepEqual(result.body.user, {
    id: 'user-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    createdAt: '2026-01-10T12:00:00.000Z',
  })
  assert.deepEqual(Object.keys(result.body.session).sort(), ['expiresAt', 'id', 'lastSeenAt'])
  assert.equal(JSON.stringify(result.body).includes(token), false)
  assert.equal(JSON.stringify(result.body).includes('$argon2id$'), false)
  assert.equal(prisma.state.lookups[0].where.tokenHash, hashSessionToken(token))
  assert.equal(Object.hasOwn(prisma.state.lookups[0].select.user.select, 'passwordHash'), false)
  assert.equal(prisma.state.lookups[0].select.user.select.createdAt, true)
})

test('requireAuth rejects a missing cookie without querying the database', async () => {
  const prisma = makePrisma()
  const result = await getProtectedResponse({ prisma })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'UNAUTHENTICATED')
  assert.equal(prisma.state.lookups.length, 0)
})

test('requireAuth rejects malformed and duplicate authentication cookies', async () => {
  for (const cookie of [
    `${SESSION_COOKIE_NAME}=malformed`,
    `${SESSION_COOKIE_NAME}=${token}; ${SESSION_COOKIE_NAME}=${token}`,
  ]) {
    const prisma = makePrisma()
    const result = await getProtectedResponse({ prisma, cookie })
    assert.equal(result.status, 401)
    assert.equal(result.body.error.code, 'UNAUTHENTICATED')
    assert.equal(prisma.state.lookups.length, 0)
  }
})

test('requireAuth rejects a well-formed token with no matching session', async () => {
  const result = await getProtectedResponse({ prisma: makePrisma({ session: null }), cookie: `${SESSION_COOKIE_NAME}=${token}` })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'UNAUTHENTICATED')
})

test('requireAuth rejects expired sessions', async () => {
  const prisma = makePrisma({ session: makeSession({ expiresAt: new Date(now.getTime() - 1) }) })
  const result = await getProtectedResponse({ prisma, cookie: `${SESSION_COOKIE_NAME}=${token}` })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'UNAUTHENTICATED')
  assert.equal(prisma.state.updates.length, 0)
})

test('requireAuth rejects revoked sessions', async () => {
  const prisma = makePrisma({ session: makeSession({ revokedAt: new Date(now.getTime() - 1000) }) })
  const result = await getProtectedResponse({ prisma, cookie: `${SESSION_COOKIE_NAME}=${token}` })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'UNAUTHENTICATED')
})

test('requireAuth rejects sessions whose user relation is missing', async () => {
  const prisma = makePrisma({ session: makeSession({ user: null }) })
  const result = await getProtectedResponse({ prisma, cookie: `${SESSION_COOKIE_NAME}=${token}` })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'UNAUTHENTICATED')
})

test('requireAuth sends database failures to the safe HTTP 500 handler', async () => {
  const prisma = makePrisma({ findError: new Error('private database failure') })
  const result = await getProtectedResponse({ prisma, cookie: `${SESSION_COOKIE_NAME}=${token}` })

  assert.equal(result.status, 500)
  assert.equal(result.body.error.code, 'INTERNAL_ERROR')
  assert.equal(result.body.error.message, 'An unexpected error occurred.')
  if (result.body.error.debug) assert.equal(result.body.error.debug.message, 'private database failure')
})

test('requireAuth updates stale lastSeenAt with an atomic throttle condition', async () => {
  const session = makeSession({ lastSeenAt: new Date(now.getTime() - 6 * 60 * 1000) })
  const prisma = makePrisma({ session })
  const result = await getProtectedResponse({ prisma, cookie: `${SESSION_COOKIE_NAME}=${token}` })

  assert.equal(result.status, 200)
  assert.equal(prisma.state.updates.length, 1)
  assert.equal(prisma.state.updates[0].where.tokenHash, hashSessionToken(token))
  assert.equal(prisma.state.updates[0].data.lastSeenAt.getTime(), now.getTime())
  assert.equal(result.body.session.lastSeenAt, now.toISOString())
})

test('requireAuth skips lastSeenAt writes within the five-minute throttle window', async () => {
  const prisma = makePrisma({ session: makeSession({ lastSeenAt: new Date(now.getTime() - 4 * 60 * 1000) }) })
  const result = await getProtectedResponse({ prisma, cookie: `${SESSION_COOKIE_NAME}=${token}` })

  assert.equal(result.status, 200)
  assert.equal(prisma.state.updates.length, 0)
})
