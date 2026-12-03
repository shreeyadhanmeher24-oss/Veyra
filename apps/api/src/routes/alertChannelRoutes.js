import { Router } from 'express'
import { createAlertChannelController } from '../controllers/alertChannelController.js'
import { createRequireAuth } from '../middleware/requireAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import {
  alertChannelParamsSchema,
  createEmailAlertChannelSchema,
  listAlertChannelsQuerySchema,
  updateEmailAlertChannelSchema,
} from '../validation/alertChannelSchemas.js'

export function createAlertChannelRoutes(options) {
  const router = Router()
  const alertChannel = createAlertChannelController(options)
  const requireAuth = createRequireAuth({ getPrismaClient: options?.getPrismaClient })

  router.post('/', requireAuth, validateRequest({ body: createEmailAlertChannelSchema }), alertChannel.create)
  router.get('/', requireAuth, validateRequest({ query: listAlertChannelsQuerySchema }), alertChannel.list)
  router.put('/:alertChannelId', requireAuth, validateRequest({ params: alertChannelParamsSchema, body: updateEmailAlertChannelSchema }), alertChannel.update)
  router.post('/:alertChannelId/disable', requireAuth, validateRequest({ params: alertChannelParamsSchema }), alertChannel.disable)

  return router
}
