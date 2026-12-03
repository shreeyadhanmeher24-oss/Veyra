import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createNotificationDeliveryProcessor } from '../src/notifications/notificationDeliveryProcessor.js'
import { EmailDeliveryError } from '../src/notifications/resendEmailProvider.js'

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const workspaceId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const now = new Date('2026-01-01T00:00:00Z')
function row(overrides = {}) {
  return {
    id, workspaceId, status: 'QUEUED', eventType: 'INCIDENT_OPENED', idempotencyKey: 'stable-outbox-key', attemptCount: 0,
    incident: { id: 'incident-id', workspaceId, title: 'API unavailable', severity: 'HIGH', status: 'OPEN', monitor: { workspaceId, name: 'API' } },
    alertChannel: { workspaceId, type: 'EMAIL', enabled: true, configuration: { recipients: ['ops@example.test'] } },
    ...overrides,
  }
}

function harness({ record = row(), eventType = 'OPENED', providerSend, lock = 'OK', sentUpdateError } = {}) {
  const calls = { updates: [], sends: [], logs: [], release: 0 }
  const prisma = {
    notification: {
      async findUnique() { return record },
      async updateMany(args) {
        calls.updates.push(args)
        if (args.data.status === 'SENT' && sentUpdateError) throw sentUpdateError
        if (args.data.attemptCount) record.attemptCount += args.data.attemptCount.increment
        if (args.data.status) record.status = args.data.status
        if (args.data.failureCode !== undefined) record.failureCode = args.data.failureCode
        return { count: 1 }
      },
    },
    incidentEvent: { async findFirst() { return { id: 'event', type: eventType, message: 'The target failed.', metadata: { failureCount: 3 }, createdAt: now } } },
  }
  const redis = { async set() { return lock }, async eval() { calls.release += 1; return 1 } }
  const provider = { async send(message, options) { calls.sends.push({ message, options }); if (providerSend) return providerSend() } }
  const logger = { info: (...args) => calls.logs.push(['info', ...args]), warn: (...args) => calls.logs.push(['warn', ...args]), error: (...args) => calls.logs.push(['error', ...args]) }
  const process = createNotificationDeliveryProcessor({ prisma, redis, provider, emailFrom: 'alerts@example.test', appBaseUrl: 'https://app.example.test', logger })
  return { process, record, calls }
}

const job = (attemptsMade = 0) => ({ id, name: 'notification.deliver', data: { notificationId: id }, attemptsMade })

test('sends email for each supported incident event and marks SENT only after provider acceptance', async () => {
  for (const [notificationType, eventType] of [['INCIDENT_OPENED', 'OPENED'], ['INCIDENT_ACKNOWLEDGED', 'ACKNOWLEDGED'], ['INCIDENT_RESOLVED', 'RESOLVED']]) {
    const h = harness({ record: row({ eventType: notificationType }), eventType })
    assert.deepEqual(await h.process(job()), { sent: true })
    assert.equal(h.record.status, 'SENT')
    assert.equal(h.record.attemptCount, 1)
    assert.equal(h.calls.sends[0].options.idempotencyKey, 'stable-outbox-key')
    assert.equal(h.calls.release, 1)
  }
})

test('missing and already completed notifications are skipped without sending', async () => {
  const missing = harness({ record: null })
  assert.equal((await missing.process(job())).reason, 'missing_notification')
  for (const status of ['SENT', 'FAILED']) {
    const h = harness({ record: row({ status }) })
    assert.equal((await h.process(job())).reason, 'notification_not_queued')
    assert.equal(h.calls.sends.length, 0)
  }
})

test('disabled, wrong-type, cross-workspace and invalid-recipient channels fail closed', async () => {
  for (const alertChannel of [
    { ...row().alertChannel, enabled: false },
    { ...row().alertChannel, type: 'WEBHOOK' },
    { ...row().alertChannel, workspaceId: 'foreign' },
    { ...row().alertChannel, configuration: { recipients: ['not-email'] } },
  ]) {
    const h = harness({ record: row({ alertChannel }) })
    const result = await h.process(job())
    assert.equal(result.failed, true)
    assert.equal(h.record.status, 'FAILED')
    assert.equal(h.calls.sends.length, 0)
  }
  const mismatch = harness({ record: row({ incident: { ...row().incident, workspaceId: 'foreign' } }) })
  assert.equal((await mismatch.process(job())).reason, 'WORKSPACE_MISMATCH')
})

test('permanent failures become FAILED; transient failures retry and exhaust finitely', async () => {
  const permanent = harness({ providerSend: async () => { throw new EmailDeliveryError('private provider body', { failureCode: 'EMAIL_PROVIDER_HTTP_400' }) } })
  await permanent.process(job())
  assert.equal(permanent.record.status, 'FAILED')
  assert.equal(permanent.record.failureCode, 'EMAIL_PROVIDER_HTTP_400')

  const transient = harness({ providerSend: async () => { throw new EmailDeliveryError('private provider body', { retryable: true, failureCode: 'EMAIL_PROVIDER_HTTP_503' }) } })
  await assert.rejects(transient.process(job(0)), (error) => error.retryable)
  assert.equal(transient.record.status, 'QUEUED')
  const exhausted = harness({ providerSend: async () => { throw new EmailDeliveryError('private provider body', { retryable: true, failureCode: 'EMAIL_PROVIDER_HTTP_503' }) } })
  const result = await exhausted.process(job(4))
  assert.equal(result.failureCode, 'DELIVERY_RETRIES_EXHAUSTED')
  assert.equal(exhausted.record.status, 'FAILED')
})

test('duplicate lock delivery does not send and releases are attempted after database failures', async () => {
  const locked = harness({ lock: null })
  assert.equal((await locked.process(job())).reason, 'already_in_progress')
  assert.equal(locked.calls.sends.length, 0)
  const acceptedButNotPersisted = harness({ sentUpdateError: new Error('database unavailable') })
  await assert.rejects(acceptedButNotPersisted.process(job()), /database unavailable/)
  assert.equal(acceptedButNotPersisted.calls.sends.length, 1)
  assert.equal(acceptedButNotPersisted.calls.sends[0].options.idempotencyKey, 'stable-outbox-key')
  assert.equal(acceptedButNotPersisted.calls.release, 1)
})
