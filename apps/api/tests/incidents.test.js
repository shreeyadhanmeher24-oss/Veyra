import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { SESSION_COOKIE_NAME } from '../src/config/auth.js'
import { hashSessionToken } from '../src/utils/sessionToken.js'

const token = Buffer.alloc(32, 29).toString('base64url')
const tokenHash = hashSessionToken(token)
const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const otherUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const workspaceId = '11111111-1111-4111-8111-111111111111'
const foreignWorkspaceId = '33333333-3333-4333-8333-333333333333'
const incidentId = '44444444-4444-4444-8444-444444444444'
const acknowledgedId = '55555555-5555-4555-8555-555555555555'
const resolvedId = '66666666-6666-4666-8666-666666666666'
const foreignIncidentId = '77777777-7777-4777-8777-777777777777'
const createdAt = new Date('2026-11-20T10:00:00.000Z')

function makeIncident(id, wId, status = 'OPEN', overrides = {}) {
  return {
    id,
    workspaceId: wId,
    monitorId: `monitor-${id}`,
    title: `Incident ${id}`,
    severity: 'MEDIUM',
    status,
    createdAt,
    acknowledgedAt: status === 'ACKNOWLEDGED' ? new Date('2026-11-20T11:00:00.000Z') : null,
    resolvedAt: status === 'RESOLVED' ? new Date('2026-11-20T12:00:00.000Z') : null,
    monitor: { id: `monitor-${id}`, name: `Monitor ${id}`, targetUrl: 'https://status.example.com/health', status: 'ACTIVE' },
    ...overrides,
  }
}

