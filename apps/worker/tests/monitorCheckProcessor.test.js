import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MonitorFailureCode } from '../src/monitoring/httpMonitorChecker.js'
import { createMonitorCheckProcessor, monitorCheckExecutionId } from '../src/monitoring/monitorCheckProcessor.js'

const monitorId = '123e4567-e89b-42d3-a456-426614174000'
const baseMonitor = {
  id: monitorId,
  name: 'Production API',
  workspaceId: '123e4567-e89b-42d3-a456-426614174001',
  targetUrl: 'https://status.example.org/health?key=private',
  timeoutSeconds: 10,
  failureThreshold: 3,
  recoveryThreshold: 2,
  status: 'ACTIVE',
}

function makeProcessor({
  monitor = baseMonitor,
  lockResult = 'OK',
  outcome,
  createError,
  createToken,
  redisSet,
  redisEval,
  logger = { error() {} },
  checkHistory = [],
  activeIncident = null,
  incidentCreateError,
  conflictIncident,
  incidentEventError,
  incidentUpdateError,
  notificationChannels = [],
  notificationDuplicate = false,
  notificationCreateError,
  notificationCreateErrorCount = Infinity,
  checker,
  uniqueConflictOnCreate = false,
} = {}) {
  const calls = {
    set: [], eval: [], find: [], findExecution: [], create: [], checker: [], findChecks: [],
    findIncidents: [], createIncidents: [], updateIncidents: [], createEvents: [],
    findAlertChannels: [], notifications: [], transactionOps: [],
  }
  const checks = [...checkHistory]
  let checkSequence = 0
  let simulateUniqueConflict = uniqueConflictOnCreate
  let notificationFailuresRemaining = notificationCreateErrorCount
  const incidents = activeIncident ? [activeIncident] : []
  const notifications = []
  const incidentEvents = []
  let clockSequence = 0
  let monotonicSequence = 100
  const findIncident = ({ where }) => incidents.find((incident) => (
    incident.monitorId === where.monitorId
    && incident.workspaceId === where.workspaceId
    && where.status.in.includes(incident.status)
  )) ?? null
  const incidentModel = {
    findFirst: async (query) => {
      calls.findIncidents.push(query)
      calls.transactionOps.push('findActive')
      return findIncident(query)
    },
    create: async (query) => {
      calls.createIncidents.push(query)
      calls.transactionOps.push('createIncident')
      if (incidentCreateError) {
        if (conflictIncident) incidents.push(conflictIncident)
        throw incidentCreateError
      }
      const incident = { id: 'incident-id', ...query.data }
      incidents.push(incident)
      return { id: incident.id }
    },
    updateMany: async (query) => {
      calls.updateIncidents.push(query)
      calls.transactionOps.push('resolveIncident')
      if (incidentUpdateError) throw incidentUpdateError
      const incident = incidents.find((candidate) => candidate.id === query.where.id
        && candidate.workspaceId === query.where.workspaceId
        && candidate.monitorId === query.where.monitorId
        && query.where.status.in.includes(candidate.status))
      if (!incident) return { count: 0 }
      Object.assign(incident, query.data)
      return { count: 1 }
    },
  }
  const incidentEventModel = {
    create: async (query) => {
      calls.createEvents.push(query)
      calls.transactionOps.push('createEvent')
      if (incidentEventError) throw incidentEventError
      incidentEvents.push(query.data)
      return { id: 'incident-event-id' }
    },
  }
  const alertChannelModel = {
    findMany: async (query) => {
      calls.findAlertChannels.push(query)
      return notificationChannels
        .filter((channel) => channel.workspaceId === query.where.workspaceId
          && channel.type === query.where.type && channel.enabled === query.where.enabled)
        .map(({ id, name }) => ({ id, name }))
    },
  }
  const notificationModel = {
    createMany: async (query) => {
      calls.notifications.push(query)
      calls.transactionOps.push('createNotification')
      if (notificationCreateError && notificationFailuresRemaining > 0) {
        notificationFailuresRemaining -= 1
        throw notificationCreateError
      }
      if (notificationDuplicate) return { count: 0 }
      notifications.push(...query.data)
      return { count: query.data.length }
    },
  }
  const prisma = {
    monitor: { findUnique: async (query) => { calls.find.push(query); return monitor } },
    monitorCheck: {
      findUnique: async (query) => {
        calls.findExecution.push(query)
        return checks.find(({ executionId }) => executionId === query.where.executionId) ?? null
      },
      create: async (query) => {
        calls.create.push(query)
        if (createError) throw createError
        if (simulateUniqueConflict) {
          simulateUniqueConflict = false
          const winner = { id: 'concurrent-check', ...query.data, createdAt: query.data.checkedAt }
          checks.push(winner)
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
        }
        if (checks.some(({ executionId }) => executionId === query.data.executionId)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
        }
        const sequence = ++checkSequence
        const check = { id: sequence === 1 ? 'check-id' : `check-id-${sequence}`, ...query.data, createdAt: query.data.checkedAt }
        checks.push(check)
        return Object.fromEntries(Object.keys(query.select).map((key) => [key, check[key]]))
      },
      findMany: async (query) => {
        calls.findChecks.push(query)
        return checks.slice().sort((left, right) => (
          right.checkedAt - left.checkedAt
          || right.createdAt - left.createdAt
          || right.id.localeCompare(left.id)
        )).slice(0, query.take).map(({ id, status }) => ({ id, status }))
      },
    },
    incident: {
      findFirst: async (query) => {
        calls.findIncidents.push(query)
        return findIncident(query)
      },
    },
    $transaction: async (callback) => {
      calls.transactionOps.push('begin')
      const incidentsBefore = incidents.map((incident) => ({ reference: incident, values: { ...incident } }))
      const notificationsBefore = notifications.slice()
      const eventsBefore = incidentEvents.slice()
      try {
        const result = await callback({
          incident: incidentModel,
          incidentEvent: incidentEventModel,
          alertChannel: alertChannelModel,
          notification: notificationModel,
        })
        calls.transactionOps.push('commit')
        return result
      } catch (error) {
        for (const item of incidentsBefore) Object.assign(item.reference, item.values)
        incidents.splice(0, incidents.length, ...incidentsBefore.map(({ reference }) => reference))
        if (conflictIncident && !incidents.some((incident) => incident.id === conflictIncident.id)) incidents.push(conflictIncident)
        notifications.splice(0, notifications.length, ...notificationsBefore)
        incidentEvents.splice(0, incidentEvents.length, ...eventsBefore)
        throw error
      }
    },
  }
  let lockOwner = null
  const redis = {
    set: async (...args) => {
      calls.set.push(args)
      const result = redisSet ? await redisSet(...args) : lockResult
      if (result === 'OK') lockOwner = args[1]
      return result
    },
    get: async (...args) => { calls.get ??= []; calls.get.push(args); return lockOwner },
    eval: async (...args) => {
      calls.eval.push(args)
      const result = redisEval ? await redisEval(...args) : 1
      if (args[0].includes("redis.call('del'") && Number(result) === 1) lockOwner = null
      return result
    },
  }
  const processorOptions = {
    prisma,
    redis,
    logger,
    checker: async (...args) => { calls.checker.push(args); return checker ? checker(...args) : outcome ?? { status: 'SUCCEEDED', responseStatusCode: 204, failureCode: null } },
    now: () => new Date(new Date('2026-01-01T00:00:00.000Z').getTime() + clockSequence++ * 25),
    monotonicNow: () => { const value = monotonicSequence; monotonicSequence += 25; return value },
  }
  if (createToken !== false) processorOptions.createToken = createToken ?? (() => 'a'.repeat(64))
  const processMonitorJob = createMonitorCheckProcessor(processorOptions)
  const processor = (job) => processMonitorJob({ id: 'scheduled-tick-1', ...job })
  return { processor, calls, notifications, incidentEvents, incidents, checks }
}

