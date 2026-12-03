import { createHealthService } from '../services/healthService.js'

export function createHealthController(options) {
  const health = createHealthService(options)
  return {
    live(_req, res) {
      res.status(200).json(health.liveness())
    },
    async ready(_req, res) {
      const result = await health.readiness()
      res.status(result.httpStatus).json(result.body)
    },
  }
}
