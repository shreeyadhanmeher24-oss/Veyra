import { useRef, useState } from 'react'
import { BrainCircuit, RotateCw, ShieldAlert, Sparkles } from 'lucide-react'
import { Panel } from './AppPrimitives.jsx'
import { apiRequest } from '../../lib/apiClient.js'
import { formatIncidentDate } from './incidentData.js'
import { formatInvestigationError, requestIncidentInvestigation } from './incidentInvestigationData.js'

function EvidenceRefs({ refs }) {
  if (!refs?.length) return null
  return <small className="ai-investigation__refs">Evidence: {refs.join(', ')}</small>
}

function assessmentLabel(classification) {
  return classification.replaceAll('_', ' ').toLowerCase()
}

export default function AIInvestigationPanel({ incidentId }) {
  const [investigation, setInvestigation] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const requestLock = useRef(false)

  async function investigate() {
    if (!incidentId || requestLock.current) return
    requestLock.current = true
    setLoading(true)
    setError('')
    try {
      const result = await requestIncidentInvestigation(incidentId, apiRequest)
      setInvestigation(result)
    } catch (requestError) {
      setError(formatInvestigationError(requestError))
    } finally {
      requestLock.current = false
      setLoading(false)
    }
  }

  return <Panel className="ai-investigation" eyebrow="EVIDENCE-FIRST ASSISTANCE" title="AI investigation" action={<span className="ai-investigation__badge"><Sparkles size={12} /> ADVISORY</span>}>
    <p className="ai-investigation__intro">Request an analysis of persisted monitor checks and incident history. Hypotheses are not confirmed causes.</p>
    {!investigation && <button type="button" className="app-primary-button" disabled={loading} onClick={investigate}><BrainCircuit size={14} />{loading ? 'Investigating…' : 'Investigate incident'}</button>}
    {loading && <p className="ai-investigation__state" role="status" aria-busy="true">Reviewing bounded monitoring evidence…</p>}
    {error && <div className="ai-investigation__error" role="alert"><p>{error}</p><button type="button" className="app-secondary-button" disabled={loading} onClick={investigate}><RotateCw size={13} /> Retry</button></div>}
    {investigation && <div className="ai-investigation__result">
      <section><h3>Incident summary</h3><dl className="ai-investigation__summary"><div><dt>What happened</dt><dd>{investigation.summary.whatHappened}</dd></div><div><dt>Monitor</dt><dd>{investigation.summary.affectedMonitor}</dd></div><div><dt>Started</dt><dd>{formatIncidentDate(investigation.summary.startedAt)}</dd></div><div><dt>Current status</dt><dd>{investigation.summary.currentStatus}</dd></div></dl></section>
      <section><h3>Evidence scope</h3><p>Only the reviewed records below were included in the analysis. Omitted records were not reviewed.</p><ul className="ai-investigation__coverage">{Object.entries({ 'Monitor checks': investigation.evidenceCoverage.monitorChecks, 'Incident events': investigation.evidenceCoverage.incidentEvents, 'Earlier incidents': investigation.evidenceCoverage.historicalIncidents }).map(([label, item]) => <li key={label}><b>{label}</b><span>{item.reviewed} reviewed of {item.retrieved} retrieved · {item.omittedFromRetrieved} omitted</span>{item.retrievalCapReached && <small>The retrieval cap was reached; additional records may exist and were not loaded.</small>}</li>)}</ul></section>
      <section className="ai-investigation__assessment" aria-label="Deterministic check assessment"><div className="ai-investigation__assessment-heading"><h3>Deterministic check assessment</h3><span>RULE-BASED · NOT ROOT CAUSE</span></div><p>Based on {investigation.deterministicAssessment.checksReviewed} selected persisted check{investigation.deterministicAssessment.checksReviewed === 1 ? '' : 's'}. These observations describe check outcomes; they do not establish why they occurred.</p>{investigation.deterministicAssessment.entries.length ? <ul>{investigation.deterministicAssessment.entries.map((entry) => <li key={entry.classification}><b>{assessmentLabel(entry.classification)}</b><p>{entry.statement}</p><EvidenceRefs refs={entry.evidenceRefs} /></li>)}</ul> : <p>No classified check outcomes were available.</p>}<div className="ai-investigation__assessment-trend"><b>{assessmentLabel(investigation.deterministicAssessment.trend.classification)}</b><p>{investigation.deterministicAssessment.trend.statement}</p><EvidenceRefs refs={investigation.deterministicAssessment.trend.evidenceRefs} /></div><p className="ai-investigation__telemetry-note">{investigation.deterministicAssessment.telemetryNote}</p></section>
      <section><h3>Confirmed evidence</h3><p>Available persisted records reviewed for this investigation:</p>{investigation.confirmedEvidence.length ? <ul className="ai-investigation__evidence">{investigation.confirmedEvidence.map((item) => <li key={item.id}><b>{item.id}</b><span>{item.type.replaceAll('_', ' ')} · {formatIncidentDate(item.occurredAt)}</span><code>{JSON.stringify(item.details)}</code></li>)}</ul> : <p>No persisted evidence was available.</p>}</section>
      <section><h3>Possible causes · hypotheses</h3>{investigation.hypotheses.length ? <ul>{investigation.hypotheses.map((item, index) => <li key={`${item.claim}-${index}`}><b>{item.claim}</b><span className="ai-investigation__confidence">{item.confidence} CONFIDENCE</span><p>{item.explanation}</p><EvidenceRefs refs={item.evidenceRefs} /></li>)}</ul> : <p>There is not enough evidence to suggest a cause.</p>}</section>
      <section><h3>Recommended investigation steps</h3>{investigation.recommendations.length ? <ol>{investigation.recommendations.map((item, index) => <li key={`${item.step}-${index}`}><b>{item.priority} PRIORITY</b><p>{item.step}</p><EvidenceRefs refs={item.evidenceRefs} /></li>)}</ol> : <p>No recommendations were returned.</p>}</section>
      <section><h3>Similar incidents</h3>{investigation.similarIncidents.incidents.length ? <ul>{investigation.similarIncidents.incidents.map((item) => <li key={item.id}><b>{item.id}</b><span>{item.details.severity} · {item.details.status} · {formatIncidentDate(item.occurredAt)}</span></li>)}</ul> : <p>{investigation.similarIncidents.note || 'Insufficient prior incident history.'}</p>}</section>
      <p className="ai-investigation__footnote"><ShieldAlert size={13} /> Analysis is advisory. Verify suggestions against your own system evidence.</p>
      <button type="button" className="app-secondary-button" disabled={loading} onClick={investigate}><RotateCw size={13} /> Refresh investigation</button>
    </div>}
  </Panel>
}