function previousCheck(id, status, checkedAt, extra = {}) {
  const timestamp = new Date(checkedAt)
  return {
    id,
    status,
    checkedAt: timestamp,
    createdAt: timestamp,
    workspaceId: baseMonitor.workspaceId,
    monitorId,
    responseStatusCode: null,
    failureCode: null,
    ...extra,
  }
}

test('persists successful check details and releases the distributed lock safely', async () => {
  const { processor, calls } = makeProcessor()
  const result = await processor({ name: 'monitor.check', data: { monitorId } })

  assert.deepEqual(result, { checkId: 'check-id', status: 'SUCCEEDED' })
  assert.equal(calls.checker[0][0], baseMonitor.targetUrl)
  assert.equal(calls.checker[0][1], 10_000)
  assert.deepEqual(calls.create[0].data, {
    executionId: monitorCheckExecutionId(monitorId, 'scheduled-tick-1'),
    workspaceId: baseMonitor.workspaceId,
    monitorId,
    status: 'SUCCEEDED',
    checkedAt: new Date('2026-01-01T00:00:00.000Z'),
    completedAt: new Date('2026-01-01T00:00:00.025Z'),
    latencyMs: 25,
    responseStatusCode: 204,
    failureCode: null,
  })
  assert.equal(calls.set[0][2], 'PX')
  assert.equal(calls.set[0][3], 40_000)
  assert.equal(calls.set[0][4], 'NX')
  assert.equal(calls.set[0][1].startsWith(`${monitorCheckExecutionId(monitorId, 'scheduled-tick-1')}:`), true)
  assert.equal(calls.set[0][1].split(':').at(-1).length, 64)
  assert.equal(calls.eval[0][3], calls.set[0][1])
  assert.match(calls.eval[0][0], /redis\.call\('get', KEYS\[1\]\) == ARGV\[1\]/)
})

