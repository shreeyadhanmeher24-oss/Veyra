import { randomBytes } from 'node:crypto'
import { EmailDeliveryError } from './resendEmailProvider.js'
import { buildIncidentEmail, eventTypeForIncidentEvent, validateEmailChannelConfiguration } from './incidentEmail.js'

export const NOTIFICATION_DELIVERY_ATTEMPTS = 5
export const NOTIFICATION_DELIVERY_BACKOFF_MS = 1_000
const LOCK_TTL_MS = 30_000
const RELEASE_LOCK_SCRIPT = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end"
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function failure(message, failureCode, retryable = false) {
  return new EmailDeliveryError(message, { failureCode, retryable })
}

function safeFailureCode(error) {
  return /^[A-Z0-9_-]{1,80}$/.test(error?.failureCode ?? '') ? error.failureCode : 'EMAIL_DELIVERY_FAILED'
}

export function createNotificationDeliveryProcessor({ prisma, redis, provider, emailFrom, appBaseUrl, logger, maxAttempts = NOTIFICATION_DELIVERY_ATTEMPTS }) {
  return async function processNotificationDelivery(job) {
    const notificationId = job?.data?.notificationId
    if (job?.name !== 'notification.deliver' || !UUID_PATTERN.test(notificationId ?? '')) {
      throw failure('Notification job payload is invalid.', 'INVALID_JOB_PAYLOAD')
    }

    const lockKey = `veyra:notification-delivery-lock:${notificationId}`
    const lockToken = randomBytes(32).toString('hex')
    let locked
    try {
      locked = await redis.set(lockKey, lockToken, 'PX', LOCK_TTL_MS, 'NX')
    } catch (error) {
      logger.error({ notificationId, errorName: error?.name, errorCode: error?.code }, 'Notification delivery lock acquisition failed')
      throw failure('Notification delivery lock is unavailable.', 'DELIVERY_LOCK_UNAVAILABLE', true)
    }
    if (locked !== 'OK') return { skipped: true, reason: 'already_in_progress' }

    try {
      const notification = await prisma.notification.findUnique({
        where: { id: notificationId },
        select: {
          id: true, workspaceId: true, status: true, eventType: true, idempotencyKey: true, attemptCount: true,
          incident: {
            select: {
              id: true, workspaceId: true, title: true, severity: true, status: true,
              monitor: { select: { workspaceId: true, name: true } },
            },
          },
          alertChannel: { select: { workspaceId: true, type: true, enabled: true, configuration: true } },
        },
      })
      if (!notification) return { skipped: true, reason: 'missing_notification' }
      if (notification.status !== 'QUEUED') return { skipped: true, reason: 'notification_not_queued' }

      const expectedEvent = eventTypeForIncidentEvent(notification.eventType)
      const event = expectedEvent && notification.incident
        ? await prisma.incidentEvent.findFirst({
          where: { incidentId: notification.incident.id, workspaceId: notification.workspaceId, type: expectedEvent },
          select: { id: true, type: true, message: true, metadata: true, createdAt: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
        : null
      let invalidCode = null
      if (!notification.incident || notification.incident.workspaceId !== notification.workspaceId
        || (notification.incident.monitor && notification.incident.monitor.workspaceId !== notification.workspaceId)
        || !notification.alertChannel || notification.alertChannel.workspaceId !== notification.workspaceId) invalidCode = 'WORKSPACE_MISMATCH'
      else if (!expectedEvent || !event || event.type !== expectedEvent) invalidCode = 'INVALID_INCIDENT_EVENT'
      else if (notification.alertChannel.type !== 'EMAIL') invalidCode = 'INVALID_CHANNEL_TYPE'
      else if (notification.alertChannel.enabled !== true) invalidCode = 'CHANNEL_DISABLED'
      else if (!validateEmailChannelConfiguration(notification.alertChannel.configuration)) invalidCode = 'INVALID_RECIPIENT_CONFIGURATION'

      if (invalidCode) {
        const update = await prisma.notification.updateMany({ where: { id: notification.id, status: 'QUEUED' }, data: { status: 'FAILED', failureCode: invalidCode } })
        return { failed: update.count === 1, reason: invalidCode }
      }

      let message
      try {
        message = buildIncidentEmail({ notification, incident: notification.incident, monitor: notification.incident.monitor, channel: notification.alertChannel, event }, { appBaseUrl, emailFrom })
      } catch {
        message = null
      }
      if (!message) {
        const update = await prisma.notification.updateMany({ where: { id: notification.id, status: 'QUEUED' }, data: { status: 'FAILED', failureCode: 'INVALID_NOTIFICATION_CONTENT' } })
        return { failed: update.count === 1, reason: 'INVALID_NOTIFICATION_CONTENT' }
      }

      const claimed = await prisma.notification.updateMany({
        where: { id: notification.id, status: 'QUEUED' },
        data: { attemptCount: { increment: 1 } },
      })
      if (claimed.count !== 1) return { skipped: true, reason: 'notification_claim_lost' }

      try {
        await provider.send(message, { idempotencyKey: notification.idempotencyKey ?? notification.id })
      } catch (error) {
        const deliveryError = error instanceof EmailDeliveryError ? error : failure('Email provider request failed.', 'EMAIL_PROVIDER_NETWORK_ERROR', true)
        const failureCode = safeFailureCode(deliveryError)
        const exhausted = !deliveryError.retryable || (Number(job.attemptsMade ?? 0) + 1 >= maxAttempts)
        if (exhausted) {
          await prisma.notification.updateMany({
            where: { id: notification.id, status: 'QUEUED' },
            data: { status: 'FAILED', failureCode: deliveryError.retryable ? 'DELIVERY_RETRIES_EXHAUSTED' : failureCode },
          })
          logger.warn({ notificationId, failureCode: deliveryError.retryable ? 'DELIVERY_RETRIES_EXHAUSTED' : failureCode }, 'Notification delivery permanently failed')
          return { failed: true, failureCode: deliveryError.retryable ? 'DELIVERY_RETRIES_EXHAUSTED' : failureCode }
        }
        logger.warn({ notificationId, failureCode }, 'Notification delivery will be retried')
        throw deliveryError
      }

      const sent = await prisma.notification.updateMany({
        where: { id: notification.id, status: 'QUEUED' },
        data: { status: 'SENT', sentAt: new Date(), failureCode: null },
      })
      if (sent.count !== 1) {
        const latest = await prisma.notification.findUnique({ where: { id: notification.id }, select: { status: true } })
        if (latest?.status === 'SENT') return { sent: true, duplicate: true }
        throw failure('Provider accepted email but notification status could not be saved.', 'SENT_STATUS_UPDATE_FAILED', true)
      }
      logger.info({ notificationId, attemptCount: notification.attemptCount + 1 }, 'Notification email accepted by provider')
      return { sent: true }
    } finally {
      try {
        await redis.eval(RELEASE_LOCK_SCRIPT, 1, lockKey, lockToken)
      } catch (error) {
        logger.error({ notificationId, errorName: error?.name, errorCode: error?.code }, 'Notification delivery lock release failed')
      }
    }
  }
}
