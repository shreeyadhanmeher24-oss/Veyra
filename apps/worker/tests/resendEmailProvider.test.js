import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createResendEmailProvider, EmailDeliveryError } from '../src/notifications/resendEmailProvider.js'

function response(status, body = {}) {
  return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body }
}

test('Resend provider sends authenticated message with stable idempotency key', async () => {
  let request
  const provider = createResendEmailProvider({ apiKey: 'test-key', from: 'alerts@example.test', fetchImpl: async (...args) => { request = args; return response(200) } })
  assert.deepEqual(await provider.send({ to: ['ops@example.test'], subject: 'Subject', html: '<p>Hi</p>', text: 'Hi' }, { idempotencyKey: 'stable-key' }), { accepted: true })
  assert.equal(request[0], 'https://api.resend.com/emails')
  assert.equal(request[1].headers.Authorization, 'Bearer test-key')
  assert.equal(request[1].headers['Idempotency-Key'], 'stable-key')
  assert.deepEqual(JSON.parse(request[1].body), { from: 'alerts@example.test', to: ['ops@example.test'], subject: 'Subject', html: '<p>Hi</p>', text: 'Hi' })
})

test('provider configuration is validated without making a request', () => {
  assert.throws(() => createResendEmailProvider({ apiKey: '', from: 'alerts@example.test' }), /RESEND_API_KEY/)
  assert.throws(() => createResendEmailProvider({ apiKey: 'key', from: 'bad\nfrom' }), /EMAIL_FROM/)
})

test('provider classifies permanent, transient, concurrent-idempotency and network errors', async () => {
  for (const [status, retryable] of [[400, false], [429, true], [503, true]]) {
    const provider = createResendEmailProvider({ apiKey: 'key', from: 'alerts@example.test', fetchImpl: async () => response(status) })
    await assert.rejects(provider.send({}, { idempotencyKey: 'key' }), (error) => error instanceof EmailDeliveryError && error.retryable === retryable)
  }
  const concurrent = createResendEmailProvider({ apiKey: 'key', from: 'alerts@example.test', fetchImpl: async () => response(409, { name: 'concurrent_idempotent_requests' }) })
  await assert.rejects(concurrent.send({}, { idempotencyKey: 'key' }), (error) => error.retryable)
  const invalidKey = createResendEmailProvider({ apiKey: 'key', from: 'alerts@example.test', fetchImpl: async () => response(200) })
  await assert.rejects(invalidKey.send({}, { idempotencyKey: '' }), (error) => !error.retryable)
  const network = createResendEmailProvider({ apiKey: 'key', from: 'alerts@example.test', fetchImpl: async () => { throw new Error('private') } })
  await assert.rejects(network.send({}, { idempotencyKey: 'key' }), (error) => error.retryable && error.failureCode === 'EMAIL_PROVIDER_NETWORK_ERROR')
})
