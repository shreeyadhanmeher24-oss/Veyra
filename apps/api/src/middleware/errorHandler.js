import { RequestValidationError } from '../utils/ApiError.js'
import { env } from '../config/env.js'
import { isDatabaseUnavailableError } from '../db/databaseErrors.js'

const SENSITIVE_DIAGNOSTIC_KEY = /(?:stack|password|passwd|secret|token|credential|authorization|cookie|header|body|request|url|connection|string|environment|env)/i
const DIAGNOSTIC_URL = /\b[a-z][a-z0-9+.-]{1,30}:\/\/[^\s"'<>]+/gi
const DIAGNOSTIC_ENV_ASSIGNMENT = /\b(?:process\.env\.)?[A-Z][A-Z0-9_]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi
const DIAGNOSTIC_SECRET = /\b(password|passwd|pwd|secret|token|api[_-]?key|cookie)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi
const DIAGNOSTIC_AUTHORIZATION = /\bAuthorization\b\s*[:=]\s*(?:Bearer\s+)?[^\s,;]+/gi
const DIAGNOSTIC_BEARER = /\bBearer\s+[^\s,;]+/gi
const DIAGNOSTIC_HEADERS_OR_BODY = /\b(?:request\s+)?(?:headers?|body)\b\s*[:=]\s*(?:\{[^}]*\}|\[[^\]]*\]|[^\r\n]+)/gi

function safeDiagnosticString(value) {
  return value
    .replace(DIAGNOSTIC_URL, '[REDACTED_URL]')
    .replace(DIAGNOSTIC_ENV_ASSIGNMENT, '[REDACTED_ENV]')
    .replace(DIAGNOSTIC_AUTHORIZATION, 'Authorization: [REDACTED]')
    .replace(DIAGNOSTIC_SECRET, '$1$2[REDACTED]')
    .replace(DIAGNOSTIC_BEARER, 'Bearer [REDACTED]')
    .replace(DIAGNOSTIC_HEADERS_OR_BODY, '[REDACTED_REQUEST_DATA]')
    .slice(0, 1_000)
}

function safeDiagnosticValue(value, depth = 0, seen = new WeakSet()) {
  if (typeof value === 'string') return safeDiagnosticString(value)
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value
  if (Array.isArray(value)) {
    if (depth >= 4) return '[TRUNCATED]'
    return value.slice(0, 20).map((item) => safeDiagnosticValue(item, depth + 1, seen))
  }
  if (typeof value !== 'object') return undefined
  if (depth >= 4) return '[TRUNCATED]'
  if (seen.has(value)) return '[CIRCULAR]'
  seen.add(value)
  const safeValue = Object.create(null)
  for (const [key, item] of Object.entries(value).slice(0, 20)) {
    if (SENSITIVE_DIAGNOSTIC_KEY.test(key)) continue
    const safeItem = safeDiagnosticValue(item, depth + 1, seen)
    if (safeItem !== undefined) safeValue[key] = safeItem
  }
  return safeValue
}

export function createErrorHandler({ nodeEnv = env.NODE_ENV } = {}) {
  return function errorHandler(error, req, res, _next) {
    if (res.headersSent) return _next(error)

    let status = 500
    let code = 'INTERNAL_ERROR'
    let message = 'An unexpected error occurred.'
    let details

    const databaseUnavailable = isDatabaseUnavailableError(error)
    if (databaseUnavailable) {
      status = 503
      code = 'DATABASE_UNAVAILABLE'
      message = 'VEYRA is temporarily unable to reach its database. Please try again.'
    } else if (error instanceof RequestValidationError) {
      status = error.statusCode
      code = error.code
      message = error.message
      details = error.issues
    } else if (error?.type === 'entity.parse.failed') {
      status = 400
      code = 'INVALID_JSON'
      message = 'Request body must contain valid JSON.'
    } else if (error?.type === 'entity.too.large') {
      status = 413
      code = 'PAYLOAD_TOO_LARGE'
      message = 'Request body exceeds the allowed size.'
    } else if (error?.expose && Number.isInteger(error.statusCode)) {
      status = error.statusCode
      code = error.code || 'REQUEST_ERROR'
      message = error.message
    }

    if (status >= 500) {
      req.log?.error({ errorName: error?.name || 'Error', requestId: req.id }, 'Request failed')
    } else {
      req.log?.warn({ code, requestId: req.id }, 'Request rejected')
    }

    const body = { error: { code, message, requestId: req.id } }
    if (details) body.error.details = details
    if (status === 503) res.set('Retry-After', '1')
    if (status >= 500 && nodeEnv !== 'production' && !databaseUnavailable) {
      const debug = {
        name: safeDiagnosticString(typeof error?.name === 'string' ? error.name : 'Error'),
        message: safeDiagnosticString(typeof error?.message === 'string' ? error.message : 'Unknown error'),
      }
      if (error?.code !== undefined) debug.code = safeDiagnosticValue(error.code)
      if (error?.meta !== undefined) debug.meta = safeDiagnosticValue(error.meta)
      body.error.debug = debug
    }
    return res.status(status).json(body)
  }
}

export const errorHandler = createErrorHandler()
