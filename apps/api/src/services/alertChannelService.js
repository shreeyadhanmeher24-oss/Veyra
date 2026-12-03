import { ApiError } from '../utils/ApiError.js'
import { emailChannelConfigurationSchema } from '../validation/alertChannelSchemas.js'

const alertChannelSelect = {
  id: true,
  workspaceId: true,
  name: true,
  type: true,
  configuration: true,
  enabled: true,
  createdAt: true,
  updatedAt: true,
}

function channelNotFound() {
  return new ApiError(404, 'ALERT_CHANNEL_NOT_FOUND', 'Alert channel was not found.')
}

function workspaceNotFound() {
  return new ApiError(404, 'WORKSPACE_NOT_FOUND', 'Workspace was not found.')
}

function safeAlertChannel(channel) {
  const configuration = channel.configuration && typeof channel.configuration === 'object'
    ? channel.configuration
    : {}
  const recipientSchema = emailChannelConfigurationSchema.shape.recipients.element
  const recipients = Array.isArray(configuration.recipients)
    ? [...new Set(configuration.recipients.flatMap((recipient) => {
      const parsed = recipientSchema.safeParse(recipient)
      return parsed.success ? [parsed.data] : []
    }))].slice(0, 50)
    : []
  const fromName = emailChannelConfigurationSchema.shape.fromName.safeParse(configuration.fromName)
  return {
    ...channel,
    configuration: {
      recipients,
      ...(fromName.success ? { fromName: fromName.data } : {}),
    },
  }
}

export async function createEmailAlertChannel(prisma, userId, input) {
  return prisma.$transaction(async (tx) => {
    const membership = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: input.workspaceId, userId } },
      select: { id: true },
    })
    if (!membership) throw workspaceNotFound()

    const channel = await tx.alertChannel.create({
      data: {
        workspaceId: input.workspaceId,
        name: input.name,
        type: 'EMAIL',
        configuration: input.configuration,
      },
      select: alertChannelSelect,
    })
    return safeAlertChannel(channel)
  }, { isolationLevel: 'Serializable' })
}

export function listEmailAlertChannels(prisma, userId, workspaceId) {
  return prisma.alertChannel.findMany({
    where: {
      workspaceId,
      type: 'EMAIL',
      workspace: { members: { some: { userId } } },
    },
    select: alertChannelSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  }).then((channels) => channels.map(safeAlertChannel))
}

export async function updateEmailAlertChannel(prisma, userId, alertChannelId, input) {
  return prisma.$transaction(async (tx) => {
    const channel = await tx.alertChannel.findFirst({
      where: {
        id: alertChannelId,
        type: 'EMAIL',
        workspace: { members: { some: { userId } } },
      },
      select: { id: true },
    })
    if (!channel) throw channelNotFound()

    const updated = await tx.alertChannel.update({
      where: { id: channel.id },
      data: { name: input.name, configuration: input.configuration },
      select: alertChannelSelect,
    })
    return safeAlertChannel(updated)
  }, { isolationLevel: 'Serializable' })
}

export async function disableEmailAlertChannel(prisma, userId, alertChannelId) {
  return prisma.$transaction(async (tx) => {
    const channel = await tx.alertChannel.findFirst({
      where: {
        id: alertChannelId,
        type: 'EMAIL',
        workspace: { members: { some: { userId } } },
      },
      select: { id: true },
    })
    if (!channel) throw channelNotFound()

    const updated = await tx.alertChannel.update({
      where: { id: channel.id },
      data: { enabled: false },
      select: alertChannelSelect,
    })
    return safeAlertChannel(updated)
  }, { isolationLevel: 'Serializable' })
}
