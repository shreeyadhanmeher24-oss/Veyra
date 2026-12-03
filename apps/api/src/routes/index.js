import { Router } from 'express'
import { createAuthRoutes } from './authRoutes.js'
import { createHealthRoutes } from './healthRoutes.js'
import { createMonitorRoutes } from './monitorRoutes.js'
import { createIncidentRoutes } from './incidentRoutes.js'
import { createAlertChannelRoutes } from './alertChannelRoutes.js'
import { createAnalyticsRoutes } from './analyticsRoutes.js'
import { createInvestigationProvider } from '../services/investigationProvider.js'

export function createApiRouter(options) {
  const router = Router()
  router.use('/health', createHealthRoutes(options))
  router.use('/auth', createAuthRoutes(options))
  router.use('/monitors', createMonitorRoutes(options))
  router.use('/incidents', createIncidentRoutes({
    ...options,
    investigationProvider: options.investigationProvider ?? createInvestigationProvider(),
  }))
  router.use('/alert-channels', createAlertChannelRoutes(options))
  router.use('/analytics', createAnalyticsRoutes(options))
  return router
}
