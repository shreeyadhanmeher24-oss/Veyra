import { createMonitor, listMonitors } from '../services/monitorService.js'
import { getMonitorHistory } from '../services/analyticsService.js'
import { ApiError } from '../utils/ApiError.js'

export function createMonitorController({ getPrismaClient }) {
  return {
    async create(req, res) {
      const prisma = await getPrismaClient()
      const monitor = await createMonitor(prisma, req.auth.user.id, req.validated.body)
      return res.status(201).json({ monitor })
    },
    async list(req, res) {
      const prisma = await getPrismaClient()
      const monitors = await listMonitors(prisma, req.auth.user.id)
      return res.status(200).json({ monitors })
    },
    async history(req, res) {
      try {
        const prisma = await getPrismaClient()
        const history = await getMonitorHistory(prisma, req.auth.user.id, {
          ...req.validated.query,
          monitorId: req.validated.params.monitorId,
        })
        return res.status(200).json({ history })
      } catch (error) {
        if (error instanceof ApiError) throw error
        throw new ApiError(500, 'MONITOR_HISTORY_FAILED', 'Monitor history could not be loaded.')
      }
    },
  }
}
