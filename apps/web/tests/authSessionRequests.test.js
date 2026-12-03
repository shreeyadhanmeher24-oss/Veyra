import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSingleFlightRequest, loginAndRestoreSession } from '../src/components/auth/sessionRequests.js'

test('simultaneous session restoration requests share one in-flight auth/me request', async () => {
  let calls = 0
  let release
  const request = createSingleFlightRequest(() => {
    calls += 1
    if (calls > 1) return Promise.resolve({ user: { id: 'user-1' } })
    return new Promise((resolve) => { release = resolve })
  })

  const first = request()
  const second = request()
  assert.equal(calls, 0)
  await Promise.resolve()
  assert.equal(calls, 1)
  release({ user: { id: 'user-1' } })
  assert.deepEqual(await Promise.all([first, second]), [
    { user: { id: 'user-1' } },
    { user: { id: 'user-1' } },
  ])
  await request()
  assert.equal(calls, 2)
})

test('a post-login restoration retry does not repeat the login POST', async () => {
  const calls = []
  let restoreAttempts = 0
  const request = async (...args) => {
    calls.push(args)
    return { ok: true }
  }
  const restoreSession = async () => {
    restoreAttempts += 1
    if (restoreAttempts === 1) throw Object.assign(new Error('temporarily unavailable'), { status: 503 })
    return { user: { id: 'user-1' } }
  }

  await assert.rejects(
    loginAndRestoreSession(request, restoreSession, { email: 'ada@example.com', password: 'in-memory-only' }),
    (error) => error.status === 503 && error.authSessionCreated === true,
  )
  const identity = await restoreSession()

  assert.equal(identity.user.id, 'user-1')
  assert.deepEqual(calls, [['auth/login', { method: 'POST', body: { email: 'ada@example.com', password: 'in-memory-only' } }]])
  assert.equal(restoreAttempts, 2)
})
