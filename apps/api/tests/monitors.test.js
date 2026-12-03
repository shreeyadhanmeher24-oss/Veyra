import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { SESSION_COOKIE_NAME } from '../src/config/auth.js'
import { hashSessionToken } from '../src/utils/sessionToken.js'

const token = Buffer.alloc(32, 23).toString('base64url')
const tokenHash = hashSessionToken(token)
const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const otherUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const workspaceId = '11111111-1111-4111-8111-111111111111'
const secondWorkspaceId = '22222222-2222-4222-8222-222222222222'
const foreignWorkspaceId = '33333333-3333-4333-8333-333333333333'
const createdAt = new Date('2026-11-20T10:00:00.000Z')

const validBody = {
  workspaceId,
  name: 'Public API',
  targetUrl: 'https://api.example.com/health',
  checkIntervalSeconds: 60,
}

function monitorRecord(id, monitorWorkspaceId, overrides = {}) {
  return {
    id,
    workspaceId: monitorWorkspaceId,
    name: `Monitor ${id}`,
    targetUrl: 'https://example.com/health',
    status: 'ACTIVE',
    checkIntervalSeconds: 60,
    timeoutSeconds: 10,
    failureThreshold: 3,
    recoveryThreshold: 2,
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  }
}

function makePrisma({ createError, listError } = {}) {
  const state = {
    memberships: [
      { userId, workspaceId },
      { userId, workspaceId: secondWorkspaceId },
      { userId: otherUserId, workspaceId: foreignWorkspaceId },
    ],
    monitors: [
      monitorRecord('monitor-own-1', workspaceId, { checks: [
        {
          id: 'old-check', workspaceId, monitorId: 'monitor-own-1', status: 'FAILED',
          checkedAt: new Date('2026-11-20T09:00:00.000Z'), completedAt: new Date('2026-11-20T09:00:02.000Z'),
          latencyMs: 2_000, responseStatusCode: 503, failureCode: 'HTTP_NON_2XX', createdAt,
        },
        {
          id: 'latest-check', workspaceId, monitorId: 'monitor-own-1', status: 'SUCCEEDED',
          checkedAt: new Date('2026-11-20T10:00:00.000Z'), completedAt: new Date('2026-11-20T10:00:00.142Z'),
          latencyMs: 142, responseStatusCode: 200, failureCode: null, createdAt,
        },
      ] }),
      monitorRecord('monitor-own-2', secondWorkspaceId),
      monitorRecord('monitor-foreign', foreignWorkspaceId),
    ],
    membershipLookups: [],
    createCalls: [],
    listCalls: [],
    transactionOptions: [],
  }

  const workspaceMember = {
    async findUnique({ where }) {
      state.membershipLookups.push(where)
      const identity = where.workspaceId_userId
      return state.memberships.some((membership) => (
        membership.workspaceId === identity.workspaceId && membership.userId === identity.userId
      )) ? { id: 'membership-id' } : null
    },
  }

  const monitor = {
    async create({ data, select }) {
      state.createCalls.push({ data, select })
      if (createError) throw createError
      const created = monitorRecord('monitor-created', data.workspaceId, data)
      state.monitors.push(created)
      return Object.fromEntries(Object.keys(select).map((key) => [key, created[key]]))
    },
    async findMany(args) {
      state.listCalls.push(args)
      if (listError) throw listError
      const authorizedWorkspaceIds = new Set(state.memberships
        .filter((membership) => membership.userId === args.where.workspace.members.some.userId)
        .map((membership) => membership.workspaceId))
      return state.monitors
        .filter((item) => authorizedWorkspaceIds.has(item.workspaceId))
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((item) => {
          const monitorFields = Object.keys(args.select).filter((field) => field !== 'checks')
          const projectedMonitor = Object.fromEntries(monitorFields.map((field) => [field, item[field]]))
          const checkSelection = args.select.checks
          const checks = (item.checks ?? [])
            .slice()
            .sort((a, b) => b.checkedAt - a.checkedAt)
            .slice(0, checkSelection.take)
            .map((check) => Object.fromEntries(Object.keys(checkSelection.select).map((field) => [field, check[field]])))
          return { ...projectedMonitor, checks }
        })
    },
  }

  return {
    state,
    session: {
      async findUnique({ where }) {
        if (where.tokenHash !== tokenHash) return null
        return {
          id: 'session-1',
          userId,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          lastSeenAt: new Date(),
          revokedAt: null,
          user: { id: userId, name: 'Morgan Lee', email: 'morgan@example.com', createdAt },
        }
      },
      async updateMany() { return { count: 0 } },
    },
    async $transaction(run, options) {
      state.transactionOptions.push(options)
      return run({ workspaceMember, monitor })
    },
    monitor,
  }
}

