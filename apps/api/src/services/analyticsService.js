import { ApiError } from '../utils/ApiError.js'

export const ANALYTICS_RANGE_MS = Object.freeze({ '24h': 24 * 60 * 60 * 1_000, '7d': 7 * 24 * 60 * 60 * 1_000, '30d': 30 * 24 * 60 * 60 * 1_000 })
const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']
const INCIDENT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED']

function workspaceNotFound() {
  return new ApiError(404, 'WORKSPACE_NOT_FOUND', 'Workspace was not found.')
}

async function requireWorkspaceMembership(prisma, userId, workspaceId) {
  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { id: true },
  })
  if (!membership) throw workspaceNotFound()
}

export function calculateMonitorUptime({ succeeded, totalChecks }) {
  if (!totalChecks) return null
  return Number(((succeeded / totalChecks) * 100).toFixed(2))
}

function expectedCheckCount(monitor, start, end) {
  if (monitor.status !== 'ACTIVE' || !Number.isFinite(monitor.checkIntervalSeconds) || monitor.checkIntervalSeconds < 1) return 0
  const monitorCreatedAt = new Date(monitor.createdAt).getTime()
  const monitorStart = Math.max(start.getTime(), monitorCreatedAt)
  return Number.isFinite(monitorStart) ? Math.max(0, Math.floor((end.getTime() - monitorStart) / (monitor.checkIntervalSeconds * 1_000))) : 0
}

function trendFor(values) {
  if (values.length < 2) return { direction: 'INSUFFICIENT_DATA', changePercent: null }
  const first = values[0]
  const last = values.at(-1)
  if (first <= 0) return { direction: last > first ? 'DEGRADING' : 'INSUFFICIENT_DATA', changePercent: null }
  const changePercent = Number((((last - first) / first) * 100).toFixed(1))
  return { direction: changePercent >= 20 ? 'DEGRADING' : changePercent <= -20 ? 'IMPROVING' : 'STEADY', changePercent }
}

function number(value) { return Number(value ?? 0) }

