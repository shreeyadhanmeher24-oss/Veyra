import { Router } from 'express'
import { createHealthController } from '../controllers/healthController.js'

export function createHealthRoutes(options) {
  const router = Router()
  const health = createHealthController(options)

  router.get('/', health.live)
  router.get('/ready', health.ready)

  return router
}
