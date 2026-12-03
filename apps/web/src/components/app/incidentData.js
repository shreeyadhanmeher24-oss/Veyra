const severityLabels = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', CRITICAL: 'Critical' }
const statusLabels = { OPEN: 'Open', ACKNOWLEDGED: 'Acknowledged', RESOLVED: 'Resolved' }
const severityClasses = { LOW: 'minor', MEDIUM: 'major', HIGH: 'major', CRITICAL: 'critical' }

export function formatIncidentDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata',
  }).format(date)
}

export function toIncidentView(record) {
  return {
    id: record.id,
    title: record.title,
    severity: record.severity,
    severityLabel: severityLabels[record.severity] ?? 'Unknown',
    severityClass: severityClasses[record.severity] ?? 'minor',
    status: record.status,
    statusLabel: statusLabels[record.status] ?? 'Unknown',
    monitor: record.monitor ?? null,
    createdAt: record.createdAt ?? null,
    createdLabel: formatIncidentDate(record.createdAt),
    acknowledgedAt: record.acknowledgedAt ?? null,
    resolvedAt: record.resolvedAt ?? null,
    events: Array.isArray(record.events) ? record.events.map((event) => ({
      ...event,
      createdLabel: formatIncidentDate(event.createdAt),
    })).sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt)
      || String(left.id).localeCompare(String(right.id))) : [],
  }
}

export function filterIncidents(records, status) {
  return status === 'ALL' ? records : records.filter((incident) => incident.status === status)
}

export function getIncidentListState({ workspaceId, loading, error, hasLoaded, records }) {
  if (!workspaceId) return 'no-workspace'
  if (loading) return 'loading'
  if (error && !hasLoaded) return 'error'
  if (records.length === 0) return 'empty'
  return 'ready'
}

export async function fetchIncidents(workspaceId, status, request) {
  const query = new URLSearchParams({ workspaceId })
  if (status && status !== 'ALL') query.set('status', status)
  const response = await request(`incidents?${query.toString()}`)
  return Array.isArray(response?.incidents) ? response.incidents.map(toIncidentView) : []
}

export async function fetchIncident(incidentId, request) {
  const response = await request(`incidents/${encodeURIComponent(incidentId)}`)
  return response?.incident ? toIncidentView(response.incident) : null
}

export function acknowledgeIncident(incidentId, request) {
  return request(`incidents/${encodeURIComponent(incidentId)}/acknowledge`, { method: 'POST' })
}

export function resolveIncident(incidentId, request) {
  return request(`incidents/${encodeURIComponent(incidentId)}/resolve`, { method: 'POST' })
}

export function formatIncidentApiError(error, fallback) {
  if (error?.status === 400 && Array.isArray(error.details) && error.details.length > 0) {
    return error.details.map(({ path, message }) => `${path}: ${message}`).join(' ')
  }
  if (error?.status === 401) return 'Your session has expired. Sign in again to view incidents.'
  if (error?.status === 404) return 'This incident is no longer available in the selected workspace.'
  if (error?.status === 409) return error.message || 'This incident changed before the action completed. Refresh and try again.'
  return fallback
}