test('default lock tokens are unique cryptographically random 32-byte hex values', async () => {
  const first = makeProcessor({ createToken: false })
  const second = makeProcessor({ createToken: false })
  await first.processor({ name: 'monitor.check', data: { monitorId } })
  await second.processor({ name: 'monitor.check', data: { monitorId } })

  const firstToken = first.calls.set[0][1]
  const secondToken = second.calls.set[0][1]
  assert.match(firstToken.split(':').at(-1), /^[0-9a-f]{64}$/)
  assert.match(secondToken.split(':').at(-1), /^[0-9a-f]{64}$/)
  assert.notEqual(firstToken, secondToken)
})

test('persists non-2xx and timeout results with bounded safe failure codes', async () => {
  const non2xx = makeProcessor({ outcome: { status: 'FAILED', responseStatusCode: 502, failureCode: MonitorFailureCode.HTTP_NON_2XX } })
  await non2xx.processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(non2xx.calls.create[0].data.failureCode, 'HTTP_NON_2XX')
  assert.equal(non2xx.calls.create[0].data.responseStatusCode, 502)

  const timeout = makeProcessor({ outcome: { status: 'TIMED_OUT', responseStatusCode: null, failureCode: MonitorFailureCode.REQUEST_TIMEOUT } })
  await timeout.processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(timeout.calls.create[0].data.status, 'TIMED_OUT')
  assert.equal(timeout.calls.create[0].data.failureCode, 'REQUEST_TIMEOUT')
})

test('skips overlapping ticks after one monitor read without creating checks', async () => {
  const { processor, calls } = makeProcessor({ lockResult: null })
  assert.deepEqual(await processor({ name: 'monitor.check', data: { monitorId } }), { skipped: true, reason: 'check_already_running' })
  assert.equal(calls.find.length, 1)
  assert.equal(calls.create.length, 0)
  assert.equal(calls.eval.length, 0)
})

test('skips missing or inactive monitors before acquiring a lock', async () => {
  for (const monitor of [null, { ...baseMonitor, status: 'PAUSED' }]) {
    const { processor, calls } = makeProcessor({ monitor })
    const result = await processor({ name: 'monitor.check', data: { monitorId } })
    assert.equal(result.skipped, true)
    assert.equal(calls.create.length, 0)
    assert.equal(calls.eval.length, 0)
  }
})

test('database persistence errors propagate for BullMQ failure handling and still release the lock', async () => {
  const { processor, calls } = makeProcessor({ createError: new Error('database unavailable') })
  await assert.rejects(processor({ name: 'monitor.check', data: { monitorId } }), /database unavailable/)
  assert.equal(calls.create.length, 1)
  assert.equal(calls.eval.length, 1)
})

test('Redis acquisition failures propagate without running a check', async () => {
  const expected = new Error('redis unavailable')
  const { processor, calls } = makeProcessor({ redisSet: async () => { throw expected } })
  await assert.rejects(processor({ name: 'monitor.check', data: { monitorId } }), (error) => error === expected)
  assert.equal(calls.checker.length, 0)
  assert.equal(calls.create.length, 0)
  assert.equal(calls.eval.length, 0)
})

test('extends a lease when the refreshed monitor timeout grows and skips if the lease was lost', async () => {
  const refreshed = { ...baseMonitor, timeoutSeconds: 30 }
  let reads = 0
  const calls = { set: [], eval: [], create: [], checker: [] }
  const prisma = {
    monitor: { findUnique: async () => (++reads === 1 ? baseMonitor : refreshed) },
    monitorCheck: {
      findUnique: async () => null,
      create: async (query) => { calls.create.push(query); return { id: 'check-id', ...query.data } },
    },
  }
  const redis = {
    set: async (...args) => { calls.set.push(args); return 'OK' },
    eval: async (...args) => { calls.eval.push(args); return 0 },
  }
  const processor = createMonitorCheckProcessor({
    prisma, redis, logger: { error() {} }, checker: async (...args) => { calls.checker.push(args); return { status: 'SUCCEEDED', responseStatusCode: 200, failureCode: null } },
  })
  assert.deepEqual(await processor({ id: 'lease-test-tick', name: 'monitor.check', data: { monitorId } }), { skipped: true, reason: 'check_lock_lost' })
  assert.equal(calls.set[0][3], 40_000)
  assert.equal(calls.eval.length, 2)
  assert.equal(calls.eval[0][0].includes('pexpire'), true)
  assert.equal(calls.eval[0][4], 60_000)
  assert.equal(calls.eval[1][0].includes("redis.call('del'"), true)
  assert.equal(calls.eval[1][3], calls.set[0][1])
  assert.equal(calls.checker.length, 0)
  assert.equal(calls.create.length, 0)
})

test('release errors are logged without masking the monitor result', async () => {
  const errors = []
  const { processor, calls } = makeProcessor({ logger: { error: (...args) => errors.push(args) }, redisEval: async () => {
    if (calls.eval.length === 1) throw new Error('release failed')
    return 1
  } })
  // The normal path has no lease extension; the first eval is the token-checked release.
  const result = await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(result.status, 'SUCCEEDED')
  assert.equal(calls.eval.length, 1)
  assert.equal(errors.length, 1)
  assert.equal(errors[0][1], 'Monitor lock release failed')
})