export function buildWorkspaceAnalytics({ workspaceId, range, start, end, monitors, checkRows, incidentRows }) {
  const monitorStats = new Map(monitors.map((monitor) => [monitor.id, {
    ...monitor,
    totalChecks: 0,
    succeededChecks: 0,
    failedChecks: 0,
    timedOutChecks: 0,
    latencySum: 0,
    latencyCount: 0,
    minimumLatencyMs: null,
    maximumLatencyMs: null,
    bucketLatency: new Map(),
  }]))
  const checkBuckets = new Map()

  for (const row of checkRows) {
    const count = number(row.checkCount)
    const stats = monitorStats.get(row.monitorId)
    if (!stats) continue
    stats.totalChecks += count
    if (row.status === 'SUCCEEDED') stats.succeededChecks += count
    else if (row.status === 'FAILED') stats.failedChecks += count
    else if (row.status === 'TIMED_OUT') stats.timedOutChecks += count
    stats.latencySum += number(row.latencySum)
    stats.latencyCount += number(row.latencyCount)
    if (row.minimumLatencyMs != null) stats.minimumLatencyMs = stats.minimumLatencyMs == null ? number(row.minimumLatencyMs) : Math.min(stats.minimumLatencyMs, number(row.minimumLatencyMs))
    if (row.maximumLatencyMs != null) stats.maximumLatencyMs = stats.maximumLatencyMs == null ? number(row.maximumLatencyMs) : Math.max(stats.maximumLatencyMs, number(row.maximumLatencyMs))

    const bucketKey = new Date(row.bucket).toISOString()
    const bucket = checkBuckets.get(bucketKey) ?? { bucket: bucketKey, checks: 0, succeeded: 0, failed: 0, timedOut: 0, latencySum: 0, latencyCount: 0 }
    bucket.checks += count
    if (row.status === 'SUCCEEDED') bucket.succeeded += count
    else if (row.status === 'FAILED') bucket.failed += count
    else if (row.status === 'TIMED_OUT') bucket.timedOut += count
    bucket.latencySum += number(row.latencySum)
    bucket.latencyCount += number(row.latencyCount)
    checkBuckets.set(bucketKey, bucket)

    const monitorBucket = stats.bucketLatency.get(bucketKey) ?? { latencySum: 0, latencyCount: 0 }
    monitorBucket.latencySum += number(row.latencySum)
    monitorBucket.latencyCount += number(row.latencyCount)
    stats.bucketLatency.set(bucketKey, monitorBucket)
  }

  let totalChecks = 0
  let succeededChecks = 0
  let failedChecks = 0
  let timedOutChecks = 0
  let latencySum = 0
  let latencyCount = 0
  let minimumLatencyMs = null
  let maximumLatencyMs = null
  let missingChecks = 0
  const monitorSummaries = [...monitorStats.values()].map((stats) => {
    totalChecks += stats.totalChecks
    succeededChecks += stats.succeededChecks
    failedChecks += stats.failedChecks
    timedOutChecks += stats.timedOutChecks
    latencySum += stats.latencySum
    latencyCount += stats.latencyCount
    if (stats.minimumLatencyMs != null) minimumLatencyMs = minimumLatencyMs == null ? stats.minimumLatencyMs : Math.min(minimumLatencyMs, stats.minimumLatencyMs)
    if (stats.maximumLatencyMs != null) maximumLatencyMs = maximumLatencyMs == null ? stats.maximumLatencyMs : Math.max(maximumLatencyMs, stats.maximumLatencyMs)
    const missing = Math.max(0, expectedCheckCount(stats, start, end) - stats.totalChecks)
    missingChecks += missing
    const values = [...stats.bucketLatency].sort(([a], [b]) => a.localeCompare(b))
      .filter(([, bucket]) => bucket.latencyCount > 0)
      .map(([, bucket]) => bucket.latencySum / bucket.latencyCount)
    return {
      id: stats.id,
      name: stats.name,
      status: stats.status,
      totalChecks: stats.totalChecks,
      succeededChecks: stats.succeededChecks,
      failedChecks: stats.failedChecks,
      timedOutChecks: stats.timedOutChecks,
      missingChecks: missing,
      uptimePercent: calculateMonitorUptime({ succeeded: stats.succeededChecks, totalChecks: stats.totalChecks }),
      averageLatencyMs: stats.latencyCount ? Number((stats.latencySum / stats.latencyCount).toFixed(2)) : null,
      minimumLatencyMs: stats.minimumLatencyMs,
      maximumLatencyMs: stats.maximumLatencyMs,
      latencyTrend: trendFor(values),
    }
  }).sort((a, b) => (b.averageLatencyMs ?? -1) - (a.averageLatencyMs ?? -1))

  const incidents = {
    total: 0,
    byStatus: Object.fromEntries(INCIDENT_STATUSES.map((status) => [status, 0])),
    bySeverity: Object.fromEntries(SEVERITIES.map((severity) => [severity, 0])),
    averageResolutionTimeMs: null,
    frequency: [],
  }
  const incidentBuckets = new Map()
  let resolvedDurationSum = 0
  let resolvedDurationCount = 0
  for (const row of incidentRows) {
    const count = number(row.incidentCount)
    incidents.total += count
    incidents.byStatus[row.status] = (incidents.byStatus[row.status] ?? 0) + count
    incidents.bySeverity[row.severity] = (incidents.bySeverity[row.severity] ?? 0) + count
    resolvedDurationSum += number(row.resolutionDurationSumMs)
    resolvedDurationCount += number(row.resolvedCount)
    const key = new Date(row.bucket).toISOString()
    const bucket = incidentBuckets.get(key) ?? { bucket: key, count: 0 }
    bucket.count += count
    incidentBuckets.set(key, bucket)
  }
  if (resolvedDurationCount) incidents.averageResolutionTimeMs = Number((resolvedDurationSum / resolvedDurationCount).toFixed(2))
  incidents.frequency = [...incidentBuckets.values()].sort((a, b) => a.bucket.localeCompare(b.bucket))

  const checkTrend = [...checkBuckets.values()].sort((a, b) => a.bucket.localeCompare(b.bucket)).map((bucket) => ({
    bucket: bucket.bucket,
    totalChecks: bucket.checks,
    succeededChecks: bucket.succeeded,
    failedChecks: bucket.failed,
    timedOutChecks: bucket.timedOut,
    averageLatencyMs: bucket.latencyCount ? Number((bucket.latencySum / bucket.latencyCount).toFixed(2)) : null,
  }))

  return {
    workspaceId,
    range,
    period: { from: start.toISOString(), to: end.toISOString() },
    uptime: {
      percentage: calculateMonitorUptime({ succeeded: succeededChecks, totalChecks }),
      successfulChecks: succeededChecks,
      failedChecks,
      timedOutChecks,
      observedChecks: totalChecks,
      missingChecks,
      calculation: 'Successful persisted checks divided by all persisted checks. Estimated missing scheduled checks are excluded from the denominator and are never counted as successful.',
    },
    latency: {
      averageMs: latencyCount ? Number((latencySum / latencyCount).toFixed(2)) : null,
      minimumMs: minimumLatencyMs,
      maximumMs: maximumLatencyMs,
      sampleCount: latencyCount,
      trend: checkTrend,
    },
    monitors: monitorSummaries,
    slowestMonitors: monitorSummaries.filter(({ averageLatencyMs }) => averageLatencyMs != null).slice(0, 5),
    incidents,
  }
}

