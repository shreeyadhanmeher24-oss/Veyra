import { Router } from 'express'
import { createMonitorController } from '../controllers/monitorController.js'
import { createRequireAuth } from '../middleware/requireAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { createMonitorSchema } from '../validation/monitorSchemas.js'
import { monitorHistoryParamsSchema, monitorHistoryQuerySchema } from '../validation/analyticsSchemas.js'

export function createMonitorRoutes(options) {
  const router = Router()
  const monitor = createMonitorController(options)
  const requireAuth = createRequireAuth({ getPrismaClient: options?.getPrismaClient })

  router.post('/', requireAuth, validateRequest({ body: createMonitorSchema }), monitor.create)
  router.get('/', requireAuth, monitor.list)
  router.get('/:monitorId/checks', requireAuth, validateRequest({ params: monitorHistoryParamsSchema, query: monitorHistoryQuerySchema }), monitor.history)

  return router
}
