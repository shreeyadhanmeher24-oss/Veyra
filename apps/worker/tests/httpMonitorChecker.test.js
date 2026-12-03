import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createHttpMonitorChecker,
  createPinnedLookup,
  MonitorFailureCode,
} from '../src/monitoring/httpMonitorChecker.js'

const PUBLIC_IP = '93.184.216.34'
const publicDns = async () => [{ address: PUBLIC_IP, family: 4 }]

test('classifies 2xx responses as successful and non-2xx as failed', async () => {
  const success = createHttpMonitorChecker({ lookup: publicDns, request: async () => ({ statusCode: 204 }) })
  const failure = createHttpMonitorChecker({ lookup: publicDns, request: async () => ({ statusCode: 503 }) })

  assert.deepEqual(await success('https://status.example.org', 1_000), {
    status: 'SUCCEEDED', responseStatusCode: 204, failureCode: null,
  })
  assert.deepEqual(await failure('https://status.example.org', 1_000), {
    status: 'FAILED', responseStatusCode: 503, failureCode: MonitorFailureCode.HTTP_NON_2XX,
  })
})

test('enforces one timeout across the request lifecycle', async () => {
  const checker = createHttpMonitorChecker({
    lookup: publicDns,
    request: async () => new Promise(() => {}),
  })

  assert.deepEqual(await checker('https://status.example.org', 15), {
    status: 'TIMED_OUT', responseStatusCode: null, failureCode: MonitorFailureCode.REQUEST_TIMEOUT,
  })
})

test('redirect hops share the original request deadline', async () => {
  let requestCount = 0
  const checker = createHttpMonitorChecker({
    lookup: publicDns,
    request: async () => {
      requestCount += 1
      if (requestCount === 1) {
        await new Promise((resolve) => setTimeout(resolve, 15))
        return { statusCode: 302, location: '/next' }
      }
      return new Promise(() => {})
    },
  })

  const result = await checker('https://status.example.org', 25)
  assert.equal(result.status, 'TIMED_OUT')
  assert.equal(result.responseStatusCode, 302)
  assert.equal(result.failureCode, MonitorFailureCode.REQUEST_TIMEOUT)
  assert.equal(requestCount, 2)
})

test('classifies network errors without retaining their messages', async () => {
  const checker = createHttpMonitorChecker({
    lookup: publicDns,
    request: async () => { throw Object.assign(new Error('private detail'), { code: 'ECONNREFUSED' }) },
  })

  assert.deepEqual(await checker('https://status.example.org', 1_000), {
    status: 'FAILED', responseStatusCode: null, failureCode: MonitorFailureCode.NETWORK_ERROR,
  })
})

test('rejects credential URLs and unsafe DNS answers before requesting', async () => {
  let lookupCount = 0
  let requestCount = 0
  const checker = createHttpMonitorChecker({
    lookup: async () => { lookupCount += 1; return [{ address: PUBLIC_IP, family: 4 }] },
    request: async () => { requestCount += 1; return { statusCode: 200 } },
  })

  const credentialUrl = await checker('https://user:secret@status.example.org', 1_000)
  const localhost = await checker('http://localhost', 1_000)
  const localDns = createHttpMonitorChecker({
    lookup: async () => [{ address: PUBLIC_IP, family: 4 }, { address: '10.0.0.2', family: 4 }],
    request: async () => { requestCount += 1; return { statusCode: 200 } },
  })
  const unsafeDns = await localDns('https://status.example.org', 1_000)

  assert.equal(credentialUrl.failureCode, MonitorFailureCode.URL_REJECTED)
  assert.equal(localhost.failureCode, MonitorFailureCode.SSRF_BLOCKED)
  assert.equal(unsafeDns.failureCode, MonitorFailureCode.SSRF_BLOCKED)
  assert.equal(lookupCount, 0)
  assert.equal(requestCount, 0)
})

