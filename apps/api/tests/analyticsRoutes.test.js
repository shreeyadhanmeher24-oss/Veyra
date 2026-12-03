import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { SESSION_COOKIE_NAME } from '../src/config/auth.js'
import { hashSessionToken } from '../src/utils/sessionToken.js'

const token = Buffer.alloc(32, 39).toString('base64url')
const tokenHash = hashSessionToken(token)
const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const workspaceId = '11111111-1111-4111-8111-111111111111'
const monitorId = '22222222-2222-4222-8222-222222222222'
const foreignWorkspaceId = '33333333-3333-4333-8333-333333333333'

function makePrisma({ member = true } = {}) {
  const calls = { membership: [], analyticsQueries: [], history: [] }
  const prisma = {
    calls,
    session: {
      async findUnique({ where }) {
        if (where.tokenHash !== tokenHash) return null
        return { id: 'session-1', userId, expiresAt: new Date(Date.now() + 60_000), lastSeenAt: new Date(), revokedAt: null, user: { id: userId, name: 'User', email: 'user@example.test', createdAt: new Date() } }
      },
      async updateMany() { return { count: 0 } },
    },
    workspaceMember: { async findUnique(args) { calls.membership.push(args); return member && args.where.workspaceId_userId.workspaceId === workspaceId ? { id: 'membership-1' } : null } },
    monitor: {
      async findMany(args) { calls.analyticsQueries.push(args); return [] },
      async findFirst(args) { calls.history.push(['monitor', args]); return args.where.workspaceId === workspaceId ? { id: monitorId, workspaceId, name: 'API', status: 'ACTIVE', checkIntervalSeconds: 60, createdAt: new Date(Date.now() - 60_000) } : null },
    },
    monitorCheck: {
      async findMany(args) { calls.history.push(['page', args]); return [] },
      async count(args) { calls.history.push(['count', args]); return 0 },
      async groupBy(args) { calls.history.push(['groups', args]); return [] },
    },
    async $queryRaw(strings) { calls.analyticsQueries.push(strings.join(' ')); return [] },
  }
  return prisma
}

async function request(path, { prisma = makePrisma(), authenticated = true } = {}) {
  const app = createApp({ getPrismaClient: async () => prisma, requestLogger: (_req, _res, next) => next() })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      headers: authenticated ? { cookie: `${SESSION_COOKIE_NAME}=${token}` } : {},
    })
    return { status: response.status, body: await response.json(), prisma }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

test('GET /analytics requires authentication and workspace membership', async () => {
  const unauthenticated = await request(`/api/v1/analytics?workspaceId=${workspaceId}` , { authenticated: false })
  assert.equal(unauthenticated.status, 401)
  const prisma = makePrisma({ member: false })
  const foreign = await request(`/api/v1/analytics?workspaceId=${foreignWorkspaceId}`, { prisma })
  assert.equal(foreign.status, 404)
  assert.equal(prisma.calls.analyticsQueries.length, 0)
})

test('GET /analytics validates ranges and returns real aggregate structure for member workspace', async () => {
  const prisma = makePrisma()
  const result = await request(`/api/v1/analytics?workspaceId=${workspaceId}&range=7d`, { prisma })
  assert.equal(result.status, 200)
  assert.equal(result.body.analytics.workspaceId, workspaceId)
  assert.equal(result.body.analytics.range, '7d')
  assert.equal(result.body.analytics.uptime.percentage, null)
  assert.equal(result.body.analytics.uptime.observedChecks, 0)
  assert.equal(prisma.calls.membership.length, 1)
  assert.equal(prisma.calls.analyticsQueries.length, 3)
  const invalid = await request(`/api/v1/analytics?workspaceId=${workspaceId}&range=all`)
  assert.equal(invalid.status, 400)
})

test('GET /monitors/:monitorId/checks hides foreign workspace monitors and validates pagination', async () => {
  const hidden = await request(`/api/v1/monitors/${monitorId}/checks?workspaceId=${foreignWorkspaceId}&range=24h`)
  assert.equal(hidden.status, 404)
  const valid = await request(`/api/v1/monitors/${monitorId}/checks?workspaceId=${workspaceId}&range=24h&limit=10&offset=5`)
  assert.equal(valid.status, 200)
  assert.deepEqual(valid.body.history.pagination, { limit: 10, offset: 5, total: 0, hasMore: false })
  const query = valid.prisma.calls.history.find(([name]) => name === 'page')[1]
  assert.equal(query.take, 10)
  assert.equal(query.skip, 5)
  assert.equal(query.where.workspaceId, workspaceId)
  const invalid = await request(`/api/v1/monitors/${monitorId}/checks?workspaceId=${workspaceId}&limit=101`)
  assert.equal(invalid.status, 400)
})
