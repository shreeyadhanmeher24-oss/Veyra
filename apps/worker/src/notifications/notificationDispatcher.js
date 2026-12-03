export const NOTIFICATION_QUEUE_NAME = 'veyra-notification-delivery'
export const NOTIFICATION_DELIVERY_JOB_NAME = 'notification.deliver'
export const NOTIFICATION_DISPATCH_BATCH_SIZE = 100
export const NOTIFICATION_DELIVERY_ATTEMPTS = 5
export const NOTIFICATION_DELIVERY_BACKOFF_MS = 1_000

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ALLOWED_EVENT_TYPES = new Set(['INCIDENT_OPENED', 'INCIDENT_ACKNOWLEDGED', 'INCIDENT_RESOLVED'])

function dispatchFailureCode(notification) {
  if (notification?.status !== 'QUEUED') return 'INVALID_NOTIFICATION_STATUS'
  if (!ALLOWED_EVENT_TYPES.has(notification.eventType)) return 'UNSUPPORTED_NOTIFICATION_EVENT'
  if (notification.workspaceId !== notification.incident?.workspaceId
    || notification.workspaceId !== notification.alertChannel?.workspaceId) return 'WORKSPACE_MISMATCH'
  if (notification.alertChannel?.type !== 'EMAIL') return 'INVALID_CHANNEL_TYPE'
  if (notification.alertChannel?.enabled !== true) return 'CHANNEL_DISABLED'
  if (!UUID_PATTERN.test(notification?.id ?? '')) return 'INVALID_NOTIFICATION_ID'
  return null
}

export function createNotificationDispatcher({ prisma, queue, logger, batchSize = NOTIFICATION_DISPATCH_BATCH_SIZE }) {
  let offset = 0
  return {
    async dispatchQueued() {
      let notifications
      try {
        notifications = await prisma.notification.findMany({
          where: { status: 'QUEUED' },
          select: {
            id: true,
            workspaceId: true,
            status: true,
            eventType: true,
            incident: { select: { workspaceId: true } },
            alertChannel: { select: { workspaceId: true, type: true, enabled: true } },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          skip: offset,
          take: batchSize,
        })
      } catch (error) {
        logger.error({ errorName: error?.name, errorCode: error?.code }, 'Notification outbox query failed')
        return { queried: 0, enqueued: 0, skipped: 0, errors: 1 }
      }

      // QUEUED remains the durable outbox state until a delivery worker confirms
      // provider acceptance. Advance through queued pages so an undispatched
      // backlog larger than one batch is not starved by its oldest rows.
      offset = notifications.length < batchSize ? 0 : offset + notifications.length

      let enqueued = 0
      let skipped = 0
      let errors = 0
      for (const notification of notifications) {
        const invalidReason = dispatchFailureCode(notification)
        if (invalidReason) {
          skipped += 1
          if (UUID_PATTERN.test(notification?.id ?? '')) {
            try {
              await prisma.notification.updateMany({
                where: { id: notification.id, status: 'QUEUED' },
                data: { status: 'FAILED', failureCode: invalidReason },
              })
            } catch (error) {
              errors += 1
              logger.error({ notificationId: notification.id, errorName: error?.name, errorCode: error?.code }, 'Invalid notification could not be marked failed')
              continue
            }
          }
          logger.warn({ notificationId: notification?.id, failureCode: invalidReason }, 'Invalid notification marked failed')
          continue
        }

        try {
          await queue.add(NOTIFICATION_DELIVERY_JOB_NAME, { notificationId: notification.id }, {
            jobId: notification.id,
            removeOnComplete: false,
            // Failed terminal jobs must be removed so a still-QUEUED outbox row
            // can be dispatched again if persisting FAILED also failed.
            removeOnFail: true,
            attempts: NOTIFICATION_DELIVERY_ATTEMPTS,
            backoff: { type: 'exponential', delay: NOTIFICATION_DELIVERY_BACKOFF_MS },
          })
          enqueued += 1
        } catch (error) {
          errors += 1
          logger.error({ notificationId: notification.id, errorName: error?.name, errorCode: error?.code }, 'Notification enqueue failed')
        }
      }

      logger.info({ queried: notifications.length, enqueued, skipped, errors }, 'Notification outbox dispatch completed')
      return { queried: notifications.length, enqueued, skipped, errors }
    },
  }
}