function makePrisma({ eventError, channels = [] } = {}) {
  const state = {
    memberships: [{ userId, workspaceId }, { userId: otherUserId, workspaceId: foreignWorkspaceId }],
    incidents: [
      makeIncident(incidentId, workspaceId),
      makeIncident(acknowledgedId, workspaceId, 'ACKNOWLEDGED'),
      makeIncident(resolvedId, workspaceId, 'RESOLVED'),
      makeIncident(foreignIncidentId, foreignWorkspaceId),
    ],
    events: [
      { id: 'event-late', workspaceId, incidentId, type: 'CHECK_FAILED', message: 'Later', metadata: null, createdAt: new Date('2026-11-20T10:02:00.000Z') },
      { id: 'event-open', workspaceId, incidentId, type: 'OPENED', message: 'Opened', metadata: null, createdAt: new Date('2026-11-20T10:01:00.000Z') },
      { id: 'event-ack', workspaceId, incidentId: acknowledgedId, type: 'ACKNOWLEDGED', message: 'Acknowledged before', metadata: null, createdAt: new Date('2026-11-20T10:03:00.000Z') },
    ],
    listCalls: [],
    detailCalls: [],
    updates: [],
    eventCreates: [],
    notifications: [],
    transactions: 0,
  }

  const isAuthorized = (where) => {
    const requestedUserId = where.workspace?.members?.some?.userId
    return !requestedUserId || state.memberships.some((membership) => (
      membership.workspaceId === where.workspaceId || membership.workspaceId === state.incidents.find((item) => item.id === where.id)?.workspaceId
    ) && membership.userId === requestedUserId)
  }
  const project = (incident, select) => {
    if (!incident) return null
    const result = {}
    if (select.workspaceId) result.workspaceId = incident.workspaceId
    for (const key of ['id', 'title', 'severity', 'status', 'createdAt', 'acknowledgedAt', 'resolvedAt']) {
      if (select[key]) result[key] = incident[key]
    }
    if (select.monitor) result.monitor = incident.monitor
    if (select.events) {
      result.events = state.events
        .filter((event) => event.incidentId === incident.id && event.workspaceId === incident.workspaceId)
        .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id))
        .map((event) => ({
          id: event.id,
          type: event.type,
          message: event.message,
          metadata: event.metadata,
          createdAt: event.createdAt,
        }))
    }
    return result
  }

  const incidentModel = {
    async findMany(args) {
      state.listCalls.push(args)
      return state.incidents
        .filter((item) => item.workspaceId === args.where.workspaceId
          && isAuthorized(args.where)
          && (!args.where.status || item.status === args.where.status))
        .sort((left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id))
        .slice(args.skip, args.skip + args.take)
        .map((item) => project(item, args.select))
    },
    async findFirst(args) {
      state.detailCalls.push(args)
      const incident = state.incidents.find((item) => item.id === args.where.id && isAuthorized(args.where))
      return project(incident, args.select)
    },
    async updateMany(args) {
      state.updates.push(args)
      const incident = state.incidents.find((item) => item.id === args.where.id
        && item.workspaceId === args.where.workspaceId
        && args.where.status.in.includes(item.status))
      if (!incident) return { count: 0 }
      Object.assign(incident, args.data)
      return { count: 1 }
    },
  }
  const incidentEvent = {
    async create({ data }) {
      state.eventCreates.push(data)
      if (eventError && (typeof eventError === 'function' ? eventError(data) : true)) throw new Error('event failure')
      const event = { id: `event-${state.events.length + 1}`, createdAt: new Date(), ...data }
      state.events.push(event)
      return event
    },
  }
  const alertChannel = {
    async findMany({ where }) {
      return channels
        .filter((channel) => channel.workspaceId === where.workspaceId && channel.type === where.type && channel.enabled === where.enabled)
        .map(({ id, name }) => ({ id, name }))
    },
  }
  const notification = {
    async createMany({ data, skipDuplicates }) {
      assert.equal(skipDuplicates, true)
      let count = 0
      for (const item of data) {
        const duplicate = state.notifications.some((existing) => existing.workspaceId === item.workspaceId
          && existing.idempotencyKey === item.idempotencyKey)
        if (duplicate) continue
        state.notifications.push(item)
        count += 1
      }
      return { count }
    },
  }
  const txClient = { incident: incidentModel, incidentEvent, alertChannel, notification }

  return {
    state,
    session: {
      async findUnique({ where }) {
        if (where.tokenHash !== tokenHash) return null
        return {
          id: 'session-1', userId,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          lastSeenAt: new Date(), revokedAt: null,
          user: { id: userId, name: 'Morgan Lee', email: 'morgan@example.com', createdAt },
        }
      },
      async updateMany() { return { count: 0 } },
    },
    incident: incidentModel,
    async $transaction(run) {
      state.transactions += 1
      const incidentsBefore = state.incidents.map((item) => ({ ...item }))
      const eventsBefore = state.events.slice()
      const notificationsBefore = state.notifications.slice()
      try {
        return await run(txClient)
      } catch (error) {
        state.incidents.splice(0, state.incidents.length, ...incidentsBefore)
        state.events.splice(0, state.events.length, ...eventsBefore)
        state.notifications.splice(0, state.notifications.length, ...notificationsBefore)
        throw error
      }
    },
  }
}

async function request(path, { method = 'GET', prisma = makePrisma(), authenticated = true, investigationProvider } = {}) {
  const app = createApp({
    getPrismaClient: async () => prisma,
    investigationProvider,
    requestLogger: (_req, _res, next) => next(),
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: authenticated ? { cookie: `${SESSION_COOKIE_NAME}=${token}` } : {},
    })
    return { status: response.status, body: await response.json(), prisma }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

test('POST /incidents/:incidentId/investigate requires authentication and hides incidents outside the user workspace', async () => {
  const unauthenticated = await request(`/api/v1/incidents/${incidentId}/investigate`, { method: 'POST', authenticated: false })
  assert.equal(unauthenticated.status, 401)

  let providerCalled = false
  const result = await request(`/api/v1/incidents/${foreignIncidentId}/investigate`, {
    method: 'POST',
    prisma: makePrisma(),
    investigationProvider: { name: 'mock', model: 'mock', isConfigured: () => true, async generate() { providerCalled = true; return '{}' } },
  })
  assert.equal(result.status, 404)
  assert.equal(result.body.error.code, 'INCIDENT_NOT_FOUND')
  assert.equal(providerCalled, false)
})

test('GET /incidents requires authentication and lists only the requested member workspace', async () => {
  const unauthenticated = await request(`/api/v1/incidents?workspaceId=${workspaceId}`, { authenticated: false })
  assert.equal(unauthenticated.status, 401)

  const prisma = makePrisma()
  const result = await request(`/api/v1/incidents?workspaceId=${workspaceId}`, { prisma })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.incidents.map(({ id }) => id), [resolvedId, acknowledgedId, incidentId])
  assert.equal(result.body.incidents.some(({ id }) => id === foreignIncidentId), false)
  assert.deepEqual(prisma.state.listCalls[0].where, {
    workspaceId,
    workspace: { members: { some: { userId } } },
  })
  assert.equal(prisma.state.listCalls[0].take, 50)
})