test('does not create an incident below the consecutive failure threshold', async () => {
  const { processor, calls } = makeProcessor({
    outcome: { status: 'FAILED', responseStatusCode: 503, failureCode: 'HTTP_NON_2XX' },
    checkHistory: [
      previousCheck('prior-failure', 'FAILED', '2025-12-31T23:59:59.000Z'),
      previousCheck('prior-success', 'SUCCEEDED', '2025-12-31T23:59:58.000Z'),
      previousCheck('older-failure', 'FAILED', '2025-12-31T23:59:57.000Z'),
    ],
  })

  const result = await processor({ name: 'monitor.check', data: { monitorId } })
  assert.deepEqual(result, { checkId: 'check-id', status: 'FAILED' })
  assert.equal(calls.findChecks[0].take, baseMonitor.failureThreshold)
  assert.deepEqual(calls.findChecks[0].orderBy, [
    { checkedAt: 'desc' },
    { createdAt: 'desc' },
    { id: 'desc' },
  ])
  assert.equal(calls.createIncidents.length, 0)
  assert.equal(calls.createEvents.length, 0)
  assert.equal(calls.eval.length, 1)
})

test('creates one MEDIUM incident when the failure streak exactly reaches threshold', async () => {
  const { processor, calls } = makeProcessor({
    outcome: { status: 'FAILED', responseStatusCode: 500, failureCode: 'HTTP_NON_2XX' },
    checkHistory: [
      previousCheck('prior-failure-2', 'TIMED_OUT', '2025-12-31T23:59:59.000Z', { failureCode: 'REQUEST_TIMEOUT' }),
      previousCheck('prior-failure-1', 'FAILED', '2025-12-31T23:59:58.000Z', { responseStatusCode: 502 }),
    ],
  })

  const result = await processor({ name: 'monitor.check', data: { monitorId } })
  assert.deepEqual(result, { checkId: 'check-id', status: 'FAILED' })
  assert.deepEqual(calls.createIncidents[0].data, {
    workspaceId: baseMonitor.workspaceId,
    monitorId,
    title: 'Monitor Production API is failing',
    severity: 'MEDIUM',
    status: 'OPEN',
  })
  assert.deepEqual(calls.createEvents[0].data, {
    workspaceId: baseMonitor.workspaceId,
    incidentId: 'incident-id',
    type: 'OPENED',
    message: 'Monitor failed 3 consecutive checks.',
    metadata: {
      monitorId,
      failureCount: 3,
      failureThreshold: 3,
      latestCheckId: 'check-id',
      checkStatus: 'FAILED',
      failureCode: 'HTTP_NON_2XX',
      responseStatusCode: 500,
    },
  })
  assert.ok(calls.transactionOps.indexOf('createIncident') > calls.transactionOps.indexOf('begin'))
  assert.ok(calls.transactionOps.indexOf('createEvent') > calls.transactionOps.indexOf('createIncident'))
  assert.ok(calls.transactionOps.indexOf('commit') > calls.transactionOps.indexOf('createEvent'))
  assert.equal(calls.eval.length, 1)
})

test('automatic incident opening creates an idempotent workspace-scoped notification outbox row', async () => {
  const channels = [
    { id: 'email-enabled', workspaceId: baseMonitor.workspaceId, name: 'On call', type: 'EMAIL', enabled: true },
    { id: 'email-disabled', workspaceId: baseMonitor.workspaceId, name: 'Disabled', type: 'EMAIL', enabled: false },
    { id: 'email-foreign', workspaceId: 'foreign-workspace', name: 'Foreign', type: 'EMAIL', enabled: true },
  ]
  const { processor, calls, notifications, incidentEvents } = makeProcessor({
    notificationChannels: channels,
    monitor: { ...baseMonitor, failureThreshold: 1 },
    outcome: { status: 'FAILED', responseStatusCode: 503, failureCode: 'HTTP_NON_2XX' },
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].workspaceId, baseMonitor.workspaceId)
  assert.equal(notifications[0].incidentId, 'incident-id')
  assert.equal(notifications[0].alertChannelId, 'email-enabled')
  assert.equal(notifications[0].eventType, 'INCIDENT_OPENED')
  assert.match(notifications[0].idempotencyKey, /^incident-id:INCIDENT_OPENED:email-enabled$/)
  assert.equal(incidentEvents.filter(({ type }) => type === 'NOTIFICATION_QUEUED').length, 1)
  assert.equal(calls.createEvents[1].data.metadata.alertChannelId, 'email-enabled')
})

