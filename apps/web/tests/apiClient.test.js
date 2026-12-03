import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiClientError, apiRequest } from '../src/lib/apiClient.js'

test('auth/me fetch includes cookies and bypasses browser caching', async () => {
  const originalFetch = globalThis.fetch
  let call
  globalThis.fetch = async (url, options) => {
    call = { url, options }
    return new Response(JSON.stringify({ user: { id: 'user-1' }, session: {}, workspaces: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const identity = await apiRequest('auth/me')
    assert.equal(identity.user.id, 'user-1')
    assert.equal(call.options.credentials, 'include')
    assert.equal(call.options.cache, 'no-store')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('unexpected auth/me 304 is retryable and is never parsed as an authenticated identity', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => ({ status: 304, ok: false, json: async () => { throw new Error('body unavailable') } })
  try {
    await assert.rejects(apiRequest('auth/me'), (error) => (
      error instanceof ApiClientError
      && error.status === 503
      && error.code === 'SESSION_RESTORATION_UNAVAILABLE'
    ))
  } finally {
    globalThis.fetch = originalFetch
  }
})
