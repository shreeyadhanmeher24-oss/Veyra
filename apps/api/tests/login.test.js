import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { SESSION_COOKIE_NAME } from '../src/controllers/authController.js'
import { createSession, SESSION_LIFETIME_SECONDS } from '../src/services/sessionService.js'
import { hashPassword } from '../src/utils/password.js'

const quietRequestLogger = (_req, _res, next) => next()
const password = 'A correct test password 123!'

function makePrisma({ user = null, sessionFailure = false, lookupErrors = [] } = {}) {
  const state = { lookups: [], sessions: [] }
  return {
    state,
    user: {
      async findUnique({ where }) {
        state.lookups.push(where.email)
        if (lookupErrors.length > 0) throw lookupErrors.shift()
        return user?.email === where.email ? user : null
      },
    },
    session: {
      async create({ data }) {
        if (sessionFailure) throw new Error('Private session storage failure')
        state.sessions.push(data)
        return { id: `session-${state.sessions.length}` }
      },
    },
  }
}

async function withServer(app, run) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  try {
    await run(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

async function postLogin(body, {
  prisma = makePrisma(),
  passwordVerifier,
  sessionCreator,
  nodeEnv = 'development',
} = {}) {
  const app = createApp({
    getPrismaClient: async () => prisma,
    passwordVerifier,
    sessionCreator,
    nodeEnv,
    requestLogger: quietRequestLogger,
  })
  let result
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    result = {
      status: response.status,
      body: await response.json(),
      cookie: response.headers.get('set-cookie'),
      retryAfter: response.headers.get('retry-after'),
      prisma,
    }
  })
  return result
}

function validUser(passwordHash) {
  return {
    id: 'user-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    passwordHash,
  }
}

test('login verifies the password, creates a session and returns safe user data', async () => {
  const passwordHash = await hashPassword(password)
  const prisma = makePrisma({ user: validUser(passwordHash) })
  const result = await postLogin({ email: 'ada@example.com', password }, { prisma })

  assert.equal(result.status, 200)
  assert.deepEqual(result.body.user, { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' })
  assert.equal(Object.hasOwn(result.body.user, 'passwordHash'), false)
  assert.equal(prisma.state.sessions.length, 1)
  assert.equal(result.cookie?.startsWith(`${SESSION_COOKIE_NAME}=`), true)
})

test('login normalizes email before looking up the user', async () => {
  const prisma = makePrisma({ user: validUser('$argon2id$test') })
  const result = await postLogin({ email: '  ADA@EXAMPLE.COM  ', password }, {
    prisma,
    passwordVerifier: async () => true,
  })

  assert.equal(result.status, 200)
  assert.deepEqual(prisma.state.lookups, ['ada@example.com'])
})

test('login rejects an incorrect password without creating a session', async () => {
  const passwordHash = await hashPassword(password)
  const prisma = makePrisma({ user: validUser(passwordHash) })
  const result = await postLogin({ email: 'ada@example.com', password: 'incorrect password' }, { prisma })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'INVALID_CREDENTIALS')
  assert.equal(result.cookie, null)
  assert.equal(prisma.state.sessions.length, 0)
})

test('login retries transient user lookup failures, recovers, and creates exactly one session', async () => {
  const passwordHash = await hashPassword(password)
  const prisma = makePrisma({
    user: validUser(passwordHash),
    lookupErrors: [
      Object.assign(new Error('socket reset'), { code: 'ECONNRESET' }),
      Object.assign(new Error('database reconnecting'), { code: 'P1017' }),
    ],
  })
  const result = await postLogin({ email: 'ada@example.com', password }, { prisma })

  assert.equal(result.status, 200)
  assert.equal(prisma.state.lookups.length, 3)
  assert.equal(prisma.state.sessions.length, 1)
  assert.equal(result.cookie?.startsWith(`${SESSION_COOKIE_NAME}=`), true)
})

test('persistent database connection failures return retryable 503 without leaking details', async () => {
  const prisma = makePrisma({
    lookupErrors: Array.from({ length: 3 }, () => Object.assign(
      new Error('private postgresql://user:secret@db.example.invalid/socket details'),
      { code: 'P1001' },
    )),
  })
  const result = await postLogin({ email: 'ada@example.com', password }, { prisma, nodeEnv: 'production' })

  assert.equal(result.status, 503)
  assert.equal(result.body.error.code, 'DATABASE_UNAVAILABLE')
  assert.match(result.body.error.message, /temporarily unable/)
  assert.equal(JSON.stringify(result.body).includes('secret'), false)
  assert.equal(JSON.stringify(result.body).includes('db.example.invalid'), false)
  assert.equal(result.cookie, null)
  assert.equal(result.retryAfter, '1')
  assert.equal(result.prisma.state.lookups.length, 3)
  assert.equal(result.prisma.state.sessions.length, 0)
})

test('unknown email and incorrect password return the same generic response', async () => {
  const passwordHash = await hashPassword(password)
  const known = await postLogin({ email: 'ada@example.com', password: 'incorrect password' }, {
    prisma: makePrisma({ user: validUser(passwordHash) }),
  })
  const unknown = await postLogin({ email: 'unknown@example.com', password }, { prisma: makePrisma() })

  const responseShape = ({ status, body }) => ({ status, code: body.error.code, message: body.error.message })
  assert.deepEqual(responseShape(unknown), responseShape(known))
  assert.equal(unknown.cookie, null)
})

test('login safely rejects an account with a null password hash', async () => {
  const prisma = makePrisma({ user: validUser(null) })
  let verifierCalled = false
  const result = await postLogin({ email: 'ada@example.com', password }, {
    prisma,
    passwordVerifier: async () => { verifierCalled = true; return true },
  })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'INVALID_CREDENTIALS')
  assert.equal(verifierCalled, false)
  assert.equal(prisma.state.sessions.length, 0)
})

