import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.REDIS_URL ??= 'redis://127.0.0.1:6379'
process.env.DATABASE_URL ??= 'postgresql://user:password@localhost:5432/veyra'
const { parseWorkerEnv, hasResendConfiguration } = await import('../src/config/env.js')

test('worker environment accepts service URLs and applies safe defaults', () => {
  assert.deepEqual(parseWorkerEnv({
    REDIS_URL: 'rediss://redis.example.test:6380',
    DATABASE_URL: 'postgresql://user:password@db.example.test:5432/veyra',
    WORKER_CONCURRENCY: undefined,
    WORKER_SHUTDOWN_TIMEOUT_MS: undefined,
  }), {
    NODE_ENV: 'development',
    REDIS_URL: 'rediss://redis.example.test:6380',
    DATABASE_URL: 'postgresql://user:password@db.example.test:5432/veyra',
    WORKER_RECONCILE_INTERVAL_MS: 30_000,
    NOTIFICATION_DISPATCH_INTERVAL_MS: 5_000,
    WORKER_CONCURRENCY: 10,
    NOTIFICATION_DELIVERY_CONCURRENCY: 5,
    WORKER_SHUTDOWN_TIMEOUT_MS: 320_000,
  })
})

test('worker environment rejects missing or invalid service URLs without echoing values', () => {
  assert.throws(() => parseWorkerEnv({}), /REDIS_URL.*DATABASE_URL/)
  assert.throws(() => parseWorkerEnv({ REDIS_URL: 'https://example.test', DATABASE_URL: 'postgres://localhost/db' }), /REDIS_URL/)
  assert.throws(() => parseWorkerEnv({ REDIS_URL: 'redis://localhost', DATABASE_URL: 'https://example.test' }), /DATABASE_URL/)
})

test('worker environment rejects unsupported node environments', () => {
  assert.throws(() => parseWorkerEnv({ REDIS_URL: 'redis://localhost', DATABASE_URL: 'postgres://localhost/db', NODE_ENV: 'staging' }), /NODE_ENV/)
})

test('missing or blank Resend fields are treated as unconfigured', () => {
  const base = { REDIS_URL: 'redis://localhost', DATABASE_URL: 'postgres://localhost/db' }
  const absent = parseWorkerEnv(base)
  const blank = parseWorkerEnv({ ...base, RESEND_API_KEY: '  ', EMAIL_FROM: '' })
  const partial = parseWorkerEnv({ ...base, RESEND_API_KEY: 'configured-key' })

  assert.equal(absent.RESEND_API_KEY, undefined)
  assert.equal(blank.RESEND_API_KEY, undefined)
  assert.equal(blank.EMAIL_FROM, undefined)
  assert.equal(hasResendConfiguration(absent), false)
  assert.equal(hasResendConfiguration(blank), false)
  assert.equal(hasResendConfiguration(partial), false)
  assert.equal(hasResendConfiguration({ RESEND_API_KEY: 'key', EMAIL_FROM: 'alerts@example.test' }), true)
})
