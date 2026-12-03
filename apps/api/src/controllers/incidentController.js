import { acknowledgeIncident, getIncidentDetails, listIncidents, resolveIncident } from '../services/incidentService.js'
import { investigateIncident } from '../services/incidentInvestigationService.js'
import { ApiError } from '../utils/ApiError.js'

async function runSafely(operation) {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(500, 'INCIDENT_OPERATION_FAILED', 'Incident operation failed.')
  }
}

function databaseFailureCategory(error) {
  const message = [error?.message, error?.meta?.message].filter((value) => typeof value === 'string').join(' ')
  if (/deserialize[\s\S]{0,80}\bvoid\b|\bvoid\b[\s\S]{0,80}deserialize/i.test(message)) return 'prisma_void_result_deserialization'
  if (/function\s+.+\s+does not exist/i.test(message)) return 'postgres_function_not_found'
  if (/operator\s+does not exist/i.test(message)) return 'postgres_operator_not_found'
  if (/invalid input syntax for type uuid|cannot cast/i.test(message)) return 'postgres_type_mismatch'
  if (/column\s+.+\s+does not exist/i.test(message)) return 'postgres_column_not_found'
  if (/relation\s+.+\s+does not exist/i.test(message)) return 'postgres_relation_not_found'
  if (error?.code === 'P2010') return 'prisma_raw_query_failed'
  if (typeof error?.code === 'string' && /^P\d{4}$/.test(error.code)) return 'prisma_database_query_failed'
  return 'database_operation_failed'
}

function safePostgresCode(error) {
  const code = error?.meta?.code ?? error?.meta?.database_error_code
  return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : undefined
}

export function createIncidentController({ getPrismaClient, investigationProvider }) {
  return {
    async list(req, res) {
      return runSafely(async () => {
        const prisma = await getPrismaClient()
        const incidents = await listIncidents(prisma, req.auth.user.id, req.validated.query)
        return res.status(200).json({ incidents })
      })
    },
    async detail(req, res) {
      return runSafely(async () => {
        const prisma = await getPrismaClient()
        const incident = await getIncidentDetails(prisma, req.auth.user.id, req.validated.params.incidentId)
        return res.status(200).json({ incident })
      })
    },
    async acknowledge(req, res) {
      return runSafely(async () => {
        const prisma = await getPrismaClient()
        const incident = await acknowledgeIncident(prisma, req.auth.user.id, req.validated.params.incidentId)
        return res.status(200).json({ incident })
      })
    },
    async resolve(req, res) {
      return runSafely(async () => {
        const prisma = await getPrismaClient()
        const incident = await resolveIncident(prisma, req.auth.user.id, req.validated.params.incidentId)
        return res.status(200).json({ incident })
      })
    },
    async investigate(req, res) {
      try {
        const prisma = await getPrismaClient()
        const investigation = await investigateIncident(
          prisma,
          req.auth.user.id,
          req.validated.params.incidentId,
          investigationProvider,
        )
        return res.status(200).json({ investigation })
      } catch (error) {
        if (error instanceof ApiError && (
          error.code === 'INCIDENT_NOT_FOUND'
          || error.code === 'AI_NOT_CONFIGURED'
          || error.code === 'AI_PROVIDER_TIMEOUT'
          || error.code === 'AI_PROVIDER_UNAVAILABLE'
          || error.code === 'AI_PROVIDER_RATE_LIMITED'
          || error.code === 'AI_PROVIDER_REJECTED'
          || error.code === 'AI_PROVIDER_BILLING'
          || error.code === 'AI_CREDENTIALS_REJECTED'
          || error.code === 'AI_MODEL_UNAVAILABLE'
          || error.code === 'AI_REQUEST_INVALID'
          || error.code === 'AI_OUTPUT_INVALID'
          || error.code === 'AI_EVIDENCE_TOO_LARGE'
          || error.code === 'INVESTIGATION_IN_PROGRESS'
        )) {
          if (error.statusCode >= 500 || error.statusCode === 429) {
            req.log?.warn({ requestId: req.id, investigationErrorCode: error.code, statusCode: error.statusCode }, 'Incident investigation provider failed')
          }
          return res.status(error.statusCode).json({ error: { code: error.code, message: error.message, requestId: req.id } })
        }
        const safeErrorCode = typeof error?.code === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(error.code) ? error.code : 'UNKNOWN'
        req.log?.error({
          requestId: req.id,
          errorName: typeof error?.name === 'string' ? error.name.slice(0, 60) : 'Error',
          errorCode: safeErrorCode,
          databaseCode: safePostgresCode(error),
          databaseFailureCategory: databaseFailureCategory(error),
          investigationStage: error?.investigationStage === 'advisory_lock' ? 'advisory_lock' : undefined,
        }, 'Incident investigation failed')
        throw new ApiError(500, 'INCIDENT_INVESTIGATION_FAILED', 'Incident investigation could not be completed.')
      }
    },
  }
}
