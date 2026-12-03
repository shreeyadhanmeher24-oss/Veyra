import {
  createEmailAlertChannel,
  disableEmailAlertChannel,
  listEmailAlertChannels,
  updateEmailAlertChannel,
} from '../services/alertChannelService.js'

export function createAlertChannelController({ getPrismaClient }) {
  return {
    async create(req, res) {
      const prisma = await getPrismaClient()
      const alertChannel = await createEmailAlertChannel(prisma, req.auth.user.id, req.validated.body)
      return res.status(201).json({ alertChannel })
    },
    async list(req, res) {
      const prisma = await getPrismaClient()
      const alertChannels = await listEmailAlertChannels(prisma, req.auth.user.id, req.validated.query.workspaceId)
      return res.status(200).json({ alertChannels })
    },
    async update(req, res) {
      const prisma = await getPrismaClient()
      const alertChannel = await updateEmailAlertChannel(
        prisma,
        req.auth.user.id,
        req.validated.params.alertChannelId,
        req.validated.body,
      )
      return res.status(200).json({ alertChannel })
    },
    async disable(req, res) {
      const prisma = await getPrismaClient()
      const alertChannel = await disableEmailAlertChannel(prisma, req.auth.user.id, req.validated.params.alertChannelId)
      return res.status(200).json({ alertChannel })
    },
  }
}
