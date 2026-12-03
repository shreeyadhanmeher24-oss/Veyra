const TRANSIENT_DATABASE_CODES = new Set([
  'P1001', // Database server cannot be reached.
  'P1002', // Database server timed out.
  'P1017', // Database server closed the connection.
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '08007',
  '08P01',
  '57P01',
  '57P02',
  '57P03',
])

const NON_RETRYABLE_UNAVAILABLE_CODES = new Set(['EACCES'])
const TRANSIENT_ADAPTER_KINDS = new Set(['DatabaseNotReachable', 'ConnectionClosed', 'SocketTimeout'])

function relatedErrors(error) {
  const pending = [error]
  const seen = new Set()
  const related = []
  while (pending.length > 0 && related.length < 20) {
    const current = pending.shift()
    if (!current || typeof current !== 'object' || seen.has(current)) continue
    seen.add(current)
    related.push(current)
    for (const nested of [current.cause, current.originalError, current.meta?.driverAdapterError, current.meta?.cause]) {
      if (nested && typeof nested === 'object') pending.push(nested)
    }
  }
  return related
}

function hasCode(error, codeSet) {
  return relatedErrors(error).some((current) => (
    (typeof current.code === 'string' && codeSet.has(current.code.toUpperCase()))
    || (typeof current.originalCode === 'string' && codeSet.has(current.originalCode.toUpperCase()))
  ))
}

export function isTransientDatabaseError(error) {
  return hasCode(error, TRANSIENT_DATABASE_CODES)
    || relatedErrors(error).some((current) => TRANSIENT_ADAPTER_KINDS.has(current.kind))
}

export function isDatabaseUnavailableError(error) {
  return isTransientDatabaseError(error) || hasCode(error, NON_RETRYABLE_UNAVAILABLE_CODES)
}
