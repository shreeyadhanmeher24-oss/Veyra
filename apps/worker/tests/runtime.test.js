import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { createRedisConnection } from '../src/redis/connection.js'
import { createWorkerRuntime } from '../src/runtime.js'

function makeRuntime(overrides = {}) {
  const events = []
  const callOrder = []
  const queuedNotifications = ['queued-notification']
  let notificationQueueFactoryCalls = 0
  let notificationWorkerFactoryCalls = 0
  let notificationDispatcherFactoryCalls = 0
  const connection = new EventEmitter()
  connection.status = 'wait'
  connection.connect = overrides.connect ?? (async () => { connection.status = 'ready' })
  connection.ping = overrides.ping ?? (async () => 'PONG')
  connection.quit = overrides.quit ?? (async () => { connection.status = 'end'; return 'OK' })
  connection.disconnect = overrides.disconnect ?? (() => { connection.status = 'end' })
  const prisma = {
    $connect: overrides.dbConnect ?? (async () => { callOrder.push('database-connect') }),
    $queryRaw: overrides.query ?? (async () => [{ '?column?': 1 }]),
    $disconnect: overrides.dbDisconnect ?? (async () => { callOrder.push('database-close') }),
  }
  const queue = new EventEmitter()
  queue.close = overrides.queueClose ?? (async () => { callOrder.push('queue-close') })
  const notificationQueue = new EventEmitter()
  notificationQueue.close = overrides.notificationQueueClose ?? (async () => { callOrder.push('notification-queue-close') })
  const worker = new EventEmitter()
  worker.close = overrides.workerClose ?? (async () => { callOrder.push('worker-close') })
  const notificationWorker = new EventEmitter()
  notificationWorker.close = overrides.notificationWorkerClose ?? (async () => { callOrder.push('notification-worker-close') })
  const ticks = []
  let clearedTimers = 0
  const logger = {
    info: (...args) => events.push(['info', ...args]),
    warn: (...args) => events.push(['warn', ...args]),
    error: (...args) => events.push(['error', ...args]),
  }
  const runtime = createWorkerRuntime({
    connection,
    prisma,
    queueFactory: () => queue,
    notificationQueueFactory: () => { notificationQueueFactoryCalls += 1; return notificationQueue },
    workerFactory: () => worker,
    notificationWorkerFactory: () => { notificationWorkerFactoryCalls += 1; return notificationWorker },
    reconcilerFactory: () => ({ reconcile: overrides.reconcile ?? (async () => { callOrder.push('reconcile') }) }),
    notificationDispatcherFactory: () => {
      notificationDispatcherFactoryCalls += 1
      return { dispatchQueued: overrides.dispatchQueued ?? (async () => { callOrder.push('notification-dispatch'); queuedNotifications.splice(0) }) }
    },
    emailDeliveryEnabled: overrides.emailDeliveryEnabled ?? true,
    reconcileIntervalMs: 30_000,
    notificationDispatchIntervalMs: 5_000,
    logger,
    setIntervalFn: (callback) => { ticks.push(callback); return { unref() {} } },
    clearIntervalFn: () => { clearedTimers += 1 },
  })
  return {
    runtime, connection, events, callOrder, notificationWorker, queuedNotifications,
    notificationFactoryCalls: () => [notificationQueueFactoryCalls, notificationWorkerFactoryCalls, notificationDispatcherFactoryCalls],
    tick: (index = 0) => ticks[index]?.(), timerWasCleared: () => clearedTimers === (overrides.emailDeliveryEnabled === false ? 1 : 2),
  }
}

test('worker connects dependencies, reconciles immediately and shuts resources down in order', async () => {
  const { runtime, connection, callOrder, timerWasCleared } = makeRuntime()
  await runtime.start()
  assert.equal(runtime.isStarted(), true)
  assert.deepEqual(callOrder, ['database-connect', 'reconcile', 'notification-dispatch'])

  await Promise.all([runtime.shutdown('SIGTERM'), runtime.shutdown('SIGINT')])
  assert.equal(runtime.isStarted(), false)
  assert.equal(timerWasCleared(), true)
  assert.deepEqual(callOrder.slice(-5), ['worker-close', 'notification-worker-close', 'queue-close', 'notification-queue-close', 'database-close'])
  assert.equal(connection.status, 'end')
  assert.equal(connection.listenerCount('error'), 0)
})

