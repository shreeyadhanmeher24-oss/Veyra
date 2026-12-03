import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkDatabaseConnection } from '../src/db/prisma.js'
import { DATABASE_RETRY_DELAYS_MS, withTransientDatabaseRetry } from '../src/db/databaseRetry.js'
import { isDatabaseUnavailableError, isTransientDatabaseError } from '../src/db/databaseErrors.js'
import { ApiError } from '../src/utils/ApiError.js'

test('classifies connection failures separately from credentials and unrelated errors', () => {
  assert.equal(isTransientDatabaseError(Object.assign(new Error(), { code: 'ECONNRESET' })), true)
  assert.equal(isTransientDatabaseError(Object.assign(new Error(), { code: 'P1001' })), true)
  assert.equal(isTransientDatabaseError({ cause: { code: '57P03' } }), true)
  assert.equal(isTransientDatabaseError(Object.assign(new Error(), { code: 'EACCES' })), false)
  assert.equal(isDatabaseUnavailableError(Object.assign(new Error(), { code: 'EACCES' })), true)
  assert.equal(isTransientDatabaseError(Object.assign(new Error(), { code: 'P1000' })), false)
  assert.equal(isTransientDatabaseError(new ApiError(401, 'INVALID_CREDENTIALS', 'Nope')), false)
  assert.equal(isTransientDatabaseError(new Error('unrelated programming error')), false)
})

test('retries a recognized transient error with the bounded configured backoff', async () => {
  const delays = []
  let attempts = 0
  const value = await withTransientDatabaseRetry(async () => {
    attempts += 1
    if (attempts < 3) throw Object.assign(new Error('connection reset'), { code: 'ECONNRESET' })
    return 'ready'
  }, { sleep: async (milliseconds) => delays.push(milliseconds) })

  assert.equal(value, 'ready')
  assert.equal(attempts, 3)
  assert.deepEqual(delays, [...DATABASE_RETRY_DELAYS_MS])
})

test('stops after the initial attempt plus two retries for persistent outages', async () => {
  const delays = []
  let attempts = 0
  const expected = Object.assign(new Error('still unavailable'), { code: 'P1002' })
  await assert.rejects(withTransientDatabaseRetry(async () => {
    attempts += 1
    throw expected
  }, { sleep: async (milliseconds) => delays.push(milliseconds) }), (error) => error === expected)

  assert.equal(attempts, 3)
  assert.deepEqual(delays, [50, 150])
})

test('does not retry invalid credentials, authorization, or unrelated database failures', async () => {
  for (const expected of [
    new ApiError(401, 'INVALID_CREDENTIALS', 'Nope'),
    Object.assign(new Error('database auth failed'), { code: 'P1000' }),
    Object.assign(new Error('constraint violation'), { code: 'P2002' }),
  ]) {
    let attempts = 0
    await assert.rejects(withTransientDatabaseRetry(async () => {
      attempts += 1
      throw expected
    }, { sleep: async () => assert.fail('unexpected retry') }), (error) => error === expected)
    assert.equal(attempts, 1)
  }
})

test('readiness reports a persistent outage, then recovers using the same client', async () => {
  let unavailable = true
  let queryCount = 0
  const client = {
    async $queryRaw() {
      queryCount += 1
      if (unavailable) throw Object.assign(new Error('temporary connection reset'), { code: 'ECONNRESET' })
      return [{ '?column?': 1 }]
    },
  }
  const getClient = async () => client

  assert.deepEqual(await checkDatabaseConnection(getClient, {
    isConfigured: () => true,
    retryOptions: { sleep: async () => {} },
  }), { status: 'unavailable' })
  assert.equal(queryCount, 3)
  unavailable = false
  assert.deepEqual(await checkDatabaseConnection(getClient, {
    isConfigured: () => true,
    retryOptions: { sleep: async () => {} },
  }), { status: 'ready' })
  assert.equal(queryCount, 4)
})
