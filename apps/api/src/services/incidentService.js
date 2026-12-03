import { ApiError } from '../utils/ApiError.js'
import { createIncidentNotificationOutbox } from './notificationOutbox.js'

const incidentSummarySelect = {
  id: true,
  title: true,
  severity: true,
  status: true,
  createdAt: true,
  acknowledgedAt: true,
  resolvedAt: true,
  monitor: { select: { id: true, name: true, targetUrl: true, status: true } },
}

function incidentNotFound() {
  return new ApiError(404, 'INCIDENT_NOT_FOUND', 'Incident was not found.')
}

function invalidIncidentTransition() {
  return new ApiError(409, 'INCIDENT_STATE_CONFLICT', 'Incident cannot be changed from its current status.')
}

function authorizedIncidentWhere(userId, incidentId) {
  return {
    id: incidentId,
    workspace: { members: { some: { userId } } },
  }
}

export function listIncidents(prisma, userId, { workspaceId, status, limit, offset }) {
  return prisma.incident.findMany({
    where: {
      workspaceId,
      workspace: { members: { some: { userId } } },
      ...(status ? { status } : {}),
    },
    select: incidentSummarySelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    skip: offset,
  })
}

export async function getIncidentDetails(prisma, userId, incidentId) {
  const incident = await prisma.incident.findFirst({
    where: authorizedIncidentWhere(userId, incidentId),
    select: {
      ...incidentSummarySelect,
      events: {
        select: { id: true, type: true, message: true, metadata: true, createdAt: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  })
  if (!incident) throw incidentNotFound()
  return incident
}

async function changeIncidentStatus(prisma, userId, incidentId, action) {
  const isAcknowledgement = action === 'ACKNOWLEDGED'
  const targetStatus = action
  const timestampField = isAcknowledgement ? 'acknowledgedAt' : 'resolvedAt'
  const allowedStatuses = isAcknowledgement ? ['OPEN'] : ['OPEN', 'ACKNOWLEDGED']
  const eventType = action
  const message = isAcknowledgement ? 'Incident acknowledged.' : 'Incident resolved.'

  return prisma.$transaction(async (tx) => {
    const where = authorizedIncidentWhere(userId, incidentId)
    const current = await tx.incident.findFirst({ where, select: { id: true, workspaceId: true, status: true } })
    if (!current) throw incidentNotFound()
    if (current.status === targetStatus) {
      return tx.incident.findFirst({ where, select: incidentSummarySelect })
    }
    if (!allowedStatuses.includes(current.status)) throw invalidIncidentTransition()

    const changedAt = new Date()
    const update = await tx.incident.updateMany({
      where: { id: current.id, workspaceId: current.workspaceId, status: { in: allowedStatuses } },
      data: { status: targetStatus, [timestampField]: changedAt },
    })

    if (update.count !== 1) {
      const latest = await tx.incident.findFirst({ where, select: { id: true, status: true } })
      if (!latest) throw incidentNotFound()
      if (latest.status === targetStatus) {
        return tx.incident.findFirst({ where, select: incidentSummarySelect })
      }
      throw invalidIncidentTransition()
    }

    await tx.incidentEvent.create({
      data: {
        workspaceId: current.workspaceId,
        incidentId: current.id,
        type: eventType,
        message,
      },
    })
    await createIncidentNotificationOutbox(tx, {
      workspaceId: current.workspaceId,
      incidentId: current.id,
      incidentEventType: eventType,
    })

    return tx.incident.findFirst({ where, select: incidentSummarySelect })
  })
}

export function acknowledgeIncident(prisma, userId, incidentId) {
  return changeIncidentStatus(prisma, userId, incidentId, 'ACKNOWLEDGED')
}

export function resolveIncident(prisma, userId, incidentId) {
  return changeIncidentStatus(prisma, userId, incidentId, 'RESOLVED')
}