test('retries reuse a persisted failure and complete rolled-back incident and outbox side effects once', async () => {
  const outboxError = new Error('simulated outbox failure')
  const { processor, calls, notifications, incidentEvents, incidents } = makeProcessor({
    notificationChannels: [{ id: 'email-enabled', workspaceId: baseMonitor.workspaceId, name: 'On call', type: 'EMAIL', enabled: true }],
    notificationCreateError: outboxError,
    notificationCreateErrorCount: 1,
    monitor: { ...baseMonitor, failureThreshold: 1 },
    outcome: { status: 'FAILED', responseStatusCode: 503, failureCode: 'HTTP_NON_2XX' },
  })
  const retryJob = { id: 'repeat:scheduler:1710000000000', name: 'monitor.check', data: { monitorId } }

  await assert.rejects(processor(retryJob), (error) => error === outboxError)
  assert.equal(calls.create.length, 1)
  assert.equal(calls.checker.length, 1)
  assert.equal(incidents.length, 0)
  assert.equal(incidentEvents.length, 0)
  assert.equal(notifications.length, 0)

  assert.deepEqual(await processor(retryJob), { checkId: 'check-id', status: 'FAILED' })
  assert.deepEqual(await processor(retryJob), { checkId: 'check-id', status: 'FAILED' })
  assert.equal(calls.create.length, 1)
  assert.equal(calls.checker.length, 1)
  assert.equal(incidents.length, 1)
  assert.equal(incidentEvents.filter(({ type }) => type === 'OPENED').length, 1)
  assert.equal(incidentEvents.filter(({ type }) => type === 'NOTIFICATION_QUEUED').length, 1)
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].idempotencyKey, 'incident-id:INCIDENT_OPENED:email-enabled')
})

test('retries replay recovery after its outbox transaction rolls back without duplicating resolution events', async () => {
  const outboxError = new Error('simulated recovery outbox failure')
  const incident = { id: 'active-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'OPEN' }
  const { processor, calls, notifications, incidentEvents } = makeProcessor({
    activeIncident: incident,
    notificationChannels: [{ id: 'email-enabled', workspaceId: baseMonitor.workspaceId, name: 'On call', type: 'EMAIL', enabled: true }],
    notificationCreateError: outboxError,
    notificationCreateErrorCount: 1,
    checkHistory: [previousCheck('prior-success', 'SUCCEEDED', '2025-12-31T23:59:59.000Z')],
  })
  const retryJob = { id: 'repeat:scheduler:1710000001000', name: 'monitor.check', data: { monitorId } }

  await assert.rejects(processor(retryJob), (error) => error === outboxError)
  assert.equal(incident.status, 'OPEN')
  assert.equal(incidentEvents.length, 0)
  assert.equal(notifications.length, 0)
  assert.equal(calls.create.length, 1)
  assert.equal(calls.checker.length, 1)

  await processor(retryJob)
  await processor(retryJob)
  assert.equal(calls.create.length, 1)
  assert.equal(calls.checker.length, 1)
  assert.equal(incident.status, 'RESOLVED')
  assert.equal(incidentEvents.filter(({ type }) => type === 'RESOLVED').length, 1)
  assert.equal(incidentEvents.filter(({ type }) => type === 'NOTIFICATION_QUEUED').length, 1)
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].eventType, 'INCIDENT_RESOLVED')
})

test('concurrent executions of the same scheduled job are serialized by the distributed lock', async () => {
  let lockHeld = false
  let releaseCheck
  let checkStarted
  const checkGate = new Promise((resolve) => { releaseCheck = resolve })
  const started = new Promise((resolve) => { checkStarted = resolve })
  let requests = 0
  const { processor, calls } = makeProcessor({
    redisSet: async () => {
      if (lockHeld) return null
      lockHeld = true
      return 'OK'
    },
    redisEval: async () => { lockHeld = false; return 1 },
    checker: async () => {
      requests += 1
      checkStarted()
      await checkGate
      return { status: 'SUCCEEDED', responseStatusCode: 200, failureCode: null }
    },
  })
  const job = { id: 'repeat:scheduler:1710000002000', name: 'monitor.check', data: { monitorId } }
  const first = processor(job)
  await started
  await assert.rejects(processor(job), /Monitor check job is already in progress/)
  releaseCheck()
  await first
  assert.equal(requests, 1)
  assert.equal(calls.create.length, 1)
})

test('a unique execution ID conflict reuses the winner check and reconciles its side effects', async () => {
  const { processor, calls, checks, incidents } = makeProcessor({
    uniqueConflictOnCreate: true,
    monitor: { ...baseMonitor, failureThreshold: 1 },
    outcome: { status: 'FAILED', responseStatusCode: 500, failureCode: 'HTTP_NON_2XX' },
  })
  const result = await processor({ id: 'repeat:scheduler:1710000003000', name: 'monitor.check', data: { monitorId } })
  assert.deepEqual(result, { checkId: 'concurrent-check', status: 'FAILED' })
  assert.equal(checks.length, 1)
  assert.equal(calls.checker.length, 1)
  assert.equal(incidents.length, 1)
})