export async function getMonitorHistory(prisma, userId, { workspaceId, monitorId, range, limit, offset }, now = new Date()) {
  const monitor = await prisma.monitor.findFirst({
    where: { id: monitorId, workspaceId, workspace: { members: { some: { userId } } } },
    select: { id: true, workspaceId: true, name: true, status: true, checkIntervalSeconds: true, createdAt: true },
  })
  if (!monitor) throw new ApiError(404, 'MONITOR_NOT_FOUND', 'Monitor was not found.')
  const end = now
  const start = new Date(end.getTime() - ANALYTICS_RANGE_MS[range])
  const where = {
    workspaceId,
    monitorId,
    checkedAt: { gte: start, lt: end },
    workspace: { members: { some: { userId } } },
  }
  const [checks, total, groups] = await Promise.all([
    prisma.monitorCheck.findMany({
      where,
      select: { id: true, status: true, checkedAt: true, completedAt: true, latencyMs: true, responseStatusCode: true, failureCode: true },
      orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }], take: limit, skip: offset,
    }),
    prisma.monitorCheck.count({ where }),
    prisma.monitorCheck.groupBy({
      by: ['status'], where,
      _count: { _all: true, latencyMs: true }, _sum: { latencyMs: true }, _min: { latencyMs: true }, _max: { latencyMs: true },
    }),
  ])
  const summary = { totalChecks: 0, succeededChecks: 0, failedChecks: 0, timedOutChecks: 0, latencySum: 0, latencyCount: 0, minimumLatencyMs: null, maximumLatencyMs: null }
  for (const group of groups) {
    const count = number(group._count._all)
    summary.totalChecks += count
    if (group.status === 'SUCCEEDED') summary.succeededChecks += count
    else if (group.status === 'FAILED') summary.failedChecks += count
    else if (group.status === 'TIMED_OUT') summary.timedOutChecks += count
    summary.latencySum += number(group._sum.latencyMs)
    summary.latencyCount += number(group._count.latencyMs)
    if (group._min.latencyMs != null) summary.minimumLatencyMs = summary.minimumLatencyMs == null ? group._min.latencyMs : Math.min(summary.minimumLatencyMs, group._min.latencyMs)
    if (group._max.latencyMs != null) summary.maximumLatencyMs = summary.maximumLatencyMs == null ? group._max.latencyMs : Math.max(summary.maximumLatencyMs, group._max.latencyMs)
  }
  return {
    monitor: { id: monitor.id, workspaceId: monitor.workspaceId, name: monitor.name, status: monitor.status },
    range,
    period: { from: start, to: end },
    checks,
    pagination: { limit, offset, total, hasMore: offset + checks.length < total },
    summary: {
      totalChecks: summary.totalChecks,
      succeededChecks: summary.succeededChecks,
      failedChecks: summary.failedChecks,
      timedOutChecks: summary.timedOutChecks,
      minimumLatencyMs: summary.minimumLatencyMs,
      maximumLatencyMs: summary.maximumLatencyMs,
      uptimePercent: calculateMonitorUptime({ succeeded: summary.succeededChecks, totalChecks: summary.totalChecks }),
      averageLatencyMs: summary.latencyCount ? Number((summary.latencySum / summary.latencyCount).toFixed(2)) : null,
      missingChecks: Math.max(0, expectedCheckCount(monitor, start, end) - summary.totalChecks),
    },
  }
}

