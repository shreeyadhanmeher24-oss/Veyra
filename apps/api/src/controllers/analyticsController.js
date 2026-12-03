import { getWorkspaceAnalytics } from '../services/analyticsService.js'
import { ApiError } from '../utils/ApiError.js'

async function safely(operation) {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(500, 'ANALYTICS_OPERATION_FAILED', 'Analytics could not be loaded.')
  }
}

export function createAnalyticsController({ getPrismaClient }) {
  return {
    async workspace(req, res) {
      return safely(async () => {
        const prisma = await getPrismaClient()
        const analytics = await getWorkspaceAnalytics(prisma, req.auth.user.id, req.validated.query)
        return res.status(200).json({ analytics })
      })
    },
  }
}
