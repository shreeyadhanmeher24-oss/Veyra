import { lookup as systemLookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { isPublicAddress } from './ipAddress.js'

export const MAX_REDIRECTS = 5

export const MonitorFailureCode = Object.freeze({
  URL_REJECTED: 'URL_REJECTED',
  SSRF_BLOCKED: 'SSRF_BLOCKED',
  DNS_ERROR: 'DNS_ERROR',
  REDIRECT_BLOCKED: 'REDIRECT_BLOCKED',
  REDIRECT_LIMIT: 'REDIRECT_LIMIT',
  TLS_ERROR: 'TLS_ERROR',
  NETWORK_ERROR: 'NETWORK_ERROR',
  REQUEST_ERROR: 'REQUEST_ERROR',
  HTTP_NON_2XX: 'HTTP_NON_2XX',
  REQUEST_TIMEOUT: 'REQUEST_TIMEOUT',
  INVALID_CONFIGURATION: 'INVALID_CONFIGURATION',
})

class MonitorTargetError extends Error {
  constructor(failureCode) {
    super(failureCode)
    this.failureCode = failureCode
  }
}

function normalizedHostname(url) {
  return url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
}

function parseTarget(value, redirect = false, previousProtocol) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new MonitorTargetError(redirect ? MonitorFailureCode.REDIRECT_BLOCKED : MonitorFailureCode.URL_REJECTED)
  }

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new MonitorTargetError(redirect ? MonitorFailureCode.REDIRECT_BLOCKED : MonitorFailureCode.URL_REJECTED)
  }
  if (previousProtocol === 'https:' && url.protocol !== 'https:') {
    throw new MonitorTargetError(MonitorFailureCode.REDIRECT_BLOCKED)
  }

  const hostname = normalizedHostname(url)
  const family = isIP(hostname)
  const blockedSuffixes = ['localhost', 'local', 'internal', 'intranet', 'lan', 'home', 'corp', 'private', 'test', 'invalid', 'example', 'onion', 'arpa']
  if (!hostname || (!family && (!hostname.includes('.') || blockedSuffixes.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`))))) {
    throw new MonitorTargetError(redirect ? MonitorFailureCode.REDIRECT_BLOCKED : MonitorFailureCode.SSRF_BLOCKED)
  }
  if (url.port && (Number(url.port) < 1 || Number(url.port) > 65_535)) {
    throw new MonitorTargetError(redirect ? MonitorFailureCode.REDIRECT_BLOCKED : MonitorFailureCode.URL_REJECTED)
  }

  url.hash = ''
  return { url, hostname, family }
}

function withAbort(promise, signal) {
  if (signal.aborted) return Promise.reject(new Error('Request deadline exceeded'))

  return new Promise((resolve, reject) => {
    const onAbort = () => finish(reject, new Error('Request deadline exceeded'))
    const finish = (settle, value) => {
      signal.removeEventListener('abort', onAbort)
      settle(value)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(promise).then((value) => finish(resolve, value), (error) => finish(reject, error))
  })
}

async function resolvePublicAddress(hostname, family, lookup, signal) {
  let records
  try {
    records = family
      ? [{ address: hostname, family }]
      : await withAbort(lookup(hostname, { all: true, verbatim: true }), signal)
  } catch {
    throw new MonitorTargetError(MonitorFailureCode.DNS_ERROR)
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new MonitorTargetError(MonitorFailureCode.DNS_ERROR)
  }
  if (records.some((record) => !record || typeof record.address !== 'string' || !isIP(record.address))) {
    throw new MonitorTargetError(MonitorFailureCode.DNS_ERROR)
  }
  if (records.some(({ address }) => !isPublicAddress(address))) {
    throw new MonitorTargetError(MonitorFailureCode.SSRF_BLOCKED)
  }

  const selected = records[0]
  const actualFamily = isIP(selected.address)
  if (!actualFamily || (selected.family && selected.family !== actualFamily)) {
    throw new MonitorTargetError(MonitorFailureCode.DNS_ERROR)
  }
  return { address: selected.address, family: actualFamily }
}

export function createPinnedLookup(pinnedAddress) {
  return (_hostname, options, callback) => {
    if (typeof options === 'function') {
      callback = options
      options = {}
    }
    const record = { address: pinnedAddress.address, family: pinnedAddress.family }
    if (options?.all) callback(null, [record])
    else callback(null, record.address, record.family)
  }
}

function requestOnce(url, pinnedAddress, signal) {
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (settle, value) => {
      if (settled) return
      settled = true
      settle(value)
    }

    const req = request(url, {
      method: 'GET',
      agent: false,
      signal,
      lookup: createPinnedLookup(pinnedAddress),
      headers: {
        accept: '*/*',
        'user-agent': 'VEYRA-Monitor/1.0',
        connection: 'close',
      },
    }, (response) => {
      const result = { statusCode: response.statusCode, location: response.headers.location }
      response.on('error', () => {})
      response.destroy()
      finish(resolve, result)
    })

    req.once('error', (error) => finish(reject, error))
    req.end()
  })
}

function classifyRequestError(error) {
  const code = typeof error?.code === 'string' ? error.code : ''
  if (code === 'ETIMEDOUT') return MonitorFailureCode.REQUEST_TIMEOUT
  if (code.startsWith('ERR_TLS') || code.startsWith('CERT_') || code.includes('CERT')) return MonitorFailureCode.TLS_ERROR
  if (['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL'].includes(code)) return MonitorFailureCode.DNS_ERROR
  if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE'].includes(code)) return MonitorFailureCode.NETWORK_ERROR
  return MonitorFailureCode.REQUEST_ERROR
}

export function createHttpMonitorChecker({
  lookup = systemLookup,
  request = requestOnce,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  maxRedirects = MAX_REDIRECTS,
} = {}) {
  return async function check(targetUrl, timeoutMs) {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1) {
      return { status: 'FAILED', responseStatusCode: null, failureCode: MonitorFailureCode.INVALID_CONFIGURATION }
    }

    const controller = new AbortController()
    const timer = setTimeoutFn(() => controller.abort(), timeoutMs)
    const signal = controller.signal
    let responseStatusCode = null

    try {
      let current = parseTarget(targetUrl)

      for (let redirects = 0; ; redirects += 1) {
        const pinnedAddress = await resolvePublicAddress(current.hostname, current.family, lookup, signal)
        const response = await withAbort(request(current.url, pinnedAddress, signal), signal)
        responseStatusCode = response.statusCode ?? null

        if (!Number.isInteger(response.statusCode) || response.statusCode < 100 || response.statusCode > 599) {
          throw new MonitorTargetError(MonitorFailureCode.REQUEST_ERROR)
        }

        const isRedirect = [301, 302, 303, 307, 308].includes(response.statusCode)
        if (!isRedirect || !response.location) {
          const succeeded = response.statusCode >= 200 && response.statusCode < 300
          return {
            status: succeeded ? 'SUCCEEDED' : 'FAILED',
            responseStatusCode,
            failureCode: succeeded ? null : MonitorFailureCode.HTTP_NON_2XX,
          }
        }

        if (redirects >= maxRedirects) throw new MonitorTargetError(MonitorFailureCode.REDIRECT_LIMIT)

        let redirectUrl
        try {
          redirectUrl = new URL(response.location, current.url)
        } catch {
          throw new MonitorTargetError(MonitorFailureCode.REDIRECT_BLOCKED)
        }
        current = parseTarget(redirectUrl.href, true, current.url.protocol)
      }
    } catch (error) {
      const failureCode = signal.aborted
        ? MonitorFailureCode.REQUEST_TIMEOUT
        : error instanceof MonitorTargetError
          ? error.failureCode
          : classifyRequestError(error)
      return {
        status: signal.aborted || failureCode === MonitorFailureCode.REQUEST_TIMEOUT ? 'TIMED_OUT' : 'FAILED',
        responseStatusCode,
        failureCode,
      }
    } finally {
      clearTimeoutFn(timer)
    }
  }
}