test('different scheduled ticks for one monitor persist distinct checks', async () => {
  const { processor, calls } = makeProcessor()
  await processor({ id: 'repeat:scheduler:1710000004000', name: 'monitor.check', data: { monitorId } })
  await processor({ id: 'repeat:scheduler:1710000005000', name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.create.length, 2)
  assert.equal(calls.checker.length, 2)
  assert.notEqual(calls.create[0].data.executionId, calls.create[1].data.executionId)
  assert.notEqual(calls.create[0].data.executionId, monitorCheckExecutionId('223e4567-e89b-42d3-a456-426614174000', 'repeat:scheduler:1710000004000'))
})

test('automatic recovery creates a RESOLVED notification outbox row for the active workspace', async () => {
  const incident = { id: 'active-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'OPEN' }
  const { processor, notifications, incidentEvents } = makeProcessor({
    activeIncident: incident,
    notificationChannels: [{ id: 'email-enabled', workspaceId: baseMonitor.workspaceId, name: 'On call', type: 'EMAIL', enabled: true }],
    checkHistory: [previousCheck('prior-success', 'SUCCEEDED', '2025-12-31T23:59:59.000Z')],
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].incidentId, 'active-incident')
  assert.equal(notifications[0].eventType, 'INCIDENT_RESOLVED')
  assert.equal(notifications[0].idempotencyKey, 'active-incident:INCIDENT_RESOLVED:email-enabled')
  assert.equal(incidentEvents.filter(({ type }) => type === 'NOTIFICATION_QUEUED').length, 1)
})

test('disabled or absent email channels do not create notifications or change incident behavior', async () => {
  for (const notificationChannels of [[], [
    { id: 'email-disabled', workspaceId: baseMonitor.workspaceId, name: 'Disabled', type: 'EMAIL', enabled: false },
  ]]) {
    const { processor, notifications, incidents, incidentEvents, calls } = makeProcessor({
      notificationChannels,
      monitor: { ...baseMonitor, failureThreshold: 1 },
      outcome: { status: 'FAILED', responseStatusCode: 500, failureCode: 'HTTP_NON_2XX' },
    })
    const result = await processor({ name: 'monitor.check', data: { monitorId } })
    assert.equal(result.status, 'FAILED')
    assert.equal(incidents.length, 1)
    assert.equal(notifications.length, 0)
    assert.equal(incidentEvents.some(({ type }) => type === 'NOTIFICATION_QUEUED'), false)
    assert.equal(calls.createEvents[0].data.type, 'OPENED')
  }
})

test('duplicate notification idempotency conflicts create no duplicate queued timeline event', async () => {
  const { processor, calls, notifications, incidentEvents } = makeProcessor({
    notificationChannels: [{ id: 'email-channel', workspaceId: baseMonitor.workspaceId, name: 'On call', type: 'EMAIL', enabled: true }],
    notificationDuplicate: true,
    monitor: { ...baseMonitor, failureThreshold: 1 },
    outcome: { status: 'FAILED', responseStatusCode: 500, failureCode: 'HTTP_NON_2XX' },
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.notifications.length, 1)
  assert.equal(calls.notifications[0].skipDuplicates, true)
  assert.equal(notifications.length, 0)
  assert.equal(incidentEvents.some(({ type }) => type === 'NOTIFICATION_QUEUED'), false)
})

test('notification outbox failure rolls back automatic incident state and releases the lock', async () => {
  const expected = new Error('notification persistence failed')
  const { processor, calls, notifications, incidents, incidentEvents } = makeProcessor({
    notificationChannels: [{ id: 'email-channel', workspaceId: baseMonitor.workspaceId, name: 'On call', type: 'EMAIL', enabled: true }],
    notificationCreateError: expected,
    monitor: { ...baseMonitor, failureThreshold: 1 },
    outcome: { status: 'FAILED', responseStatusCode: 500, failureCode: 'HTTP_NON_2XX' },
  })

  await assert.rejects(processor({ name: 'monitor.check', data: { monitorId } }), (error) => error === expected)
  assert.equal(incidents.length, 0)
  assert.equal(notifications.length, 0)
  assert.equal(incidentEvents.length, 0)
  assert.equal(calls.eval.length, 1)
})

test('a successful check breaks the preceding failure streak', async () => {
  const { processor, calls } = makeProcessor({
    outcome: { status: 'SUCCEEDED', responseStatusCode: 200, failureCode: null },
    checkHistory: [
      previousCheck('prior-failure-2', 'FAILED', '2025-12-31T23:59:59.000Z'),
      previousCheck('prior-failure-1', 'TIMED_OUT', '2025-12-31T23:59:58.000Z'),
    ],
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.findChecks.length, 1)
  assert.equal(calls.findChecks[0].take, baseMonitor.recoveryThreshold)
  assert.equal(calls.createIncidents.length, 0)
  assert.equal(calls.createEvents.length, 0)
})

test('TIMED_OUT checks count toward the failure threshold and include available evidence', async () => {
  const { processor, calls } = makeProcessor({
    outcome: { status: 'TIMED_OUT', responseStatusCode: null, failureCode: 'REQUEST_TIMEOUT' },
    checkHistory: [
      previousCheck('prior-failure-2', 'FAILED', '2025-12-31T23:59:59.000Z'),
      previousCheck('prior-failure-1', 'TIMED_OUT', '2025-12-31T23:59:58.000Z'),
    ],
  })

  const result = await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(result.status, 'TIMED_OUT')
  assert.equal(calls.createIncidents[0].data.workspaceId, baseMonitor.workspaceId)
  assert.equal(calls.createIncidents[0].data.monitorId, monitorId)
  assert.equal(calls.createEvents[0].data.metadata.checkStatus, 'TIMED_OUT')
  assert.equal(calls.createEvents[0].data.metadata.failureCode, 'REQUEST_TIMEOUT')
  assert.equal(calls.createEvents[0].data.metadata.responseStatusCode, null)
})

test('existing OPEN incidents prevent duplicate incidents and OPENED events', async () => {
  const activeIncident = { id: 'existing-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'OPEN' }
  const { processor, calls } = makeProcessor({
    activeIncident,
    outcome: { status: 'FAILED', responseStatusCode: 500, failureCode: 'HTTP_NON_2XX' },
    checkHistory: [previousCheck('prior-1', 'FAILED', '2025-12-31T23:59:59.000Z'), previousCheck('prior-2', 'FAILED', '2025-12-31T23:59:58.000Z')],
  })

  const result = await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(result.status, 'FAILED')
  assert.equal(calls.findIncidents.length, 1)
  assert.equal(calls.findIncidents[0].where.status.in.includes('OPEN'), true)
  assert.equal(calls.createIncidents.length, 0)
  assert.equal(calls.createEvents.length, 0)
  assert.equal(activeIncident.status, 'OPEN')
})

test('existing ACKNOWLEDGED incidents prevent duplicates without changing status', async () => {
  const activeIncident = { id: 'acknowledged-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'ACKNOWLEDGED' }
  const { processor, calls } = makeProcessor({
    activeIncident,
    outcome: { status: 'FAILED', responseStatusCode: 500, failureCode: 'HTTP_NON_2XX' },
    checkHistory: [previousCheck('prior-1', 'FAILED', '2025-12-31T23:59:59.000Z'), previousCheck('prior-2', 'FAILED', '2025-12-31T23:59:58.000Z')],
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.createIncidents.length, 0)
  assert.equal(calls.createEvents.length, 0)
  assert.equal(activeIncident.status, 'ACKNOWLEDGED')
})

test('handles a unique conflict when another creator has already opened the incident', async () => {
  const existingIncident = { id: 'racing-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'OPEN' }
  const { processor, calls } = makeProcessor({
    incidentCreateError: Object.assign(new Error('unique conflict'), { code: 'P2002' }),
    conflictIncident: existingIncident,
    outcome: { status: 'FAILED', responseStatusCode: 500, failureCode: 'HTTP_NON_2XX' },
    checkHistory: [previousCheck('prior-1', 'FAILED', '2025-12-31T23:59:59.000Z'), previousCheck('prior-2', 'FAILED', '2025-12-31T23:59:58.000Z')],
  })

  const result = await processor({ name: 'monitor.check', data: { monitorId } })
  assert.deepEqual(result, { checkId: 'check-id', status: 'FAILED' })
  assert.equal(calls.createIncidents.length, 1)
  assert.equal(calls.createEvents.length, 0)
  assert.equal(calls.findIncidents.length, 2)
  assert.equal(calls.eval.length, 1)
})

test('incident-event persistence errors propagate while rolling through Redis lock cleanup', async () => {
  const expected = new Error('event persistence failed')
  const { processor, calls } = makeProcessor({
    incidentEventError: expected,
    outcome: { status: 'FAILED', responseStatusCode: 500, failureCode: 'HTTP_NON_2XX' },
    checkHistory: [previousCheck('prior-1', 'FAILED', '2025-12-31T23:59:59.000Z'), previousCheck('prior-2', 'FAILED', '2025-12-31T23:59:58.000Z')],
  })

  await assert.rejects(processor({ name: 'monitor.check', data: { monitorId } }), (error) => error === expected)
  assert.equal(calls.createIncidents.length, 1)
  assert.equal(calls.createEvents.length, 1)
  assert.equal(calls.eval.length, 1)
})

test('does not resolve an incident below the consecutive recovery threshold', async () => {
  const incident = { id: 'active-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'OPEN' }
  const { processor, calls } = makeProcessor({
    activeIncident: incident,
    checkHistory: [previousCheck('prior-failure', 'FAILED', '2025-12-31T23:59:59.000Z')],
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.findChecks[0].take, baseMonitor.recoveryThreshold)
  assert.equal(calls.updateIncidents.length, 0)
  assert.equal(calls.createEvents.length, 0)
  assert.equal(incident.status, 'OPEN')
})

test('resolves an OPEN incident when the recovery streak reaches threshold', async () => {
  const incident = { id: 'active-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'OPEN' }
  const { processor, calls } = makeProcessor({
    activeIncident: incident,
    checkHistory: [previousCheck('prior-success', 'SUCCEEDED', '2025-12-31T23:59:59.000Z')],
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.deepEqual(calls.updateIncidents[0], {
    where: {
      monitorId,
      workspaceId: baseMonitor.workspaceId,
      status: { in: ['OPEN', 'ACKNOWLEDGED'] },
      id: 'active-incident',
    },
    data: { status: 'RESOLVED', resolvedAt: new Date('2026-01-01T00:00:00.025Z') },
  })
  assert.equal(incident.status, 'RESOLVED')
  assert.equal(calls.createEvents.length, 1)
  assert.deepEqual(calls.createEvents[0].data, {
    workspaceId: baseMonitor.workspaceId,
    incidentId: 'active-incident',
    type: 'RESOLVED',
    message: 'Monitor recovered after 2 consecutive successful checks.',
    metadata: {
      monitorId,
      recoveryCount: 2,
      recoveryThreshold: 2,
      latestCheckId: 'check-id',
    },
  })
  assert.ok(calls.transactionOps.indexOf('resolveIncident') > calls.transactionOps.indexOf('begin'))
  assert.ok(calls.transactionOps.indexOf('createEvent') > calls.transactionOps.indexOf('resolveIncident'))
  assert.ok(calls.transactionOps.indexOf('commit') > calls.transactionOps.indexOf('createEvent'))
})

test('a failed check between successes breaks the recovery streak', async () => {
  const incident = { id: 'active-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'OPEN' }
  const { processor, calls } = makeProcessor({
    activeIncident: incident,
    checkHistory: [
      previousCheck('prior-failure', 'TIMED_OUT', '2025-12-31T23:59:59.000Z'),
      previousCheck('older-success-1', 'SUCCEEDED', '2025-12-31T23:59:58.000Z'),
      previousCheck('older-success-2', 'SUCCEEDED', '2025-12-31T23:59:57.000Z'),
    ],
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.updateIncidents.length, 0)
  assert.equal(calls.createEvents.length, 0)
  assert.equal(incident.status, 'OPEN')
})

test('does nothing when a recovery streak reaches threshold but no active incident exists', async () => {
  const { processor, calls } = makeProcessor({
    checkHistory: [previousCheck('prior-success', 'SUCCEEDED', '2025-12-31T23:59:59.000Z')],
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.updateIncidents.length, 0)
  assert.equal(calls.createEvents.length, 0)
})

test('resolves ACKNOWLEDGED incidents and retains their historical events', async () => {
  const incident = { id: 'acknowledged-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'ACKNOWLEDGED' }
  const { processor, calls } = makeProcessor({
    activeIncident: incident,
    checkHistory: [previousCheck('prior-success', 'SUCCEEDED', '2025-12-31T23:59:59.000Z')],
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.updateIncidents.length, 1)
  assert.equal(calls.updateIncidents[0].where.status.in.includes('ACKNOWLEDGED'), true)
  assert.equal(incident.status, 'RESOLVED')
  assert.deepEqual(calls.createEvents.map(({ data }) => data.type), ['RESOLVED'])
})

test('repeated successful checks create exactly one RESOLVED event', async () => {
  const incident = { id: 'active-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'OPEN' }
  const { processor, calls } = makeProcessor({
    activeIncident: incident,
    checkHistory: [previousCheck('prior-success', 'SUCCEEDED', '2025-12-31T23:59:59.000Z')],
  })

  await processor({ id: 'success-tick-1', name: 'monitor.check', data: { monitorId } })
  await processor({ id: 'success-tick-2', name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.updateIncidents.length, 1)
  assert.equal(calls.createEvents.filter(({ data }) => data.type === 'RESOLVED').length, 1)
  assert.equal(incident.status, 'RESOLVED')
})

test('recovery transaction failures propagate and still release the monitor lock', async () => {
  const expected = new Error('incident update failed')
  const incident = { id: 'active-incident', monitorId, workspaceId: baseMonitor.workspaceId, status: 'OPEN' }
  const { processor, calls } = makeProcessor({
    activeIncident: incident,
    incidentUpdateError: expected,
    checkHistory: [previousCheck('prior-success', 'SUCCEEDED', '2025-12-31T23:59:59.000Z')],
  })

  await assert.rejects(processor({ name: 'monitor.check', data: { monitorId } }), (error) => error === expected)
  assert.equal(calls.createEvents.length, 0)
  assert.equal(calls.eval.length, 1)
})

test('a later failure streak can open a new incident after a previous one was resolved', async () => {
  const resolvedIncident = {
    id: 'resolved-incident',
    monitorId,
    workspaceId: baseMonitor.workspaceId,
    status: 'RESOLVED',
  }
  const { processor, calls } = makeProcessor({
    activeIncident: resolvedIncident,
    outcome: { status: 'FAILED', responseStatusCode: 503, failureCode: 'HTTP_NON_2XX' },
    checkHistory: [
      previousCheck('prior-failure-1', 'FAILED', '2025-12-31T23:59:59.000Z'),
      previousCheck('prior-failure-2', 'TIMED_OUT', '2025-12-31T23:59:58.000Z'),
    ],
  })

  await processor({ name: 'monitor.check', data: { monitorId } })
  assert.equal(calls.createIncidents.length, 1)
  assert.equal(calls.createEvents[0].data.type, 'OPENED')
  assert.equal(resolvedIncident.status, 'RESOLVED')
})
