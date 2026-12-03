import { Router } from 'express'
import { createAnalyticsController } from '../controllers/analyticsController.js'
import { createRequireAuth } from '../middleware/requireAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { workspaceAnalyticsQuerySchema } from '../validation/analyticsSchemas.js'

export function createAnalyticsRoutes(options) {
  const router = Router()
  const analytics = createAnalyticsController(options)
  const requireAuth = createRequireAuth({ getPrismaClient: options?.getPrismaClient })

  router.get('/', requireAuth, validateRequest({ query: workspaceAnalyticsQuerySchema }), analytics.workspace)
  return router
}
