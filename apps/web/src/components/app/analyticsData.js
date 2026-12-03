export const ANALYTICS_RANGES = Object.freeze([
  { value: '24h', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
])

export async function fetchWorkspaceAnalytics(workspaceId, range, request) {
  const query = new URLSearchParams({ workspaceId, range })
  const response = await request(`analytics?${query.toString()}`)
  return response?.analytics ?? null
}

export async function fetchMonitorHistory({ monitorId, workspaceId, range, limit = 20, offset = 0 }, request) {
  const query = new URLSearchParams({ workspaceId, range, limit: String(limit), offset: String(offset) })
  const response = await request(`monitors/${encodeURIComponent(monitorId)}/checks?${query.toString()}`)
  return response?.history ?? null
}

export function formatAnalyticsError(error, fallback) {
  if (error?.status === 401) return 'Your session has expired. Sign in again to view workspace analytics.'
  if (error?.status && error.status < 500 && typeof error.message === 'string') return error.message.slice(0, 300)
  return fallback
}

export function formatUptime(value) {
  return value == null || !Number.isFinite(Number(value)) ? '—' : `${Number(value).toFixed(2)}%`
}

export function formatLatency(value) {
  return value == null || !Number.isFinite(Number(value)) ? '—' : `${Math.round(Number(value))} ms`
}

export function formatDuration(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  const totalMinutes = Math.max(0, Math.round(Number(value) / 60_000))
  if (totalMinutes < 1) return '<1 min'
  const days = Math.floor(totalMinutes / 1_440)
  const hours = Math.floor((totalMinutes % 1_440) / 60)
  const minutes = totalMinutes % 60
  return [days && `${days}d`, hours && `${hours}h`, (!days && minutes) && `${minutes}m`].filter(Boolean).join(' ')
}

export function toHistoryRow(check) {
  const statusLabels = { SUCCEEDED: 'Succeeded', FAILED: 'Failed', TIMED_OUT: 'Timed out' }
  return {
    id: check.id,
    status: check.status,
    statusLabel: statusLabels[check.status] ?? 'Unknown',
    checkedAt: check.checkedAt,
    responseStatusCode: check.responseStatusCode ?? null,
    latencyMs: check.latencyMs ?? null,
    failureCode: check.failureCode ?? null,
  }
}
