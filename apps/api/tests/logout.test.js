import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { SESSION_COOKIE_NAME } from '../src/config/auth.js'
import { hashSessionToken } from '../src/utils/sessionToken.js'

const token = Buffer.alloc(32, 9).toString('base64url')
const currentTokenHash = hashSessionToken(token)

function makePrisma({ revokeError = null, revokeCount = 1 } = {}) {
  const state = {
    sessions: [
      {
        id: 'session-current',
        userId: 'user-1',
        tokenHash: currentTokenHash,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        lastSeenAt: new Date(),
        revokedAt: null,
        user: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' },
      },
      {
        id: 'session-other',
        userId: 'user-1',
        tokenHash: 'other-session-token-hash',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        lastSeenAt: new Date(),
        revokedAt: null,
        user: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' },
      },
    ],
    revocations: [],
  }

  return {
    state,
    session: {
      async findUnique({ where }) {
        const session = state.sessions.find((item) => item.tokenHash === where.tokenHash)
        return session ? { ...session } : null
      },
      async updateMany({ where, data }) {
        state.revocations.push({ where, data })
        if (revokeError) throw revokeError
        if (revokeCount === 0) return { count: 0 }
        const session = state.sessions.find((item) => item.id === where.id && item.revokedAt === null)
        if (!session) return { count: 0 }
        session.revokedAt = data.revokedAt
        return { count: 1 }
      },
    },
  }
}

async function postLogout({ prisma = makePrisma(), cookie = `${SESSION_COOKIE_NAME}=${token}`, includeCookie = true, body, nodeEnv = 'production' } = {}) {
  const app = createApp({
    getPrismaClient: async () => prisma,
    nodeEnv,
    requestLogger: (_req, _res, next) => next(),
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        ...(includeCookie ? { cookie } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return {
      status: response.status,
      body: await response.json(),
      setCookie: response.headers.get('set-cookie'),
      prisma,
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

test('logout revokes only the current authenticated session and succeeds safely', async () => {
  const prisma = makePrisma()
  const result = await postLogout({
    prisma,
    body: { userId: 'user-2', sessionId: 'session-other' },
  })

  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { status: 'ok', message: 'Logged out successfully.' })
  assert.equal(prisma.state.revocations.length, 1)
  assert.equal(prisma.state.revocations[0].where.id, 'session-current')
  assert.deepEqual(prisma.state.revocations[0].where, { id: 'session-current', revokedAt: null })
  assert.ok(prisma.state.sessions.find(({ id }) => id === 'session-current').revokedAt instanceof Date)
  assert.equal(prisma.state.sessions.find(({ id }) => id === 'session-other').revokedAt, null)
})

test('logout clears the authentication cookie after successful revocation', async () => {
  const result = await postLogout()

  assert.equal(result.status, 200)
  assert.ok(result.setCookie.startsWith(`${SESSION_COOKIE_NAME}=`))
  assert.ok(result.setCookie.includes('Expires=Thu, 01 Jan 1970'))
})

test('logout clears the cookie with matching production security options', async () => {
  const result = await postLogout({ nodeEnv: 'production' })
  const attributes = result.setCookie.split(';').map((part) => part.trim())

  assert.ok(attributes.includes('HttpOnly'))
  assert.ok(attributes.includes('Secure'))
  assert.ok(attributes.includes('SameSite=Lax'))
  assert.ok(attributes.includes('Path=/'))
  assert.equal(attributes.some((attribute) => attribute.toLowerCase().startsWith('domain=')), false)
})

test('logout cookie clearing supports local HTTP development options', async () => {
  const result = await postLogout({ nodeEnv: 'development' })

  assert.ok(result.setCookie.includes('HttpOnly'))
  assert.ok(result.setCookie.includes('SameSite=Lax'))
  assert.ok(result.setCookie.includes('Path=/'))
  assert.equal(result.setCookie.includes('; Secure'), false)
})

test('logout rejects unauthenticated requests without revoking or clearing a cookie', async () => {
  const prisma = makePrisma()
  const result = await postLogout({ prisma, includeCookie: false })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'UNAUTHENTICATED')
  assert.equal(prisma.state.revocations.length, 0)
  assert.equal(result.setCookie, null)
})

test('logout database failure returns a generic 500 and does not clear the cookie', async () => {
  const prisma = makePrisma({ revokeError: new Error('private database revocation failure') })
  const result = await postLogout({ prisma })

  assert.equal(result.status, 500)
  assert.equal(result.body.error.code, 'INTERNAL_ERROR')
  assert.equal(result.body.error.message, 'An unexpected error occurred.')
  if (result.body.error.debug) assert.equal(result.body.error.debug.message, 'private database revocation failure')
  assert.equal(result.setCookie, null)
})

test('repeated logout with an already revoked session is unauthorized', async () => {
  const prisma = makePrisma()
  const first = await postLogout({ prisma })
  assert.equal(first.status, 200)

  const second = await postLogout({ prisma })
  assert.equal(second.status, 401)
  assert.equal(second.body.error.code, 'UNAUTHENTICATED')
  assert.equal(prisma.state.revocations.length, 1)
})

test('concurrent or already-completed revocation is idempotent after authentication', async () => {
  const prisma = makePrisma({ revokeCount: 0 })
  const result = await postLogout({ prisma })

  assert.equal(result.status, 200)
  assert.equal(result.body.status, 'ok')
  assert.ok(result.setCookie.startsWith(`${SESSION_COOKIE_NAME}=`))
})
