import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getAuthErrorFeedback } from '../src/components/auth/authFeedback.js'

test('incorrect credentials keep the generic sign-in response and do not offer retry', () => {
  assert.deepEqual(getAuthErrorFeedback({ status: 401, code: 'INVALID_CREDENTIALS' }), {
    message: 'Email or password is incorrect.',
    retryable: false,
    retryMode: null,
  })
})

test('temporary service and network failures provide a manual sign-in retry state', () => {
  for (const error of [{ status: 503, code: 'DATABASE_UNAVAILABLE' }, new TypeError('fetch failed')]) {
    const feedback = getAuthErrorFeedback(error)
    assert.match(feedback.message, /temporarily unavailable/)
    assert.equal(feedback.retryable, true)
    assert.equal(feedback.retryMode, 'login')
  }
})

test('account creation errors do not offer a retry that could duplicate a mutation', () => {
  const feedback = getAuthErrorFeedback({ status: 503 }, { isSignup: true })
  assert.match(feedback.message, /temporarily unavailable/)
  assert.equal(feedback.retryable, false)
  assert.equal(feedback.retryMode, null)
})

test('a completed login with failed workspace restoration retries with GET instead of another login POST', () => {
  const feedback = getAuthErrorFeedback({ status: 503, authSessionCreated: true })
  assert.match(feedback.message, /Sign-in succeeded/)
  assert.equal(feedback.retryable, true)
  assert.equal(feedback.retryMode, 'restore-session')
})

test('initial session restoration failures offer a GET retry rather than treating the cookie as invalid', () => {
  const feedback = getAuthErrorFeedback({ status: 503 }, { isSessionRestore: true })
  assert.match(feedback.message, /temporarily unavailable/)
  assert.equal(feedback.retryable, true)
  assert.equal(feedback.retryMode, 'restore-session')
})

test('validation errors remain field-specific and unexpected errors stay generic', () => {
  assert.deepEqual(getAuthErrorFeedback({ status: 400, details: [{ path: 'email', message: 'Invalid email' }] }), {
    message: 'email: Invalid email',
    retryable: false,
    retryMode: null,
  })
  assert.deepEqual(getAuthErrorFeedback({ status: 500, message: 'Sign-in failed.' }), {
    message: 'Sign-in failed.',
    retryable: false,
    retryMode: null,
  })
})