async function request(path, { method = 'GET', body, prisma = makePrisma(), authenticated = true } = {}) {
  const app = createApp({
    getPrismaClient: async () => prisma,
    requestLogger: (_req, _res, next) => next(),
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()

  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        ...(authenticated ? { cookie: `${SESSION_COOKIE_NAME}=${token}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await response.json(), prisma }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

test('POST /monitors creates an active monitor in a verified member workspace', async () => {
  const prisma = makePrisma()
  const result = await request('/api/v1/monitors', { method: 'POST', body: validBody, prisma })

  assert.equal(result.status, 201)
  assert.deepEqual(result.body.monitor, {
    ...monitorRecord('monitor-created', workspaceId, { ...validBody, status: 'ACTIVE' }),
    targetUrl: validBody.targetUrl,
    createdAt: createdAt.toISOString(),
    updatedAt: createdAt.toISOString(),
  })
  assert.deepEqual(prisma.state.membershipLookups, [{ workspaceId_userId: { workspaceId, userId } }])
  assert.equal(prisma.state.createCalls.length, 1)
  assert.equal(prisma.state.createCalls[0].data.status, 'ACTIVE')
  assert.equal(prisma.state.createCalls[0].data.timeoutSeconds, 10)
  assert.deepEqual(prisma.state.transactionOptions, [{ isolationLevel: 'Serializable' }])
  assert.equal(Object.hasOwn(result.body.monitor, 'checks'), false)
})

test('POST /monitors rejects malformed, non-HTTP, credentialed URLs and invalid configuration', async () => {
  for (const body of [
    { ...validBody, targetUrl: 'not a URL' },
    { ...validBody, targetUrl: 'ftp://example.com/file' },
    { ...validBody, targetUrl: 'https://user:secret@example.com/health' },
    { ...validBody, name: '   ' },
    { ...validBody, checkIntervalSeconds: 5 },
    { ...validBody, checkIntervalSeconds: 86401 },
    { ...validBody, workspaceId: 'not-a-uuid' },
    { ...validBody, expectedStatus: 200 },
  ]) {
    const result = await request('/api/v1/monitors', { method: 'POST', body })
    assert.equal(result.status, 400)
    assert.equal(result.body.error.code, 'VALIDATION_ERROR')
    assert.equal(result.prisma.state.createCalls.length, 0)
  }
})

test('POST /monitors rejects unauthenticated requests', async () => {
  const prisma = makePrisma()
  const result = await request('/api/v1/monitors', {
    method: 'POST', body: validBody, prisma, authenticated: false,
  })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'UNAUTHENTICATED')
  assert.equal(prisma.state.membershipLookups.length, 0)
  assert.equal(prisma.state.createCalls.length, 0)
})

test('POST /monitors cannot associate a user with a workspace they do not belong to', async () => {
  const prisma = makePrisma()
  const result = await request('/api/v1/monitors', {
    method: 'POST',
    body: { ...validBody, workspaceId: foreignWorkspaceId },
    prisma,
  })

  assert.equal(result.status, 404)
  assert.equal(result.body.error.code, 'WORKSPACE_NOT_FOUND')
  assert.equal(prisma.state.createCalls.length, 0)
})

test('GET /monitors lists only monitors in the authenticated user workspaces', async () => {
  const prisma = makePrisma()
  const result = await request('/api/v1/monitors', { prisma })

  assert.equal(result.status, 200)
  assert.deepEqual(result.body.monitors.map(({ id }) => id), ['monitor-own-1', 'monitor-own-2'])
  assert.equal(result.body.monitors.some(({ workspaceId: listedWorkspaceId }) => listedWorkspaceId === foreignWorkspaceId), false)
  assert.deepEqual(prisma.state.listCalls[0].where, {
    workspace: { members: { some: { userId } } },
  })
  assert.deepEqual(prisma.state.listCalls[0].select.checks, {
    take: 1,
    orderBy: { checkedAt: 'desc' },
    select: {
      status: true,
      checkedAt: true,
      completedAt: true,
      latencyMs: true,
      responseStatusCode: true,
      failureCode: true,
    },
  })
  assert.deepEqual(result.body.monitors[0].latestCheck, {
    status: 'SUCCEEDED',
    checkedAt: '2026-11-20T10:00:00.000Z',
    completedAt: '2026-11-20T10:00:00.142Z',
    latencyMs: 142,
    responseStatusCode: 200,
    failureCode: null,
  })
  assert.equal(result.body.monitors[1].latestCheck, null)
  assert.equal(Object.hasOwn(result.body.monitors[0].latestCheck, 'id'), false)
})

test('GET /monitors rejects unauthenticated requests', async () => {
  const prisma = makePrisma()
  const result = await request('/api/v1/monitors', { prisma, authenticated: false })

  assert.equal(result.status, 401)
  assert.equal(result.body.error.code, 'UNAUTHENTICATED')
  assert.equal(prisma.state.listCalls.length, 0)
})

test('monitor database failures return safe generic server errors', async () => {
  const createResult = await request('/api/v1/monitors', {
    method: 'POST', body: validBody, prisma: makePrisma({ createError: new Error('private create database error') }),
  })
  const listResult = await request('/api/v1/monitors', {
    prisma: makePrisma({ listError: new Error('private list database error') }),
  })

  for (const [result, privateDetail] of [
    [createResult, 'private create database error'],
    [listResult, 'private list database error'],
  ]) {
    assert.equal(result.status, 500)
    assert.equal(result.body.error.code, 'INTERNAL_ERROR')
    assert.equal(result.body.error.message, 'An unexpected error occurred.')
    if (result.body.error.debug) assert.equal(result.body.error.debug.message, privateDetail)
  }
})
