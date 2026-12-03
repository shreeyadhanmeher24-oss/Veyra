import { Router } from 'express'
import { createIncidentController } from '../controllers/incidentController.js'
import { createRequireAuth } from '../middleware/requireAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { incidentListQuerySchema, incidentParamsSchema } from '../validation/incidentSchemas.js'

export function createIncidentRoutes(options) {
  const router = Router()
  const incident = createIncidentController(options)
  const requireAuth = createRequireAuth({ getPrismaClient: options?.getPrismaClient })

  router.get('/', requireAuth, validateRequest({ query: incidentListQuerySchema }), incident.list)
  router.get('/:incidentId', requireAuth, validateRequest({ params: incidentParamsSchema }), incident.detail)
  router.post('/:incidentId/acknowledge', requireAuth, validateRequest({ params: incidentParamsSchema }), incident.acknowledge)
  router.post('/:incidentId/resolve', requireAuth, validateRequest({ params: incidentParamsSchema }), incident.resolve)
  router.post('/:incidentId/investigate', requireAuth, validateRequest({ params: incidentParamsSchema }), incident.investigate)

  return router
}
