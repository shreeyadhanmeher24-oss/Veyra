export function toMonitorRow(monitor) {
  const target = new URL(monitor.targetUrl)
  const lifecycleStatus = monitor.status === 'ACTIVE' ? 'active' : monitor.status === 'PAUSED' ? 'paused' : 'unknown'
  const latestCheck = monitor.latestCheck ?? null
  const latestCheckStatus = latestCheck?.status ?? null
  const checkStatusLabel = {
    SUCCEEDED: 'Succeeded',
    FAILED: 'Failed',
    TIMED_OUT: 'Timed out',
  }[latestCheckStatus] ?? (latestCheckStatus ? 'Unknown' : 'Not checked')
  const checkedAt = latestCheck?.checkedAt ?? null
  const checkedDate = checkedAt ? new Date(checkedAt) : null
  const checked = checkedDate && Number.isFinite(checkedDate.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(checkedDate)
    : 'Not checked'

  return {
    id: monitor.id,
    workspaceId: monitor.workspaceId,
    name: monitor.name,
    status: lifecycleStatus,
    statusLabel: lifecycleStatus === 'active' ? 'Active' : lifecycleStatus === 'paused' ? 'Paused' : 'Unknown',
    method: 'GET',
    host: target.host,
    path: target.pathname || '/',
    displayUrl: `${target.origin}${target.pathname || '/'}`,
    latestCheckStatus,
    checkStatusLabel,
    checkBadgeStatus: latestCheckStatus === 'SUCCEEDED' ? 'operational' : latestCheckStatus === 'FAILED' || latestCheckStatus === 'TIMED_OUT' ? 'critical' : 'neutral',
    checkedAt,
    completedAt: latestCheck?.completedAt ?? null,
    responseStatusCode: latestCheck?.responseStatusCode ?? null,
    failureCode: latestCheck?.failureCode ?? null,
    latency: latestCheck?.latencyMs ?? null,
    checked,
  }
}

export function formatMonitorApiError(error, fallback) {
  if (error?.status === 400 && Array.isArray(error.details)) {
    const validationMessages = error.details
      .map((issue) => [issue?.path, issue?.message].filter((part) => typeof part === 'string' && part.length > 0).join(': '))
      .filter(Boolean)
    if (validationMessages.length > 0) return validationMessages.join(' ').slice(0, 400)
  }
  if (error?.status && error.status < 500 && typeof error.message === 'string' && error.message.length > 0) {
    return error.message.slice(0, 400)
  }
  return fallback
}
