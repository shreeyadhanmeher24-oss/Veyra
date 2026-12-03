import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { formatInvestigationError, requestIncidentInvestigation, toInvestigationView } from '../src/components/app/incidentInvestigationData.js'

const payload = {
  id: 'analysis-1', status: 'SUCCEEDED', summary: { whatHappened: 'HTTP failures', affectedMonitor: 'API', startedAt: '2026-11-20T10:00:00.000Z', currentStatus: 'OPEN' },
  confirmedEvidence: [{ id: 'check:1', type: 'monitor_check', details: { responseStatusCode: 503 } }],
  deterministicAssessment: {
    checksReviewed: 1,
    entries: [{ classification: 'OBSERVED_ENDPOINT_NON_2XX', statement: 'The endpoint returned HTTP 503; cause not established.', evidenceRefs: ['check:1'] }],
    trend: { classification: 'RECENT_CONSECUTIVE_CHECK_FAILURES', statement: 'One selected check failed.', evidenceRefs: ['check:1'] },
    targetOutageEstablished: false,
    workerHealthTelemetryIncluded: false,
    telemetryNote: 'Worker and infrastructure health telemetry was not included in this investigation.',
  },
  hypotheses: [{ claim: 'Origin may be unavailable.', confidence: 'MEDIUM', evidenceRefs: ['check:1'] }],
  recommendations: [{ step: 'Inspect origin health.', priority: 'HIGH', evidenceRefs: ['check:1'] }],
  evidenceCoverage: {
    monitorChecks: { retrieved: 18, reviewed: 12, omittedFromRetrieved: 6, retrievalCapReached: false },
    incidentEvents: { retrieved: 2, reviewed: 2, omittedFromRetrieved: 0, retrievalCapReached: false },
    historicalIncidents: { retrieved: 1, reviewed: 1, omittedFromRetrieved: 0, retrievalCapReached: false },
  },
  similarIncidents: { note: 'No earlier incidents.', incidents: [] },
}

test('requests an explicitly triggered investigation with the existing incident endpoint', async () => {
  const calls = []
  const result = await requestIncidentInvestigation('incident/one', async (...args) => {
    calls.push(args)
    return { investigation: payload }
  })
  assert.equal(result.summary.whatHappened, 'HTTP failures')
  assert.deepEqual(calls, [['incidents/incident%2Fone/investigate', { method: 'POST' }]])
})

test('rejects incomplete or unsuccessful analysis responses instead of rendering fabricated content', () => {
  assert.equal(toInvestigationView({ ...payload, status: 'FAILED' }), null)
  assert.equal(toInvestigationView({ ...payload, hypotheses: null }), null)
  assert.equal(toInvestigationView({ ...payload, evidenceCoverage: null }), null)
  assert.equal(toInvestigationView(payload).evidenceCoverage.monitorChecks.omittedFromRetrieved, 6)
  assert.equal(toInvestigationView(payload).deterministicAssessment.entries[0].classification, 'OBSERVED_ENDPOINT_NON_2XX')
  assert.equal(toInvestigationView({ ...payload, deterministicAssessment: { ...payload.deterministicAssessment, entries: [{ ...payload.deterministicAssessment.entries[0], evidenceRefs: ['invented-check'] }] } }), null)
})

test('investigation panel renders a separate rule-based assessment with evidence and a telemetry limitation', async () => {
  const source = await readFile(new URL('../src/components/app/AIInvestigationPanel.jsx', import.meta.url), 'utf8')
  assert.match(source, /Deterministic check assessment/)
  assert.match(source, /RULE-BASED · NOT ROOT CAUSE/)
  assert.match(source, /investigation\.deterministicAssessment\.entries\.map/)
  assert.match(source, /investigation\.deterministicAssessment\.trend\.statement/)
  assert.match(source, /investigation\.deterministicAssessment\.telemetryNote/)
  assert.ok(source.indexOf('Deterministic check assessment') < source.indexOf('<section><h3>Confirmed evidence</h3>'))
  assert.ok(source.indexOf('Deterministic check assessment') < source.indexOf('Possible causes · hypotheses'))
})

test('formats session, rate-limit and retryable provider errors safely', () => {
  assert.match(formatInvestigationError({ status: 401 }), /session expired/i)
  assert.match(formatInvestigationError({ status: 429 }), /rate limiting/i)
  assert.match(formatInvestigationError({ status: 503 }), /temporarily unavailable/i)
  assert.match(formatInvestigationError({ status: 503, code: 'AI_MODEL_UNAVAILABLE' }), /model is unavailable/i)
  assert.match(formatInvestigationError({ status: 503, code: 'AI_CREDENTIALS_REJECTED' }), /could not authenticate/i)
  assert.match(formatInvestigationError({ status: 503, code: 'AI_PROVIDER_BILLING' }), /quota/i)
  assert.match(formatInvestigationError({ status: 502, code: 'AI_OUTPUT_INVALID' }), /evidence format/i)
  assert.doesNotMatch(formatInvestigationError({ status: 500, message: 'private provider response' }), /private/)
})
