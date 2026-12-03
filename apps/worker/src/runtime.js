export function createWorkerRuntime({
  connection,
  prisma,
  queueFactory,
  notificationQueueFactory,
  workerFactory,
  notificationWorkerFactory,
  reconcilerFactory,
  notificationDispatcherFactory,
  emailDeliveryEnabled = true,
  reconcileIntervalMs,
  notificationDispatchIntervalMs,
  logger,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  let started = false
  let startPromise
  let shutdownPromise
  let queue
  let notificationQueue
  let worker
  let notificationWorker
  let reconciler
  let notificationDispatcher
  let interval
  let notificationInterval
  let currentReconciliation
  let currentNotificationDispatch

  function onConnectionError(error) {
    logger.error({
      errorName: error?.name,
      errorCode: error?.code,
    }, 'Worker Redis connection error')
  }

  function onQueueError(error) {
    logger.error({ errorName: error?.name, errorCode: error?.code }, 'Worker schedule queue error')
  }

  function onNotificationQueueError(error) {
    logger.error({ errorName: error?.name, errorCode: error?.code }, 'Notification delivery queue error')
  }

  function onWorkerError(error) {
    logger.error({ errorName: error?.name, errorCode: error?.code }, 'Monitor job worker error')
  }

  function onNotificationWorkerError(error) {
    logger.error({ errorName: error?.name, errorCode: error?.code }, 'Notification delivery worker error')
  }

  function onNotificationJobFailed(job, error) {
    logger.error({
      jobId: job?.id,
      notificationId: job?.data?.notificationId,
      errorName: error?.name,
      errorCode: error?.code,
    }, 'Notification delivery job failed')
  }

  function onJobFailed(job, error) {
    logger.error({
      jobId: job?.id,
      monitorId: job?.data?.monitorId,
      errorName: error?.name,
      errorCode: error?.code,
    }, 'Monitor check job failed')
  }

  async function runReconciliation({ failStartup = false } = {}) {
    if (currentReconciliation) return currentReconciliation

    currentReconciliation = reconciler.reconcile().catch((error) => {
      logger.error({ errorName: error?.name, errorCode: error?.code }, 'Monitor schedule reconciliation failed')
      if (failStartup) throw error
    }).finally(() => {
      currentReconciliation = undefined
    })
    return currentReconciliation
  }

  async function runNotificationDispatch() {
    if (currentNotificationDispatch) return currentNotificationDispatch

    currentNotificationDispatch = notificationDispatcher.dispatchQueued().catch((error) => {
      logger.error({ errorName: error?.name, errorCode: error?.code }, 'Notification outbox dispatch failed')
    }).finally(() => {
      currentNotificationDispatch = undefined
    })
    return currentNotificationDispatch
  }

  async function closeResource(name, close) {
    try {
      await close()
    } catch (error) {
      logger.error({ resource: name, errorName: error?.name, errorCode: error?.code }, 'Worker resource shutdown failed')
    }
  }

  async function startRuntime() {
    if (!emailDeliveryEnabled) {
      logger.warn('Email delivery is disabled because Resend configuration is missing or incomplete')
    }
    connection.on('error', onConnectionError)
    if (connection.status === 'wait') await connection.connect()
    await connection.ping()
    await prisma.$connect()
    await prisma.$queryRaw`SELECT 1`

    queue = queueFactory(connection)
    queue.on('error', onQueueError)
    worker = workerFactory(connection, queue)
    worker.on('error', onWorkerError)
    worker.on('failed', onJobFailed)
    if (emailDeliveryEnabled && notificationWorkerFactory) {
      notificationWorker = notificationWorkerFactory(connection, queue)
      notificationWorker.on('error', onNotificationWorkerError)
      notificationWorker.on('failed', onNotificationJobFailed)
    }
    reconciler = reconcilerFactory({ prisma, queue, logger })
    await runReconciliation({ failStartup: true })

    if (emailDeliveryEnabled) {
      notificationQueue = notificationQueueFactory(connection)
      notificationQueue.on('error', onNotificationQueueError)
      notificationDispatcher = notificationDispatcherFactory({ prisma, queue: notificationQueue, logger })
    }

    interval = setIntervalFn(() => { void runReconciliation() }, reconcileIntervalMs)
    interval?.unref?.()
    if (emailDeliveryEnabled) {
      void runNotificationDispatch()
      notificationInterval = setIntervalFn(() => { void runNotificationDispatch() }, notificationDispatchIntervalMs)
      notificationInterval?.unref?.()
    }
    started = true
    logger.info('VEYRA worker runtime connected to Redis and PostgreSQL')
  }

  function start() {
    if (startPromise) return startPromise
    startPromise = startRuntime()
    return startPromise
  }

  function shutdown(signal = 'unknown') {
    if (shutdownPromise) return shutdownPromise

    shutdownPromise = (async () => {
      logger.info({ signal }, 'VEYRA worker shutdown requested')
      if (interval) clearIntervalFn(interval)
      if (notificationInterval) clearIntervalFn(notificationInterval)
      if (currentReconciliation) await currentReconciliation.catch(() => {})
      if (currentNotificationDispatch) await currentNotificationDispatch.catch(() => {})
      if (worker) {
        await closeResource('bullmq-worker', () => worker.close())
        worker.removeListener('error', onWorkerError)
        worker.removeListener('failed', onJobFailed)
      }
      if (notificationWorker) {
        await closeResource('notification-worker', () => notificationWorker.close())
        notificationWorker.removeListener('error', onNotificationWorkerError)
        notificationWorker.removeListener('failed', onNotificationJobFailed)
      }
      if (queue) {
        await closeResource('queue', () => queue.close())
        queue.removeListener('error', onQueueError)
      }
      if (notificationQueue) {
        await closeResource('notification-queue', () => notificationQueue.close())
        notificationQueue.removeListener('error', onNotificationQueueError)
      }
      await closeResource('database', () => prisma.$disconnect())
      if (connection.status !== 'end') {
        try {
          await connection.quit()
        } catch (error) {
          logger.error({ resource: 'redis', errorName: error?.name, errorCode: error?.code }, 'Worker resource shutdown failed')
          connection.disconnect()
        }
      }
      connection.removeListener('error', onConnectionError)
      started = false
      logger.info('VEYRA worker Redis connection closed')
    })().catch((error) => {
      logger.error({ errorName: error?.name, errorCode: error?.code }, 'Worker Redis shutdown failed')
      connection.disconnect()
      started = false
    })

    return shutdownPromise
  }

  return {
    start,
    shutdown,
    isStarted: () => started,
  }
}