test('initial schedule reconciliation errors fail startup safely', async () => {
  const { runtime, events } = makeRuntime({
    reconcile: async () => { throw new Error('database unavailable') },
  })
  await assert.rejects(runtime.start(), /database unavailable/)
  assert.ok(events.some(([level, , message]) => level === 'error' && message === 'Monitor schedule reconciliation failed'))
  await runtime.shutdown('startup-failure')
})

test('Redis shutdown failure falls back to disconnect after other resources close', async () => {
  const order = []
  const { runtime, connection } = makeRuntime({
    quit: async () => { throw new Error('redis close failed') },
    disconnect: () => { order.push('redis-disconnect') },
    queueClose: async () => { order.push('queue-close') },
    notificationQueueClose: async () => { order.push('notification-queue-close') },
    workerClose: async () => { order.push('worker-close') },
    notificationWorkerClose: async () => { order.push('notification-worker-close') },
    dbDisconnect: async () => { order.push('database-close') },
  })

  await runtime.start()
  await runtime.shutdown('SIGTERM')
  assert.deepEqual(order, ['worker-close', 'notification-worker-close', 'queue-close', 'notification-queue-close', 'database-close', 'redis-disconnect'])
})

test('notification dispatch failures are isolated from monitor worker startup', async () => {
  const { runtime, events, callOrder } = makeRuntime({
    dispatchQueued: async () => { callOrder.push('notification-dispatch'); throw new Error('database unavailable') },
  })
  await runtime.start()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(runtime.isStarted(), true)
  assert.ok(callOrder.includes('reconcile'))
  assert.ok(events.some(([level, , message]) => level === 'error' && message === 'Notification outbox dispatch failed'))
  await runtime.shutdown('SIGTERM')
})

test('notification consumer is created once and closed before its delivery queue', async () => {
  const h = makeRuntime()
  await Promise.all([h.runtime.start(), h.runtime.start()])
  assert.equal(h.runtime.isStarted(), true)
  await h.runtime.shutdown()
  assert.ok(h.callOrder.indexOf('notification-worker-close') < h.callOrder.indexOf('notification-queue-close'))
  assert.equal(h.notificationWorker.listenerCount('error'), 0)
})

test('worker starts monitor scheduling without Resend, leaves outbox queued, and shuts down cleanly', async () => {
  const h = makeRuntime({ emailDeliveryEnabled: false })
  await h.runtime.start()

  assert.equal(h.runtime.isStarted(), true)
  assert.ok(h.callOrder.includes('reconcile'))
  assert.equal(h.callOrder.includes('notification-dispatch'), false)
  assert.deepEqual(h.notificationFactoryCalls(), [0, 0, 0])
  assert.deepEqual(h.queuedNotifications, ['queued-notification'])
  assert.ok(h.events.some(([level, message]) => level === 'warn'
    && message === 'Email delivery is disabled because Resend configuration is missing or incomplete'))

  await h.runtime.shutdown('SIGTERM')
  assert.equal(h.runtime.isStarted(), false)
  assert.equal(h.timerWasCleared(), true)
  assert.ok(h.callOrder.includes('worker-close'))
  assert.equal(h.callOrder.includes('notification-worker-close'), false)
  assert.equal(h.callOrder.includes('notification-queue-close'), false)
})

test('worker starts notification delivery with Resend configured and shuts it down cleanly', async () => {
  const h = makeRuntime({ emailDeliveryEnabled: true })
  await h.runtime.start()

  assert.equal(h.runtime.isStarted(), true)
  assert.deepEqual(h.notificationFactoryCalls(), [1, 1, 1])
  assert.ok(h.callOrder.includes('notification-dispatch'))
  assert.equal(h.queuedNotifications.length, 0)

  await h.runtime.shutdown('SIGTERM')
  assert.equal(h.runtime.isStarted(), false)
  assert.equal(h.timerWasCleared(), true)
  assert.ok(h.callOrder.indexOf('notification-worker-close') < h.callOrder.indexOf('notification-queue-close'))
})

test('worker startup errors propagate to the entry point', async () => {
  const expected = new Error('connection failed')
  const { runtime } = makeRuntime({ connect: async () => { throw expected } })
  await assert.rejects(runtime.start(), (error) => error === expected)
})

test('Redis connection is lazy and uses BullMQ-compatible retry settings', () => {
  const connection = createRedisConnection('redis://127.0.0.1:6379')
  try {
    assert.equal(connection.status, 'wait')
    assert.equal(connection.options.lazyConnect, true)
    assert.equal(connection.options.maxRetriesPerRequest, null)
  } finally {
    connection.disconnect()
  }
})
