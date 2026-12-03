import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fetchMonitorHistory, fetchWorkspaceAnalytics, formatAnalyticsError, formatDuration, formatLatency, formatUptime, toHistoryRow } from '../src/components/app/analyticsData.js'

test('analytics requests use selected workspace, date range and existing API routes', async () => {
  const calls = []
  const request = async (path) => { calls.push(path); return path.startsWith('analytics?') ? { analytics: { range: '7d' } } : { history: { checks: [] } } }
  assert.deepEqual(await fetchWorkspaceAnalytics('workspace-1', '7d', request), { range: '7d' })
  assert.deepEqual(await fetchMonitorHistory({ monitorId: 'monitor/1', workspaceId: 'workspace-1', range: '30d', limit: 10, offset: 20 }, request), { checks: [] })
  assert.equal(calls[0], 'analytics?workspaceId=workspace-1&range=7d')
  assert.equal(calls[1], 'monitors/monitor%2F1/checks?workspaceId=workspace-1&range=30d&limit=10&offset=20')
})

test('analytics display formatters preserve unavailable values and format measured durations', () => {
  assert.equal(formatUptime(null), '—')
  assert.equal(formatUptime(99.5), '99.50%')
  assert.equal(formatLatency(null), '—')
  assert.equal(formatLatency(12.6), '13 ms')
  assert.equal(formatDuration(null), '—')
  assert.equal(formatDuration(3_600_000), '1h')
})

test('history mapping retains actual status, measurements and failure code only', () => {
  assert.deepEqual(toHistoryRow({ id: 'check-1', status: 'TIMED_OUT', checkedAt: '2026-01-01T00:00:00Z', latencyMs: 10_000, responseStatusCode: null, failureCode: 'REQUEST_TIMEOUT', hidden: 'private' }), {
    id: 'check-1', status: 'TIMED_OUT', statusLabel: 'Timed out', checkedAt: '2026-01-01T00:00:00Z', latencyMs: 10_000, responseStatusCode: null, failureCode: 'REQUEST_TIMEOUT',
  })
  assert.equal(formatAnalyticsError({ status: 401 }, 'Fallback'), 'Your session has expired. Sign in again to view workspace analytics.')
  assert.equal(formatAnalyticsError({ status: 500, message: 'database secret' }, 'Fallback'), 'Fallback')
})