test('session service generates at least 32 random bytes and stores only their SHA-256 hash', async () => {
  const writes = []
  const prisma = { session: { create: async ({ data }) => { writes.push(data); return { id: 'session-1' } } } }
  const now = new Date('2026-01-01T00:00:00.000Z')
  const first = await createSession(prisma, 'user-1', { now })
  const second = await createSession(prisma, 'user-1', { now })

  const tokenBytes = Buffer.from(first.token, 'base64url')
  assert.equal(tokenBytes.length >= 32, true)
  assert.notEqual(first.token, second.token)
  assert.equal(writes[0].tokenHash, createHash('sha256').update(first.token, 'utf8').digest('hex'))
  assert.equal(Object.hasOwn(writes[0], 'token'), false)
  assert.notEqual(writes[0].tokenHash, first.token)
  assert.equal(writes[0].userId, 'user-1')
  assert.equal(writes[0].lastSeenAt.getTime(), now.getTime())
  assert.equal(writes[0].expiresAt.getTime(), now.getTime() + SESSION_LIFETIME_SECONDS * 1000)
})

test('session cookie has required production security flags and lifetime', async () => {
  const result = await postLogin({ email: 'ada@example.com', password }, {
    prisma: makePrisma({ user: validUser('$argon2id$test') }),
    passwordVerifier: async () => true,
    sessionCreator: async () => ({ token: 'opaque-test-token', expiresAt: new Date('2026-01-08T00:00:00.000Z') }),
    nodeEnv: 'production',
  })

  const attributes = result.cookie.split(';').map((part) => part.trim())
  assert.equal(attributes[0], `${SESSION_COOKIE_NAME}=opaque-test-token`)
  assert.ok(attributes.includes('HttpOnly'))
  assert.ok(attributes.includes('Secure'))
  assert.ok(attributes.includes('SameSite=Lax'))
  assert.ok(attributes.includes('Path=/'))
  assert.ok(attributes.includes(`Max-Age=${SESSION_LIFETIME_SECONDS}`))
  assert.equal(attributes.some((attribute) => attribute.toLowerCase().startsWith('domain=')), false)
})

test('session cookie supports local HTTP development without Secure', async () => {
  const result = await postLogin({ email: 'ada@example.com', password }, {
    prisma: makePrisma({ user: validUser('$argon2id$test') }),
    passwordVerifier: async () => true,
    sessionCreator: async () => ({ token: 'opaque-test-token', expiresAt: new Date('2026-01-08T00:00:00.000Z') }),
    nodeEnv: 'development',
  })

  assert.ok(result.cookie.includes('HttpOnly'))
  assert.ok(result.cookie.includes('SameSite=Lax'))
  assert.equal(result.cookie.includes('; Secure'), false)
})

test('raw session token is not included in login JSON', async () => {
  const token = 'opaque-token-must-remain-in-cookie'
  const result = await postLogin({ email: 'ada@example.com', password }, {
    prisma: makePrisma({ user: validUser('$argon2id$test') }),
    passwordVerifier: async () => true,
    sessionCreator: async () => ({ token, expiresAt: new Date('2026-01-08T00:00:00.000Z') }),
  })

  assert.equal(result.status, 200)
  assert.equal(JSON.stringify(result.body).includes(token), false)
  assert.equal(result.cookie.includes(token), true)
})

test('session database failure does not produce a successful login or cookie', async () => {
  const result = await postLogin({ email: 'ada@example.com', password }, {
    prisma: makePrisma({ user: validUser('$argon2id$test'), sessionFailure: true }),
    passwordVerifier: async () => true,
  })

  assert.equal(result.status, 500)
  assert.equal(result.body.error.code, 'INTERNAL_ERROR')
  assert.equal(result.body.error.message, 'An unexpected error occurred.')
  assert.equal(result.cookie, null)
  if (result.body.error.debug) assert.equal(result.body.error.debug.message, 'Private session storage failure')
})

test('does not retry session creation after an ambiguous transient write failure', async () => {
  let sessionAttempts = 0
  const result = await postLogin({ email: 'ada@example.com', password }, {
    prisma: makePrisma({ user: validUser('$argon2id$test') }),
    passwordVerifier: async () => true,
    sessionCreator: async () => {
      sessionAttempts += 1
      throw Object.assign(new Error('connection lost during session write'), { code: 'ECONNRESET' })
    },
    nodeEnv: 'production',
  })

  assert.equal(result.status, 503)
  assert.equal(sessionAttempts, 1)
  assert.equal(result.cookie, null)
  assert.equal(result.body.error.code, 'DATABASE_UNAVAILABLE')
})