test('GET /incidents validates workspace and status and filters by status', async () => {
  for (const path of [
    '/api/v1/incidents',
    '/api/v1/incidents?workspaceId=invalid',
    `/api/v1/incidents?workspaceId=${workspaceId}&status=UNKNOWN`,
    `/api/v1/incidents?workspaceId=${workspaceId}&limit=1000`,
  ]) {
    assert.equal((await request(path)).status, 400)
  }

  const result = await request(`/api/v1/incidents?workspaceId=${workspaceId}&status=ACKNOWLEDGED&limit=10&offset=0`)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.incidents.map(({ status }) => status), ['ACKNOWLEDGED'])
})

test('GET /incidents returns no rows for a workspace the user does not belong to', async () => {
  const result = await request(`/api/v1/incidents?workspaceId=${foreignWorkspaceId}`)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.incidents, [])
})

test('GET /incidents/:incidentId returns monitor details and events chronologically', async () => {
  const result = await request(`/api/v1/incidents/${incidentId}`)
  assert.equal(result.status, 200)
  assert.equal(result.body.incident.id, incidentId)
  assert.equal(result.body.incident.monitor.id, `monitor-${incidentId}`)
  assert.deepEqual(result.body.incident.events.map(({ id }) => id), ['event-open', 'event-late'])
})

test('GET /incidents/:incidentId hides foreign incidents and validates the ID', async () => {
  const foreign = await request(`/api/v1/incidents/${foreignIncidentId}`)
  assert.equal(foreign.status, 404)
  assert.equal(foreign.body.error.code, 'INCIDENT_NOT_FOUND')
  assert.equal((await request('/api/v1/incidents/not-a-uuid')).status, 400)
})

test('POST /incidents/:id/acknowledge changes status and writes one event transactionally', async () => {
  const prisma = makePrisma()
  const result = await request(`/api/v1/incidents/${incidentId}/acknowledge`, { method: 'POST', prisma })
  assert.equal(result.status, 200)
  assert.equal(result.body.incident.status, 'ACKNOWLEDGED')
  assert.ok(result.body.incident.acknowledgedAt)
  assert.deepEqual(prisma.state.eventCreates, [{
    workspaceId,
    incidentId,
    type: 'ACKNOWLEDGED',
    message: 'Incident acknowledged.',
  }])
  assert.equal(prisma.state.transactions, 1)
  assert.deepEqual(prisma.state.updates[0].where.status, { in: ['OPEN'] })
})

test('repeated acknowledgement is idempotent and resolved incidents cannot be acknowledged', async () => {
  const prisma = makePrisma()
  const first = await request(`/api/v1/incidents/${incidentId}/acknowledge`, { method: 'POST', prisma })
  const second = await request(`/api/v1/incidents/${incidentId}/acknowledge`, { method: 'POST', prisma })
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  assert.equal(prisma.state.eventCreates.length, 1)

  const resolved = await request(`/api/v1/incidents/${resolvedId}/acknowledge`, { method: 'POST' })
  assert.equal(resolved.status, 409)
  assert.equal(resolved.body.error.code, 'INCIDENT_STATE_CONFLICT')
})

