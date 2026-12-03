import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildWorkspaceAnalytics, calculateMonitorUptime, getMonitorHistory, getWorkspaceAnalytics } from '../src/services/analyticsService.js'

const workspaceId = '11111111-1111-4111-8111-111111111111'
const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const start = new Date('2026-01-01T00:00:00.000Z')
const end = new Date('2026-01-01T04:00:00.000Z')
const monitor = { id: 'monitor-1', name: 'API', status: 'ACTIVE', checkIntervalSeconds: 3600, createdAt: start }

test('uptime uses persisted successes over persisted checks and has no value without observations', () => {
  assert.equal(calculateMonitorUptime({ succeeded: 3, totalChecks: 4 }), 75)
  assert.equal(calculateMonitorUptime({ succeeded: 0, totalChecks: 0 }), null)
})

test('builds accurate check, missing-slot, latency trend and incident analytics from known rows', () => {
  const analytics = buildWorkspaceAnalytics({
    workspaceId, range: '24h', start, end, monitors: [monitor],
    checkRows: [
      { monitorId: monitor.id, bucket: start, status: 'SUCCEEDED', checkCount: 2, latencySum: 200, latencyCount: 2, minimumLatencyMs: 80, maximumLatencyMs: 120 },
      { monitorId: monitor.id, bucket: end, status: 'FAILED', checkCount: 1, latencySum: 600, latencyCount: 1, minimumLatencyMs: 600, maximumLatencyMs: 600 },
      { monitorId: monitor.id, bucket: end, status: 'TIMED_OUT', checkCount: 1, latencySum: 1_000, latencyCount: 1, minimumLatencyMs: 1_000, maximumLatencyMs: 1_000 },
    ],
    incidentRows: [
      { bucket: start, status: 'OPEN', severity: 'HIGH', incidentCount: 1, resolvedCount: 0, resolutionDurationSumMs: 0 },
      { bucket: end, status: 'RESOLVED', severity: 'MEDIUM', incidentCount: 1, resolvedCount: 1, resolutionDurationSumMs: 3_600_000 },
    ],
  })
  assert.deepEqual(analytics.uptime, {
    percentage: 50, successfulChecks: 2, failedChecks: 1, timedOutChecks: 1,
    observedChecks: 4, missingChecks: 0,
    calculation: 'Successful persisted checks divided by all persisted checks. Estimated missing scheduled checks are excluded from the denominator and are never counted as successful.',
  })
  assert.deepEqual(analytics.latency, {
    averageMs: 450, minimumMs: 80, maximumMs: 1_000, sampleCount: 4,
    trend: [
      { bucket: start.toISOString(), totalChecks: 2, succeededChecks: 2, failedChecks: 0, timedOutChecks: 0, averageLatencyMs: 100 },
      { bucket: end.toISOString(), totalChecks: 2, succeededChecks: 0, failedChecks: 1, timedOutChecks: 1, averageLatencyMs: 800 },
    ],
  })
  assert.equal(analytics.monitors[0].latencyTrend.direction, 'DEGRADING')
  assert.equal(analytics.incidents.total, 2)
  assert.deepEqual(analytics.incidents.byStatus, { OPEN: 1, ACKNOWLEDGED: 0, RESOLVED: 1 })
  assert.deepEqual(analytics.incidents.bySeverity, { LOW: 0, MEDIUM: 1, HIGH: 1, CRITICAL: 0 })
  assert.equal(analytics.incidents.averageResolutionTimeMs, 3_600_000)
  assert.deepEqual(analytics.incidents.frequency, [{ bucket: start.toISOString(), count: 1 }, { bucket: end.toISOString(), count: 1 }])
})

test('empty period reports null uptime and latency instead of fabricating successful checks', () => {
  const empty = buildWorkspaceAnalytics({ workspaceId, range: '7d', start, end, monitors: [monitor], checkRows: [], incidentRows: [] })
  assert.equal(empty.uptime.percentage, null)
  assert.equal(empty.uptime.observedChecks, 0)
  assert.equal(empty.uptime.successfulChecks, 0)
  assert.equal(empty.uptime.missingChecks, 4)
  assert.equal(empty.latency.averageMs, null)
  assert.equal(empty.latency.minimumMs, null)
  assert.equal(empty.incidents.averageResolutionTimeMs, null)
})

test('monitor history scopes each query to monitor, workspace and date range and paginates', async () => {
  const calls = {}
  const check = { id: 'check-1', status: 'SUCCEEDED', checkedAt: end, completedAt: end, latencyMs: 10, responseStatusCode: 200, failureCode: null }
  const prisma = {
    monitor: { async findFirst(args) { calls.monitor = args; return { ...monitor, workspaceId } } },
    monitorCheck: {
      async findMany(args) { calls.page = args; return [check] },
      async count(args) { calls.count = args; return 26 },
      async groupBy(args) { calls.groups = args; return [{ status: 'SUCCEEDED', _count: { _all: 26, latencyMs: 26 }, _sum: { latencyMs: 260 }, _min: { latencyMs: 10 }, _max: { latencyMs: 10 } }] },
    },
  }
  const result = await getMonitorHistory(prisma, userId, { workspaceId, monitorId: monitor.id, range: '24h', limit: 20, offset: 20 }, end)
  assert.equal(calls.monitor.where.workspace.members.some.userId, userId)
  assert.deepEqual(calls.page.where, { workspaceId, monitorId: monitor.id, checkedAt: { gte: new Date(end.getTime() - 86_400_000), lt: end }, workspace: { members: { some: { userId } } } })
  assert.equal(calls.page.take, 20)
  assert.equal(calls.page.skip, 20)
  assert.deepEqual(calls.page.orderBy, [{ checkedAt: 'desc' }, { id: 'desc' }])
  assert.deepEqual(result.pagination, { limit: 20, offset: 20, total: 26, hasMore: true })
  assert.equal(result.summary.uptimePercent, 100)
})

test('workspace analytics rejects non-members before loading any analytics data', async () => {
  let queried = false
  const prisma = {
    workspaceMember: { async findUnique() { return null } },
    monitor: { async findMany() { queried = true; return [] } },
    async $queryRaw() { queried = true; return [] },
  }
  await assert.rejects(getWorkspaceAnalytics(prisma, userId, { workspaceId, range: '24h' }, end), (error) => error.statusCode === 404)
  assert.equal(queried, false)
})
