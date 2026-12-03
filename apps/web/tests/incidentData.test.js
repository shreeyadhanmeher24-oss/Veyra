import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  acknowledgeIncident,
  fetchIncident,
  fetchIncidents,
  filterIncidents,
  formatIncidentApiError,
  getIncidentListState,
  resolveIncident,
  toIncidentView,
} from '../src/components/app/incidentData.js'

const record = {
  id: 'incident-1',
  title: 'Monitor Production API is failing',
  severity: 'MEDIUM',
  status: 'ACKNOWLEDGED',
  createdAt: '2026-11-20T10:00:00.000Z',
  acknowledgedAt: '2026-11-20T10:02:00.000Z',
  resolvedAt: null,
  monitor: { id: 'monitor-1', name: 'Production API', targetUrl: 'https://api.example.com/health', status: 'ACTIVE' },
}

test('maps API incident fields and sorts the event timeline chronologically', () => {
  const view = toIncidentView({ ...record, events: [
    { id: 'later', type: 'CHECK_FAILED', createdAt: '2026-11-20T10:03:00Z', message: 'Check failed', metadata: { failureCode: 'HTTP_NON_2XX' } },
    { id: 'earlier', type: 'OPENED', createdAt: '2026-11-20T10:01:00Z', message: 'Opened', metadata: null },
  ] })
  assert.equal(view.severityLabel, 'Medium')
  assert.equal(view.statusLabel, 'Acknowledged')
  assert.equal(view.monitor.name, 'Production API')
  assert.equal(view.acknowledgedAt, record.acknowledgedAt)
  assert.deepEqual(view.events.map(({ id }) => id), ['earlier', 'later'])
})

test('filters incidents by the requested lifecycle status', () => {
  const records = [
    { status: 'OPEN' },
    { status: 'ACKNOWLEDGED' },
    { status: 'RESOLVED' },
  ]
  assert.equal(filterIncidents(records, 'ALL').length, 3)
  assert.deepEqual(filterIncidents(records, 'OPEN'), [records[0]])
  assert.deepEqual(filterIncidents(records, 'RESOLVED'), [records[2]])
})

test('selects real empty and error states instead of showing placeholder records', () => {
  assert.equal(getIncidentListState({ workspaceId: 'workspace-1', loading: false, error: '', hasLoaded: true, records: [] }), 'empty')
  assert.equal(getIncidentListState({ workspaceId: 'workspace-1', loading: false, error: 'Network error', hasLoaded: false, records: [] }), 'error')
  assert.equal(getIncidentListState({ workspaceId: null, loading: false, error: '', hasLoaded: false, records: [] }), 'no-workspace')
})

test('loads workspace incidents with status filter using the current workspace ID', async () => {
  const calls = []
  const request = async (...args) => {
    calls.push(args)
    return { incidents: [record] }
  }
  const first = await fetchIncidents('workspace-first', 'OPEN', request)
  const second = await fetchIncidents('workspace-second', 'ALL', request)
  assert.equal(first[0].id, record.id)
  assert.equal(calls[0][0], 'incidents?workspaceId=workspace-first&status=OPEN')
  assert.equal(calls[1][0], 'incidents?workspaceId=workspace-second')
})

test('loads incident detail and sends acknowledge and resolve requests to their API routes', async () => {
  const calls = []
  const request = async (...args) => {
    calls.push(args)
    return { incident: record }
  }
  const detail = await fetchIncident('incident/with spaces', request)
  await acknowledgeIncident('incident-1', request)
  await resolveIncident('incident-1', request)
  assert.equal(detail.title, record.title)
  assert.deepEqual(calls, [
    ['incidents/incident%2Fwith%20spaces'],
    ['incidents/incident-1/acknowledge', { method: 'POST' }],
    ['incidents/incident-1/resolve', { method: 'POST' }],
  ])
})

test('formats safe API errors without exposing server details', () => {
  assert.equal(formatIncidentApiError({ status: 404 }, 'Fallback'), 'This incident is no longer available in the selected workspace.')
  assert.equal(formatIncidentApiError({ status: 500, message: 'private database detail' }, 'Try again'), 'Try again')
  assert.equal(formatIncidentApiError({ status: 400, details: [{ path: 'workspaceId', message: 'Invalid UUID' }] }, 'Fallback'), 'workspaceId: Invalid UUID')
})
