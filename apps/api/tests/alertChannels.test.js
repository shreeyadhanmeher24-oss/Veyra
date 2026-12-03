import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { SESSION_COOKIE_NAME } from '../src/config/auth.js'
import { hashSessionToken } from '../src/utils/sessionToken.js'

const token = Buffer.alloc(32, 71).toString('base64url')
const tokenHash = hashSessionToken(token)
const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const otherUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const workspaceId = '11111111-1111-4111-8111-111111111111'
const otherWorkspaceId = '22222222-2222-4222-8222-222222222222'
const foreignWorkspaceId = '33333333-3333-4333-8333-333333333333'
const channelId = '44444444-4444-4444-8444-444444444444'
const foreignChannelId = '55555555-5555-4555-8555-555555555555'
const createdAt = new Date('2026-11-20T10:00:00.000Z')

function makeChannel(id, channelWorkspaceId, overrides = {}) {
  return {
    id,
    workspaceId: channelWorkspaceId,
    name: `Email ${id}`,
    type: 'EMAIL',
    configuration: { recipients: ['ops@example.com'] },
    secretRef: 'vault://private/email-key',
    enabled: true,
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  }
}

function makePrisma() {
  const state = {
    memberships: [
      { userId, workspaceId },
      { userId, workspaceId: otherWorkspaceId },
      { userId: otherUserId, workspaceId: foreignWorkspaceId },
    ],
    channels: [makeChannel(channelId, workspaceId), makeChannel(foreignChannelId, foreignWorkspaceId)],
    creates: [],
    updates: [],
    listCalls: [],
  }

  const project = (channel, select) => Object.fromEntries(
    Object.keys(select).filter((key) => select[key]).map((key) => [key, channel[key]]),
  )
  const alertChannel = {
    async create({ data, select }) {
      state.creates.push(data)
      const channel = makeChannel(`created-${state.creates.length}`, data.workspaceId, data)
      state.channels.push(channel)
      return project(channel, select)
    },
    async findMany(args) {
      state.listCalls.push(args)
      return state.channels
        .filter((channel) => channel.workspaceId === args.where.workspaceId
          && channel.type === args.where.type
          && state.memberships.some((membership) => membership.workspaceId === channel.workspaceId
            && membership.userId === args.where.workspace.members.some.userId))
        .sort((left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id))
        .map((channel) => project(channel, args.select))
    },
    async findFirst({ where, select }) {
      const channel = state.channels.find((item) => item.id === where.id
        && item.type === where.type
        && state.memberships.some((membership) => membership.workspaceId === item.workspaceId
          && membership.userId === where.workspace.members.some.userId))
      return channel ? project(channel, select) : null
    },
    async update({ where, data, select }) {
      const channel = state.channels.find((item) => item.id === where.id)
      if (!channel) throw new Error('Channel disappeared during update')
      state.updates.push({ where, data })
      Object.assign(channel, data, { updatedAt: new Date() })
      return project(channel, select)
    },
  }

  const workspaceMember = {
    async findUnique({ where }) {
      const identity = where.workspaceId_userId
      return state.memberships.some((membership) => membership.workspaceId === identity.workspaceId
        && membership.userId === identity.userId) ? { id: 'membership-id' } : null
    },
  }

  return {
    state,
    alertChannel,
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
    async $transaction(run, options) {
      assert.deepEqual(options, { isolationLevel: 'Serializable' })
      return run({ workspaceMember, alertChannel })
    },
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
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/alert-channels${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(authenticated ? { cookie: `${SESSION_COOKIE_NAME}=${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await response.json(), prisma }
  } finally {
    server.close()
    await once(server, 'close')
  }
}

test('POST /alert-channels validates and stores a normalized EMAIL channel without exposing secretRef', async () => {
  const prisma = makePrisma()
  const result = await request('/', {
    method: 'POST', prisma,
    body: {
      workspaceId,
      name: 'Primary on-call',
      configuration: { recipients: [' Ops@Example.com ', 'secondary@example.org'], fromName: 'VEYRA Alerts' },
    },
  })

  assert.equal(result.status, 201)
  assert.equal(result.body.alertChannel.type, 'EMAIL')
  assert.deepEqual(result.body.alertChannel.configuration, {
    recipients: ['ops@example.com', 'secondary@example.org'], fromName: 'VEYRA Alerts',
  })
  assert.equal(Object.hasOwn(result.body.alertChannel, 'secretRef'), false)
  assert.deepEqual(prisma.state.creates[0], {
    workspaceId,
    name: 'Primary on-call',
    type: 'EMAIL',
    configuration: { recipients: ['ops@example.com', 'secondary@example.org'], fromName: 'VEYRA Alerts' },
  })
})

test('email channel validation rejects malformed, duplicate, empty and credential configuration', async () => {
  const invalidConfigurations = [
    { recipients: [] },
    { recipients: ['not-an-email'] },
    { recipients: ['Ops@example.com', 'ops@example.com'] },
    { recipients: ['ops@example.com'], smtpPassword: 'must-not-be-stored' },
    { recipients: ['ops@example.com'], apiKey: 'must-not-be-stored' },
    { recipients: ['ops@example.com'], fromName: 'VEYRA\r\nBcc: bad@example.com' },
  ]

  for (const configuration of invalidConfigurations) {
    const result = await request('/', { method: 'POST', body: { workspaceId, name: 'Ops', configuration } })
    assert.equal(result.status, 400, JSON.stringify(configuration))
    assert.equal(result.body.error.code, 'VALIDATION_ERROR')
  }
})

test('email channel list is workspace-scoped and requires authentication', async () => {
  const prisma = makePrisma()
  prisma.state.channels[0].configuration.smtpPassword = 'legacy-secret-must-not-be-returned'
  const result = await request(`?workspaceId=${workspaceId}`, { prisma })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.alertChannels.map(({ id }) => id), [channelId])
  assert.equal(Object.hasOwn(result.body.alertChannels[0], 'secretRef'), false)
  assert.deepEqual(result.body.alertChannels[0].configuration, { recipients: ['ops@example.com'] })

  const unauthenticated = await request(`?workspaceId=${workspaceId}`, { authenticated: false })
  assert.equal(unauthenticated.status, 401)

  const invalidQuery = await request('?workspaceId=not-a-uuid')
  assert.equal(invalidQuery.status, 400)
})

test('create, update and disable reject workspaces or channels the user cannot access', async () => {
  const create = await request('/', {
    method: 'POST',
    body: { workspaceId: foreignWorkspaceId, name: 'Foreign', configuration: { recipients: ['ops@example.com'] } },
  })
  assert.equal(create.status, 404)
  assert.equal(create.body.error.code, 'WORKSPACE_NOT_FOUND')

  const update = await request(`/${foreignChannelId}`, {
    method: 'PUT', body: { name: 'Changed', configuration: { recipients: ['ops@example.com'] } },
  })
  assert.equal(update.status, 404)
  assert.equal(update.body.error.code, 'ALERT_CHANNEL_NOT_FOUND')

  const disable = await request(`/${foreignChannelId}/disable`, { method: 'POST' })
  assert.equal(disable.status, 404)
  assert.equal(disable.body.error.code, 'ALERT_CHANNEL_NOT_FOUND')
})

test('workspace member can update email recipients and disable the channel', async () => {
  const prisma = makePrisma()
  const updated = await request(`/${channelId}`, {
    method: 'PUT', prisma,
    body: { name: 'Updated on-call', configuration: { recipients: ['new@example.com'] } },
  })
  assert.equal(updated.status, 200)
  assert.equal(updated.body.alertChannel.name, 'Updated on-call')
  assert.deepEqual(updated.body.alertChannel.configuration, { recipients: ['new@example.com'] })
  assert.equal(Object.hasOwn(updated.body.alertChannel, 'secretRef'), false)

  const disabled = await request(`/${channelId}/disable`, { method: 'POST', prisma })
  assert.equal(disabled.status, 200)
  assert.equal(disabled.body.alertChannel.enabled, false)
  assert.equal(Object.hasOwn(disabled.body.alertChannel, 'secretRef'), false)
})
