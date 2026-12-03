export function toInvestigationView(record) {
  if (!record || record.status !== 'SUCCEEDED' || !record.summary || !Array.isArray(record.confirmedEvidence)
    || !Array.isArray(record.hypotheses) || !Array.isArray(record.recommendations) || !record.similarIncidents
    || !record.evidenceCoverage?.monitorChecks || !record.evidenceCoverage?.incidentEvents || !record.evidenceCoverage?.historicalIncidents
    || !Array.isArray(record.deterministicAssessment?.entries) || !record.deterministicAssessment?.trend
    || record.deterministicAssessment?.workerHealthTelemetryIncluded !== false
    || typeof record.deterministicAssessment?.telemetryNote !== 'string') return null
  const confirmedEvidence = record.confirmedEvidence.filter((item) => typeof item?.id === 'string' && typeof item?.type === 'string')
  const evidenceIds = new Set(confirmedEvidence.map(({ id }) => id))
  const assessment = record.deterministicAssessment
  const hasValidRefs = (refs) => Array.isArray(refs) && refs.every((id) => typeof id === 'string' && evidenceIds.has(id))
  if (!assessment.entries.every((entry) => typeof entry?.classification === 'string'
    && typeof entry?.statement === 'string' && hasValidRefs(entry.evidenceRefs))
    || typeof assessment.trend.classification !== 'string'
    || typeof assessment.trend.statement !== 'string'
    || !hasValidRefs(assessment.trend.evidenceRefs)) return null
  return {
    ...record,
    confirmedEvidence,
    deterministicAssessment: {
      ...assessment,
      entries: assessment.entries,
      trend: assessment.trend,
    },
    hypotheses: record.hypotheses.filter((item) => typeof item?.claim === 'string' && Array.isArray(item.evidenceRefs)),
    recommendations: record.recommendations.filter((item) => typeof item?.step === 'string' && Array.isArray(item.evidenceRefs)),
    similarIncidents: {
      ...record.similarIncidents,
      incidents: Array.isArray(record.similarIncidents.incidents) ? record.similarIncidents.incidents : [],
    },
  }
}

export async function requestIncidentInvestigation(incidentId, request) {
  const response = await request(`incidents/${encodeURIComponent(incidentId)}/investigate`, { method: 'POST' })
  const investigation = toInvestigationView(response?.investigation)
  if (!investigation) {
    const error = new Error('The investigation response was invalid.')
    error.code = 'AI_OUTPUT_INVALID'
    throw error
  }
  return investigation
}

export function formatInvestigationError(error) {
  if (error?.status === 401) return 'Your session expired. Sign in again to investigate this incident.'
  if (error?.status === 404) return 'This incident is no longer available in your workspace.'
  if (error?.code === 'AI_NOT_CONFIGURED') return 'AI investigations are not configured on this server yet.'
  if (error?.code === 'AI_CREDENTIALS_REJECTED') return 'The API server could not authenticate with the AI provider. Check its server-side credential configuration.'
  if (error?.code === 'AI_MODEL_UNAVAILABLE') return 'The configured AI model is unavailable to this API project. Check the model name and project access.'
  if (error?.code === 'AI_PROVIDER_BILLING') return 'The AI provider account has no available API quota. Check its billing and usage limits.'
  if (error?.code === 'AI_REQUEST_INVALID') return 'The AI provider rejected the investigation request format. Check the API logs for its request ID.'
  if (error?.code === 'AI_OUTPUT_INVALID') return 'The AI response did not match VEYRA’s required evidence format. Retry; if it persists, check the API logs.'
  if (error?.code === 'AI_PROVIDER_REJECTED') return 'The AI provider rejected this request. Check the API model and project access configuration.'
  if (error?.code === 'AI_EVIDENCE_TOO_LARGE') return 'This incident has more evidence than the investigation can process.'
  if (error?.status === 429) return 'The AI provider is rate limiting requests. Please retry shortly.'
  if (error?.status === 409) return 'An investigation is already running for this incident. Retry in a moment.'
  if (error?.status === 503 || error?.status === 504) return 'The investigation service is temporarily unavailable. You can retry.'
  if (error?.requestId) return `The investigation failed unexpectedly. Reference ${error.requestId} when checking API logs.`
  return 'The investigation could not be completed. Please retry.'
}
