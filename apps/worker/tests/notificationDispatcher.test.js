import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createNotificationDispatcher,
  NOTIFICATION_DELIVERY_JOB_NAME,
  NOTIFICATION_QUEUE_NAME,
} from '../src/notifications/notificationDispatcher.js'

const workspaceId = '11111111-1111-4111-8111-111111111111'
const incidentId = '22222222-2222-4222-8222-222222222222'
const channelId = '33333333-3333-4333-8333-333333333333'

function notification(id, overrides = {}) {
  return {
    id,
    workspaceId,
    status: 'QUEUED',
    eventType: 'INCIDENT_OPENED',
    incident: { workspaceId },
    alertChannel: { workspaceId, type: 'EMAIL', enabled: true },
    ...overrides,
  }
}

function harness({ records = [], queryError, addError, batchSize } = {}) {
  const calls = { queries: [], adds: [], logs: [] }
  const prisma = {
    notification: {
      async findMany(query) {
        calls.queries.push(query)
        if (queryError) throw queryError
        return records.slice(query.skip, query.skip + query.take)
      },
      async updateMany(args) {
        calls.updates ??= []
        calls.updates.push(args)
        return { count: 1 }
      },
    },
  }
  const jobs = new Map()
  const queue = {
    async add(name, data, options) {
      calls.adds.push({ name, data, options })
      if (addError) throw addError
      if (!jobs.has(options.jobId)) jobs.set(options.jobId, { name, data, options })
      return jobs.get(options.jobId)
    },
  }
  const logger = {
    info: (...args) => calls.logs.push(['info', ...args]),
    warn: (...args) => calls.logs.push(['warn', ...args]),
    error: (...args) => calls.logs.push(['error', ...args]),
  }
  const dispatcher = createNotificationDispatcher({ prisma, queue, logger, batchSize })
  return { dispatcher, calls, jobs, records }
}

test('queued notifications enqueue on the dedicated queue using the notification ID as job ID', async () => {
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const { dispatcher, calls, jobs } = harness({ records: [notification(id)] })
  const result = await dispatcher.dispatchQueued()

  assert.equal(NOTIFICATION_QUEUE_NAME, 'veyra-notification-delivery')
  assert.deepEqual(result, { queried: 1, enqueued: 1, skipped: 0, errors: 0 })
  assert.equal(calls.adds[0].name, NOTIFICATION_DELIVERY_JOB_NAME)
  assert.deepEqual(calls.adds[0].data, { notificationId: id })
  assert.equal(calls.adds[0].options.jobId, id)
  assert.equal(calls.adds[0].options.removeOnComplete, false)
  assert.equal(calls.adds[0].options.removeOnFail, true)
  assert.equal(calls.adds[0].options.attempts, 5)
  assert.deepEqual(calls.adds[0].options.backoff, { type: 'exponential', delay: 1_000 })
  assert.equal(jobs.size, 1)
  assert.deepEqual(Object.keys(calls.queries[0].select).sort(), ['alertChannel', 'eventType', 'id', 'incident', 'status', 'workspaceId'])
})

test('SENT and FAILED notification rows are not dispatched', async () => {
  const { dispatcher, calls } = harness({ records: [
    notification('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { status: 'SENT' }),
    notification('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', { status: 'FAILED' }),
  ] })
  const result = await dispatcher.dispatchQueued()
  assert.equal(result.skipped, 2)
  assert.equal(calls.adds.length, 0)
})

test('repeated dispatch uses stable BullMQ IDs and creates one logical job', async () => {
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const { dispatcher, calls, jobs } = harness({ records: [notification(id)] })
  await dispatcher.dispatchQueued()
  await dispatcher.dispatchQueued()

  assert.equal(calls.adds.length, 2)
  assert.equal(jobs.size, 1)
  assert.equal([...jobs.keys()][0], id)
})

test('enqueuing additional queued pages prevents old backlog rows from starving later rows', async () => {
  const ids = [
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  ]
  const { dispatcher, calls, jobs } = harness({ records: ids.map((id) => notification(id)), batchSize: 2 })
  await dispatcher.dispatchQueued()
  await dispatcher.dispatchQueued()

  assert.deepEqual(calls.queries.map(({ skip, take }) => [skip, take]), [[0, 2], [2, 2]])
  assert.equal(jobs.size, 3)
})

test('invalid workspace, incident, channel and event relationships are skipped', async () => {
  const records = [
    notification('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { incident: { workspaceId: 'foreign' } }),
    notification('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', { alertChannel: { workspaceId: 'foreign', type: 'EMAIL', enabled: true } }),
    notification('cccccccc-cccc-4ccc-8ccc-cccccccccccc', { alertChannel: { workspaceId, type: 'WEBHOOK', enabled: true } }),
    notification('dddddddd-dddd-4ddd-8ddd-dddddddddddd', { alertChannel: { workspaceId, type: 'EMAIL', enabled: false } }),
    notification('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', { eventType: 'UNSUPPORTED' }),
  ]
  const { dispatcher, calls } = harness({ records })
  const result = await dispatcher.dispatchQueued()
  assert.deepEqual(result, { queried: records.length, enqueued: 0, skipped: records.length, errors: 0 })
  assert.equal(calls.adds.length, 0)
  assert.equal(calls.updates.length, records.length)
})

test('Redis enqueue failures leave the persisted notification queued for a later pass', async () => {
  const row = notification('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
  const { dispatcher, calls, records } = harness({ records: [row], addError: Object.assign(new Error('private redis details'), { code: 'ECONNRESET' }) })
  const result = await dispatcher.dispatchQueued()

  assert.deepEqual(result, { queried: 1, enqueued: 0, skipped: 0, errors: 1 })
  assert.equal(records[0].status, 'QUEUED')
  assert.equal(calls.logs[0][1].notificationId, row.id)
  assert.notEqual(calls.logs[0][1].message, 'private redis details')
})

test('database query failures are logged safely and returned without throwing', async () => {
  const error = Object.assign(new Error('database URL and recipient data'), { code: 'P1001' })
  const { dispatcher, calls } = harness({ queryError: error })
  const result = await dispatcher.dispatchQueued()

  assert.deepEqual(result, { queried: 0, enqueued: 0, skipped: 0, errors: 1 })
  assert.equal(calls.adds.length, 0)
  assert.deepEqual(calls.logs[0][1], { errorName: 'Error', errorCode: 'P1001' })
})
