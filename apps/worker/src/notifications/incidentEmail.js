import { emailChannelConfigurationSchema } from '../../../api/src/validation/alertChannelSchemas.js'

const eventDetails = Object.freeze({
  INCIDENT_OPENED: { event: 'OPENED', label: 'Incident opened', status: 'OPEN' },
  INCIDENT_ACKNOWLEDGED: { event: 'ACKNOWLEDGED', label: 'Incident acknowledged', status: 'ACKNOWLEDGED' },
  INCIDENT_RESOLVED: { event: 'RESOLVED', label: 'Incident resolved', status: 'RESOLVED' },
})

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character])
}

function safeApplicationUrl(baseUrl) {
  if (!baseUrl) return null
  try {
    const url = new URL(baseUrl)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
    return new URL('/app/incidents', url.origin).toString()
  } catch {
    return null
  }
}

function safeEvidence(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return []
  const allowed = ['failureCount', 'failureThreshold', 'recoveryCount', 'recoveryThreshold', 'checkStatus', 'failureCode', 'responseStatusCode']
  return allowed.filter((key) => metadata[key] !== undefined && metadata[key] !== null)
    .map((key) => `${key}: ${String(metadata[key]).slice(0, 120)}`)
}

export function validateEmailChannelConfiguration(configuration) {
  const result = emailChannelConfigurationSchema.safeParse(configuration)
  if (!result.success) return null
  return result.data
}

export function buildIncidentEmail({ notification, incident, monitor, channel, event }, { appBaseUrl, emailFrom }) {
  const detail = eventDetails[notification.eventType]
  const config = validateEmailChannelConfiguration(channel.configuration)
  if (!detail || !config) return null
  const senderAddress = emailFrom.match(/<([^<>\s]+)>$/)?.[1] ?? emailFrom
  const quotedName = config.fromName?.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const from = quotedName ? `"${quotedName}" <${senderAddress}>` : emailFrom
  const timestamp = new Date(event.createdAt).toISOString()
  const title = String(incident.title ?? 'Incident').slice(0, 200)
  const monitorName = monitor?.name ? String(monitor.name).slice(0, 120) : 'Unavailable'
  const message = typeof event.message === 'string' ? event.message.slice(0, 1000) : ''
  const evidence = safeEvidence(event.metadata)
  const link = safeApplicationUrl(appBaseUrl)
  const lines = [
    `VEYRA — ${detail.label}`,
    `Incident: ${title}`,
    `Severity: ${incident.severity}`,
    `Status: ${detail.status}`,
    `Monitor: ${monitorName}`,
    `Time: ${timestamp}`,
    ...(message ? [`Details: ${message}`] : []),
    ...(evidence.length ? ['Evidence:', ...evidence.map((item) => `- ${item}`)] : []),
    ...(link ? [`View incident: ${link}`] : []),
  ]
  const htmlItems = [
    `<p><strong>Incident:</strong> ${escapeHtml(title)}</p>`,
    `<p><strong>Severity:</strong> ${escapeHtml(incident.severity)}</p>`,
    `<p><strong>Status:</strong> ${detail.status}</p>`,
    `<p><strong>Monitor:</strong> ${escapeHtml(monitorName)}</p>`,
    `<p><strong>Time:</strong> ${escapeHtml(timestamp)}</p>`,
    ...(message ? [`<p><strong>Details:</strong> ${escapeHtml(message)}</p>`] : []),
    ...(evidence.length ? [`<p><strong>Evidence</strong></p><ul>${evidence.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`] : []),
    ...(link ? [`<p><a href="${escapeHtml(link)}">View incident in VEYRA</a></p>`] : []),
  ]
  return {
    from,
    to: config.recipients,
    subject: `[VEYRA] ${detail.label}: ${title}`.slice(0, 240),
    text: lines.join('\n'),
    html: `<!doctype html><html><body><main><h1>VEYRA</h1><h2>${detail.label}</h2>${htmlItems.join('')}</main></body></html>`,
  }
}

export function eventTypeForIncidentEvent(notificationEventType) {
  return eventDetails[notificationEventType]?.event ?? null
}