test('manual acknowledgement and resolution create transactional email outbox entries', async () => {
  const channels = [
    { id: 'email-on', workspaceId, name: 'On call', type: 'EMAIL', enabled: true },
    { id: 'email-off', workspaceId, name: 'Disabled', type: 'EMAIL', enabled: false },
    { id: 'foreign-email', workspaceId: foreignWorkspaceId, name: 'Foreign', type: 'EMAIL', enabled: true },
  ]
  const ackPrisma = makePrisma({ channels })
  const acknowledged = await request(`/api/v1/incidents/${incidentId}/acknowledge`, { method: 'POST', prisma: ackPrisma })
  assert.equal(acknowledged.status, 200)
  assert.equal(ackPrisma.state.notifications.length, 1)
  assert.equal(ackPrisma.state.notifications[0].eventType, 'INCIDENT_ACKNOWLEDGED')
  assert.equal(ackPrisma.state.notifications[0].workspaceId, workspaceId)
  assert.match(ackPrisma.state.notifications[0].idempotencyKey, new RegExp(`${incidentId}:INCIDENT_ACKNOWLEDGED:email-on`))
  assert.equal(ackPrisma.state.events.filter((event) => event.type === 'NOTIFICATION_QUEUED').length, 1)

  const resolvePrisma = makePrisma({ channels })
  const resolved = await request(`/api/v1/incidents/${incidentId}/resolve`, { method: 'POST', prisma: resolvePrisma })
  assert.equal(resolved.status, 200)
  assert.equal(resolvePrisma.state.notifications[0].eventType, 'INCIDENT_RESOLVED')
  assert.equal(resolvePrisma.state.events.filter((event) => event.type === 'NOTIFICATION_QUEUED').length, 1)
})

test('POST /incidents/:id/resolve resolves OPEN and ACKNOWLEDGED incidents with an event', async () => {
  for (const targetId of [incidentId, acknowledgedId]) {
    const prisma = makePrisma()
    const result = await request(`/api/v1/incidents/${targetId}/resolve`, { method: 'POST', prisma })
    assert.equal(result.status, 200)
    assert.equal(result.body.incident.status, 'RESOLVED')
    assert.ok(result.body.incident.resolvedAt)
    assert.equal(prisma.state.eventCreates.length, 1)
    assert.equal(prisma.state.eventCreates[0].type, 'RESOLVED')
    assert.equal(prisma.state.eventCreates[0].workspaceId, workspaceId)
  }
})

test('repeated resolution is idempotent without changing an already resolved incident', async () => {
  const prisma = makePrisma()
  const first = await request(`/api/v1/incidents/${incidentId}/resolve`, { method: 'POST', prisma })
  const resolvedAt = first.body.incident.resolvedAt
  const second = await request(`/api/v1/incidents/${incidentId}/resolve`, { method: 'POST', prisma })
  assert.equal(second.status, 200)
  assert.equal(second.body.incident.resolvedAt, resolvedAt)
  assert.equal(prisma.state.eventCreates.length, 1)
})

test('all incident mutations reject a user outside the incident workspace', async () => {
  for (const action of ['acknowledge', 'resolve']) {
    const result = await request(`/api/v1/incidents/${foreignIncidentId}/${action}`, { method: 'POST' })
    assert.equal(result.status, 404)
    assert.equal(result.body.error.code, 'INCIDENT_NOT_FOUND')
  }
})

test('event creation failure rolls the status update back and returns a safe server error', async () => {
  const prisma = makePrisma({ eventError: new Error('private event storage detail') })
  const result = await request(`/api/v1/incidents/${incidentId}/acknowledge`, { method: 'POST', prisma })
  assert.equal(result.status, 500)
  assert.equal(result.body.error.code, 'INTERNAL_ERROR')
  assert.equal(result.body.error.message, 'An unexpected error occurred.')
  assert.notEqual(result.body.error.debug?.message, 'private event storage detail')
  assert.equal(prisma.state.incidents.find(({ id }) => id === incidentId).status, 'OPEN')
  assert.equal(prisma.state.events.some((event) => event.incidentId === incidentId && event.type === 'ACKNOWLEDGED'), false)
})

test('notification timeline failure rolls back the incident event, status and outbox row', async () => {
  const channels = [{ id: 'email-on', workspaceId, name: 'On call', type: 'EMAIL', enabled: true }]
  const prisma = makePrisma({ channels, eventError: (data) => data.type === 'NOTIFICATION_QUEUED' })
  const result = await request(`/api/v1/incidents/${incidentId}/acknowledge`, { method: 'POST', prisma })
  assert.equal(result.status, 500)
  assert.equal(prisma.state.incidents.find(({ id }) => id === incidentId).status, 'OPEN')
  assert.equal(prisma.state.events.some((event) => event.incidentId === incidentId && event.type === 'ACKNOWLEDGED'), false)
  assert.equal(prisma.state.notifications.length, 0)
})
