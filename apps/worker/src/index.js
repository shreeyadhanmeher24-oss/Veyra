import { Queue, Worker } from 'bullmq'
import { hasResendConfiguration, workerEnv } from './config/env.js'
import { logger } from './config/logger.js'
import { disconnectDatabase, getPrismaClient } from './db/prisma.js'
import { createRedisConnection } from './redis/connection.js'
import { createWorkerRuntime } from './runtime.js'
import { createHttpMonitorChecker } from './monitoring/httpMonitorChecker.js'
import { createMonitorCheckProcessor } from './monitoring/monitorCheckProcessor.js'
import { createNotificationDispatcher, NOTIFICATION_QUEUE_NAME } from './notifications/notificationDispatcher.js'
import { createNotificationDeliveryProcessor } from './notifications/notificationDeliveryProcessor.js'
import { createResendEmailProvider } from './notifications/resendEmailProvider.js'
import {
  createMonitorScheduleReconciler,
  MONITOR_QUEUE_NAME,
} from './scheduling/monitorScheduleReconciler.js'

async function main() {
  const connection = createRedisConnection(workerEnv.REDIS_URL)
  const checker = createHttpMonitorChecker()
  let queue
  let notificationQueue
  let runtime
  let shutdownPromise

  async function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise

    const forceExit = setTimeout(() => {
      logger.error('Worker shutdown timed out')
      connection.disconnect()
      process.exit(1)
    }, workerEnv.WORKER_SHUTDOWN_TIMEOUT_MS)
    forceExit.unref()

    shutdownPromise = (async () => {
      if (runtime) {
        await runtime.shutdown(signal)
      } else {
        try { await queue?.close() } catch { /* continue closing remaining resources */ }
        try { await notificationQueue?.close() } catch { /* continue closing remaining resources */ }
        try { await disconnectDatabase() } catch { /* continue closing Redis */ }
        if (connection.status !== 'end') {
          try { await connection.quit() } catch { connection.disconnect() }
        }
      }
    })().finally(() => clearTimeout(forceExit))

    return shutdownPromise
  }

  process.once('SIGINT', () => void shutdown('SIGINT'))
  process.once('SIGTERM', () => void shutdown('SIGTERM'))

  try {
    const emailDeliveryEnabled = hasResendConfiguration(workerEnv)
    const emailProvider = emailDeliveryEnabled
      ? createResendEmailProvider({ apiKey: workerEnv.RESEND_API_KEY, from: workerEnv.EMAIL_FROM })
      : undefined
    const prisma = await getPrismaClient()
    runtime = createWorkerRuntime({
      connection,
      prisma,
      emailDeliveryEnabled,
      queueFactory: (redisConnection) => {
        queue = new Queue(MONITOR_QUEUE_NAME, { connection: redisConnection })
        return queue
      },
      notificationQueueFactory: emailDeliveryEnabled ? (redisConnection) => {
        notificationQueue = new Queue(NOTIFICATION_QUEUE_NAME, { connection: redisConnection })
        return notificationQueue
      } : undefined,
      workerFactory: (redisConnection) => new Worker(
        MONITOR_QUEUE_NAME,
        createMonitorCheckProcessor({ prisma, redis: redisConnection, checker, logger }),
        { connection: redisConnection, concurrency: workerEnv.WORKER_CONCURRENCY },
      ),
      notificationWorkerFactory: emailDeliveryEnabled ? (redisConnection) => new Worker(
        NOTIFICATION_QUEUE_NAME,
        createNotificationDeliveryProcessor({
          prisma,
          redis: redisConnection,
          provider: emailProvider,
          emailFrom: workerEnv.EMAIL_FROM,
          appBaseUrl: workerEnv.APP_BASE_URL,
          logger,
        }),
        { connection: redisConnection, concurrency: workerEnv.NOTIFICATION_DELIVERY_CONCURRENCY },
      ) : undefined,
      reconcilerFactory: createMonitorScheduleReconciler,
      notificationDispatcherFactory: emailDeliveryEnabled ? createNotificationDispatcher : undefined,
      reconcileIntervalMs: workerEnv.WORKER_RECONCILE_INTERVAL_MS,
      notificationDispatchIntervalMs: workerEnv.NOTIFICATION_DISPATCH_INTERVAL_MS,
      logger,
    })
    await runtime.start()
  } catch (error) {
    logger.error({ errorName: error?.name, errorCode: error?.code }, 'VEYRA worker startup failed')
    process.exitCode = 1
    await shutdown('startup-failure')
  }
}

await main()
