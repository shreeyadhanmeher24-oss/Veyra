import { randomUUID } from 'node:crypto'

const notificationEventByIncidentEvent = Object.freeze({
  OPENED: 'INCIDENT_OPENED',
  ACKNOWLEDGED: 'INCIDENT_ACKNOWLEDGED',
  RESOLVED: 'INCIDENT_RESOLVED',
})

/** Persist one idempotent email outbox row per enabled channel in the caller's transaction. */
export async function createIncidentNotificationOutbox(tx, { workspaceId, incidentId, incidentEventType }) {
  const eventType = notificationEventByIncidentEvent[incidentEventType]
  if (!eventType) return 0

  const channels = await tx.alertChannel.findMany({
    where: { workspaceId, type: 'EMAIL', enabled: true },
    select: { id: true, name: true },
  })

  let createdCount = 0
  for (const channel of channels) {
    const idempotencyKey = `${incidentId}:${eventType}:${channel.id}`
    const notificationId = randomUUID()
    const created = await tx.notification.createMany({
      data: [{
        id: notificationId,
        workspaceId,
        incidentId,
        alertChannelId: channel.id,
        status: 'QUEUED',
        eventType,
        idempotencyKey,
      }],
      skipDuplicates: true,
    })

    if (created.count !== 1) continue
    createdCount += 1
    await tx.incidentEvent.create({
      data: {
        workspaceId,
        incidentId,
        type: 'NOTIFICATION_QUEUED',
        message: `Email notification queued for ${channel.name}.`,
        metadata: { notificationId, alertChannelId: channel.id, eventType, idempotencyKey },
      },
    })
  }

  return createdCount
}
