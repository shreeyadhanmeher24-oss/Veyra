import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildIncidentEmail } from '../src/notifications/incidentEmail.js'

const channel = { configuration: { recipients: ['ops@example.test'], fromName: 'VEYRA Alerts' } }
const incident = { id: 'incident-id', title: '<img src=x onerror=alert(1)>', severity: 'HIGH' }
const monitor = { name: '<script>bad</script>' }
const event = { type: 'OPENED', message: '<b>site unavailable</b>', metadata: { failureCount: 3, recipients: ['private'] }, createdAt: new Date('2026-01-01T00:00:00Z') }

test('builds all supported incident event email variants with text, escaped HTML and configured link', () => {
  for (const [eventType, expected] of [['INCIDENT_OPENED', 'Incident opened'], ['INCIDENT_ACKNOWLEDGED', 'Incident acknowledged'], ['INCIDENT_RESOLVED', 'Incident resolved']]) {
    const message = buildIncidentEmail({ notification: { eventType }, incident, monitor, channel, event }, { appBaseUrl: 'https://app.example.test/base', emailFrom: 'alerts@example.test' })
    assert.match(message.subject, new RegExp(expected))
    assert.match(message.text, /failureCount: 3/)
    assert.match(message.html, /&lt;img/)
    assert.doesNotMatch(message.html, /<img|<script>/)
    assert.match(message.html, /https:\/\/app\.example\.test\/app\/incidents/)
    assert.equal(message.from, '"VEYRA Alerts" <alerts@example.test>')
  }
})

test('does not add a link without a valid configured application URL and rejects invalid channel configuration', () => {
  const message = buildIncidentEmail({ notification: { eventType: 'INCIDENT_OPENED' }, incident, monitor, channel, event }, { emailFrom: 'alerts@example.test' })
  assert.doesNotMatch(message.text, /View incident:/)
  assert.equal(buildIncidentEmail({ notification: { eventType: 'INCIDENT_OPENED' }, incident, monitor, channel: { configuration: { recipients: ['bad'] } }, event }, { emailFrom: 'alerts@example.test' }), null)
})
