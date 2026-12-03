import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getProtectedRouteState } from '../src/components/auth/protectedRouteState.js'

test('protected application waits while session restoration is loading', () => {
  assert.equal(getProtectedRouteState({ loading: true, user: null, error: null }), 'restoring')
})

test('protected application shows retry state for a temporary restoration failure', () => {
  assert.equal(getProtectedRouteState({ loading: false, user: null, error: { status: 503 } }), 'unavailable')
})

test('protected application redirects only after the server confirms no valid session', () => {
  assert.equal(getProtectedRouteState({ loading: false, user: null, error: null }), 'unauthenticated')
})

test('a validated user remains authenticated while an unrelated restoration refresh is failing', () => {
  assert.equal(getProtectedRouteState({ loading: false, user: { id: 'user-1' }, error: { status: 503 } }), 'authenticated')
})
