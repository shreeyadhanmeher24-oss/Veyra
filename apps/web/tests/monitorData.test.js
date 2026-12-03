import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatMonitorApiError, toMonitorRow } from '../src/components/app/monitorData.js'

const record = {
  id: 'monitor-1',
  workspaceId: 'workspace-1',
  name: 'Production API',
  targetUrl: 'https://api.example.com:8443/health?token=private#fragment',
  status: 'ACTIVE',
}

test('maps API monitor fields to the table without fabricating health measurements', () => {
  assert.deepEqual(toMonitorRow(record), {
    id: 'monitor-1',
    workspaceId: 'workspace-1',
    name: 'Production API',
    status: 'active',
    statusLabel: 'Active',
    method: 'GET',
    host: 'api.example.com:8443',
    path: '/health',
    displayUrl: 'https://api.example.com:8443/health',
    latestCheckStatus: null,
    checkStatusLabel: 'Not checked',
    checkBadgeStatus: 'neutral',
    checkedAt: null,
    completedAt: null,
    responseStatusCode: null,
    failureCode: null,
    latency: null,
    checked: 'Not checked',
  })
})

test('maps actual latest check status, response code, latency, and timestamps', () => {
  const checkedAt = '2026-11-20T10:00:00.000Z'
  const completedAt = '2026-11-20T10:00:00.142Z'
  const row = toMonitorRow({ ...record, latestCheck: {
    status: 'SUCCEEDED', checkedAt, completedAt, latencyMs: 142, responseStatusCode: 200, failureCode: null,
  } })

  assert.equal(row.latestCheckStatus, 'SUCCEEDED')
  assert.equal(row.checkStatusLabel, 'Succeeded')
  assert.equal(row.checkBadgeStatus, 'operational')
  assert.equal(row.responseStatusCode, 200)
  assert.equal(row.latency, 142)
  assert.equal(row.checkedAt, checkedAt)
  assert.equal(row.completedAt, completedAt)
  assert.notEqual(row.checked, 'Not checked')
})

test('maps paused monitors as lifecycle state rather than health', () => {
  const row = toMonitorRow({ ...record, status: 'PAUSED' })
  assert.equal(row.status, 'paused')
  assert.equal(row.statusLabel, 'Paused')
  assert.equal(row.latency, null)
  assert.equal(row.checked, 'Not checked')
})

test('maps failures and timeouts as latest check status with actual returned measurements', () => {
  const failed = toMonitorRow({ ...record, latestCheck: { status: 'FAILED', checkedAt: '2026-11-20T10:00:00Z', latencyMs: 20, responseStatusCode: 503, failureCode: 'HTTP_NON_2XX' } })
  const timedOut = toMonitorRow({ ...record, latestCheck: { status: 'TIMED_OUT', checkedAt: '2026-11-20T10:00:00Z', latencyMs: 10_000, responseStatusCode: null, failureCode: 'REQUEST_TIMEOUT' } })
  assert.equal(failed.checkStatusLabel, 'Failed')
  assert.equal(failed.checkBadgeStatus, 'critical')
  assert.equal(failed.responseStatusCode, 503)
  assert.equal(failed.latency, 20)
  assert.equal(timedOut.checkStatusLabel, 'Timed out')
  assert.equal(timedOut.responseStatusCode, null)
  assert.equal(timedOut.latency, 10_000)
})

test('does not render unsupported lifecycle values as active', () => {
  const row = toMonitorRow({ ...record, status: 'UNKNOWN_FROM_API' })
  assert.equal(row.status, 'unknown')
  assert.equal(row.statusLabel, 'Unknown')
})

test('shows safe field-level API validation errors and generic server failures', () => {
  assert.equal(formatMonitorApiError({
    status: 400,
    message: 'Request validation failed',
    details: [{ path: 'targetUrl', message: 'Target URL must use HTTP or HTTPS.' }],
  }, 'Fallback'), 'targetUrl: Target URL must use HTTP or HTTPS.')
  assert.equal(formatMonitorApiError({ status: 500, message: 'private database detail' }, 'Try again'), 'Try again')
})
