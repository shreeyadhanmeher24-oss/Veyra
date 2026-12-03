import { ApiError } from '../utils/ApiError.js'

const monitorSelect = {
  id: true,
  workspaceId: true,
  name: true,
  targetUrl: true,
  status: true,
  checkIntervalSeconds: true,
  timeoutSeconds: true,
  failureThreshold: true,
  recoveryThreshold: true,
  createdAt: true,
  updatedAt: true,
}

function workspaceNotFound() {
  return new ApiError(404, 'WORKSPACE_NOT_FOUND', 'Workspace was not found.')
}

export async function createMonitor(prisma, userId, input) {
  return prisma.$transaction(async (tx) => {
    const membership = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: input.workspaceId,
          userId,
        },
      },
      select: { id: true },
    })

    if (!membership) throw workspaceNotFound()

    return tx.monitor.create({
      data: {
        workspaceId: input.workspaceId,
        name: input.name,
        targetUrl: input.targetUrl,
        checkIntervalSeconds: input.checkIntervalSeconds,
        timeoutSeconds: input.timeoutSeconds,
        failureThreshold: input.failureThreshold,
        recoveryThreshold: input.recoveryThreshold,
        status: 'ACTIVE',
      },
      select: monitorSelect,
    })
  }, { isolationLevel: 'Serializable' })
}

export function listMonitors(prisma, userId) {
  return prisma.monitor.findMany({
    where: {
      workspace: {
        members: { some: { userId } },
      },
    },
    select: {
      ...monitorSelect,
      checks: {
        take: 1,
        orderBy: { checkedAt: 'desc' },
        select: {
          status: true,
          checkedAt: true,
          completedAt: true,
          latencyMs: true,
          responseStatusCode: true,
          failureCode: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  }).then((monitors) => monitors.map(({ checks, ...monitor }) => ({
    ...monitor,
    latestCheck: checks?.[0] ?? null,
  })))
}