test('rejects private IPv4 and IPv6 answers even when a public answer is also returned', async () => {
  for (const unsafeAddress of ['127.0.0.1', '169.254.169.254', '::1', 'fc00::1', '::ffff:127.0.0.1']) {
    let requests = 0
    const checker = createHttpMonitorChecker({
      lookup: async () => [
        { address: PUBLIC_IP, family: 4 },
        { address: unsafeAddress, family: unsafeAddress.includes(':') ? 6 : 4 },
      ],
      request: async () => { requests += 1; return { statusCode: 200 } },
    })
    const result = await checker('https://status.example.org', 1_000)
    assert.equal(result.failureCode, MonitorFailureCode.SSRF_BLOCKED, unsafeAddress)
    assert.equal(requests, 0, unsafeAddress)
  }
})

test('rejects malformed DNS answers as a DNS failure', async () => {
  const checker = createHttpMonitorChecker({ lookup: async () => [null], request: async () => ({ statusCode: 200 }) })
  const result = await checker('https://status.example.org', 1_000)
  assert.equal(result.failureCode, MonitorFailureCode.DNS_ERROR)
})

test('pins each request to a vetted address and exposes only that address to lookup', async () => {
  let requestedAddress
  const checker = createHttpMonitorChecker({
    lookup: async () => [
      { address: PUBLIC_IP, family: 4 },
      { address: '1.1.1.1', family: 4 },
    ],
    request: async (_url, address) => { requestedAddress = address; return { statusCode: 200 } },
  })

  await checker('https://status.example.org', 1_000)
  assert.deepEqual(requestedAddress, { address: PUBLIC_IP, family: 4 })

  const pinnedLookup = createPinnedLookup(requestedAddress)
  const callbackResult = await new Promise((resolve, reject) => {
    pinnedLookup('status.example.org', { all: true }, (error, records) => error ? reject(error) : resolve(records))
  })
  assert.deepEqual(callbackResult, [{ address: PUBLIC_IP, family: 4 }])
})

test('follows redirects only after re-resolving and validating each destination', async () => {
  const hosts = []
  const requestedUrls = []
  const checker = createHttpMonitorChecker({
    lookup: async (host) => { hosts.push(host); return [{ address: PUBLIC_IP, family: 4 }] },
    request: async (url) => {
      requestedUrls.push(url.href)
      return requestedUrls.length === 1
        ? { statusCode: 302, location: '/health' }
        : { statusCode: 200 }
    },
  })

  const result = await checker('https://status.example.org/start', 1_000)
  assert.equal(result.status, 'SUCCEEDED')
  assert.deepEqual(hosts, ['status.example.org', 'status.example.org'])
  assert.deepEqual(requestedUrls, ['https://status.example.org/start', 'https://status.example.org/health'])
})

test('blocks unsafe redirects and enforces the redirect limit', async () => {
  let requests = 0
  const unsafeRedirect = createHttpMonitorChecker({
    lookup: publicDns,
    request: async () => { requests += 1; return { statusCode: 302, location: 'http://127.0.0.1/' } },
  })
  const blocked = await unsafeRedirect('https://status.example.org', 1_000)
  assert.equal(blocked.failureCode, MonitorFailureCode.REDIRECT_BLOCKED)
  assert.equal(blocked.responseStatusCode, 302)
  assert.equal(requests, 1)

  requests = 0
  const looping = createHttpMonitorChecker({
    lookup: publicDns,
    maxRedirects: 1,
    request: async () => { requests += 1; return { statusCode: 302, location: '/again' } },
  })
  const limited = await looping('https://status.example.org', 1_000)
  assert.equal(limited.failureCode, MonitorFailureCode.REDIRECT_LIMIT)
  assert.equal(requests, 2)
})

test('blocks HTTPS downgrade redirects and allows exactly the configured redirect count', async () => {
  let requests = 0
  const downgrade = createHttpMonitorChecker({
    lookup: publicDns,
    request: async () => { requests += 1; return { statusCode: 301, location: 'http://status.example.org/' } },
  })
  const blocked = await downgrade('https://status.example.org', 1_000)
  assert.equal(blocked.failureCode, MonitorFailureCode.REDIRECT_BLOCKED)
  assert.equal(requests, 1)

  requests = 0
  const exactlyOne = createHttpMonitorChecker({
    lookup: publicDns,
    maxRedirects: 1,
    request: async () => { requests += 1; return requests === 1 ? { statusCode: 302, location: '/ok' } : { statusCode: 200 } },
  })
  assert.equal((await exactlyOne('https://status.example.org', 1_000)).status, 'SUCCEEDED')
  assert.equal(requests, 2)
})