export async function getWorkspaceAnalytics(prisma, userId, { workspaceId, range }, now = new Date()) {
  await requireWorkspaceMembership(prisma, userId, workspaceId)
  const end = now
  const start = new Date(end.getTime() - ANALYTICS_RANGE_MS[range])
  const monitors = await prisma.monitor.findMany({
    where: { workspaceId, workspace: { members: { some: { userId } } } },
    select: { id: true, name: true, status: true, createdAt: true, checkIntervalSeconds: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  const unit = range === '24h' ? 'hour' : 'day'
  const [checkRows, incidentRows] = await Promise.all([
    prisma.$queryRaw`
      SELECT mc.monitor_id::text AS "monitorId", date_trunc(${unit}, mc.checked_at, 'UTC') AS bucket, mc.status::text AS status,
        COUNT(*)::int AS "checkCount", SUM(mc.latency_ms)::float8 AS "latencySum", COUNT(mc.latency_ms)::int AS "latencyCount",
        MIN(mc.latency_ms)::int AS "minimumLatencyMs", MAX(mc.latency_ms)::int AS "maximumLatencyMs"
      FROM monitor_checks mc
      WHERE mc.workspace_id = ${workspaceId}::uuid AND mc.checked_at >= ${start}::timestamptz AND mc.checked_at < ${end}::timestamptz
        AND EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = mc.workspace_id AND wm.user_id = ${userId}::uuid)
      GROUP BY mc.monitor_id, bucket, mc.status
      ORDER BY bucket ASC, mc.monitor_id ASC, mc.status ASC
    `,
    prisma.$queryRaw`
      SELECT date_trunc(${unit}, i.opened_at, 'UTC') AS bucket, i.status::text AS status, i.severity::text AS severity,
        COUNT(*)::int AS "incidentCount",
        COUNT(*) FILTER (WHERE i.status = 'RESOLVED' AND i.resolved_at IS NOT NULL)::int AS "resolvedCount",
        COALESCE(SUM(EXTRACT(EPOCH FROM (i.resolved_at - i.opened_at)) * 1000)
          FILTER (WHERE i.status = 'RESOLVED' AND i.resolved_at IS NOT NULL), 0)::float8 AS "resolutionDurationSumMs"
      FROM incidents i
      WHERE i.workspace_id = ${workspaceId}::uuid AND i.opened_at >= ${start}::timestamptz AND i.opened_at < ${end}::timestamptz
        AND EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = i.workspace_id AND wm.user_id = ${userId}::uuid)
      GROUP BY bucket, i.status, i.severity
      ORDER BY bucket ASC, i.status ASC, i.severity ASC
    `,
  ])
  return buildWorkspaceAnalytics({ workspaceId, range, start, end, monitors, checkRows, incidentRows })
}
