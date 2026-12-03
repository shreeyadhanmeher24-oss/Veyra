const DEFAULT_API_BASE_URL = 'http://localhost:4000/api/v1'

export const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || DEFAULT_API_BASE_URL)
  .replace(/\/+$/, '')

export class ApiClientError extends Error {
  constructor({ status, code, message, requestId, details }) {
    super(message || 'The request could not be completed.')
    this.name = 'ApiClientError'
    this.status = status
    this.code = code || 'REQUEST_FAILED'
    this.requestId = requestId
    this.details = details
  }
}

/** Make a JSON request to the VEYRA API, including browser session cookies. */
export async function apiRequest(path, { body, headers, ...options } = {}) {
  const normalizedPath = String(path).replace(/^\/+/, '')
  const requestHeaders = new Headers(headers)
  const requestOptions = {
    ...options,
    credentials: 'include',
    ...(normalizedPath === 'auth/me' ? { cache: 'no-store' } : {}),
    headers: requestHeaders,
  }

  if (body !== undefined) {
    requestHeaders.set('Content-Type', 'application/json')
    requestOptions.body = JSON.stringify(body)
  }

  const response = await fetch(`${API_BASE_URL}/${normalizedPath}`, requestOptions)
  if (response.status === 304 && normalizedPath === 'auth/me') {
    throw new ApiClientError({
      status: 503,
      code: 'SESSION_RESTORATION_UNAVAILABLE',
      message: 'VEYRA could not restore the current session. Please retry.',
    })
  }
  const responseBody = response.status === 204 ? null : await response.json().catch(() => null)

  if (!response.ok) {
    const error = responseBody?.error
    throw new ApiClientError({
      status: response.status,
      code: error?.code,
      message: error?.message,
      requestId: error?.requestId,
      details: error?.details,
    })
  }

  return responseBody
}
