import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createMonitorScheduleReconciler,
  MONITOR_CHECK_JOB_NAME,
  MONITOR_CHECK_ATTEMPTS,
  MONITOR_CHECK_BACKOFF_MS,
  MONITOR_SCHEDULER_PREFIX,
  monitorSchedulerId,
} from '../src/scheduling/monitorScheduleReconciler.js'

function makeHarness(activeMonitors = []) {
  const schedules = new Map()
  const calls = { upsert: [], remove: [] }
  const prisma = { monitor: { findMany: async () => activeMonitors } }
  const queue = {
    async upsertJobScheduler(id, repeat, job) {
      calls.upsert.push({ id, repeat, job })
      schedules.set(id, { key: id, every: repeat.every, name: job.name, template: { data: job.data, opts: job.opts }, repeat, job })
    },
    async getJobSchedulers() { return [...schedules.values()] },
    async removeJobScheduler(id) {
      calls.remove.push(id)
      return schedules.delete(id)
    },
  }
  const logger = { info() {} }
  return { reconciler: createMonitorScheduleReconciler({ prisma, queue, logger }), schedules, calls, prisma, queue }
}

test('creates a recurring scheduler for each active monitor using its configured interval', async () => {
  const { reconciler, calls } = makeHarness([
    { id: 'monitor-a', checkIntervalSeconds: 30 },
    { id: 'monitor-b', checkIntervalSeconds: 120 },
  ])

  const result = await reconciler.reconcile()

  assert.deepEqual(result, { activeCount: 2, removedCount: 0 })
  assert.deepEqual(calls.upsert.map(({ id }) => id), [monitorSchedulerId('monitor-a'), monitorSchedulerId('monitor-b')])
  assert.deepEqual(calls.upsert.map(({ repeat }) => repeat.every), [30_000, 120_000])
  assert.equal(calls.upsert[0].job.name, MONITOR_CHECK_JOB_NAME)
  assert.deepEqual(calls.upsert[0].job.data, { monitorId: 'monitor-a' })
  assert.deepEqual(calls.upsert[0].job.opts, {
    attempts: MONITOR_CHECK_ATTEMPTS,
    backoff: { type: 'exponential', delay: MONITOR_CHECK_BACKOFF_MS },
  })
})

test('repeat reconciliation updates the same scheduler identifier without duplicates', async () => {
  const { reconciler, schedules, calls, prisma } = makeHarness([{ id: 'monitor-a', checkIntervalSeconds: 30 }])

  await reconciler.reconcile()
  await reconciler.reconcile()
  assert.equal(calls.upsert.length, 1)

  prisma.monitor.findMany = async () => [{ id: 'monitor-a', checkIntervalSeconds: 60 }]
  await reconciler.reconcile()

  assert.equal(schedules.size, 1)
  assert.equal(calls.upsert[0].id, calls.upsert[1].id)
  assert.equal(schedules.get(monitorSchedulerId('monitor-a')).repeat.every, 60_000)
})

test('removes schedules for paused or deleted monitors but leaves unrelated queue schedules intact', async () => {
  const { reconciler, schedules, calls } = makeHarness([{ id: 'active', checkIntervalSeconds: 30 }])
  schedules.set(`${MONITOR_SCHEDULER_PREFIX}paused`, { key: `${MONITOR_SCHEDULER_PREFIX}paused` })
  schedules.set(`${MONITOR_SCHEDULER_PREFIX}deleted`, { key: `${MONITOR_SCHEDULER_PREFIX}deleted` })
  schedules.set('unrelated:job', { key: 'unrelated:job' })

  const result = await reconciler.reconcile()

  assert.deepEqual(result, { activeCount: 1, removedCount: 2 })
  assert.deepEqual(calls.remove.sort(), [`${MONITOR_SCHEDULER_PREFIX}deleted`, `${MONITOR_SCHEDULER_PREFIX}paused`])
  assert.equal(schedules.has('unrelated:job'), true)
})

test('database failure leaves Redis schedules unchanged', async () => {
  const { reconciler, schedules, calls, prisma } = makeHarness([])
  const existing = `${MONITOR_SCHEDULER_PREFIX}existing`
  schedules.set(existing, { key: existing })
  prisma.monitor.findMany = async () => { throw new Error('database unavailable') }

  await assert.rejects(reconciler.reconcile(), /database unavailable/)
  assert.deepEqual(calls.upsert, [])
  assert.deepEqual(calls.remove, [])
  assert.equal(schedules.has(existing), true)
})

test('Redis scheduling failure rejects reconciliation before obsolete schedules are removed', async () => {
  const { reconciler, schedules, calls, queue } = makeHarness([{ id: 'active', checkIntervalSeconds: 30 }])
  const obsolete = `${MONITOR_SCHEDULER_PREFIX}obsolete`
  schedules.set(obsolete, { key: obsolete })
  queue.upsertJobScheduler = async () => { throw new Error('redis unavailable') }

  await assert.rejects(reconciler.reconcile(), /redis unavailable/)
  assert.deepEqual(calls.remove, [])
  assert.equal(schedules.has(obsolete), true)
})
