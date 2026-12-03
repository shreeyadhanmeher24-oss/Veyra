import { checkDatabaseConnection } from '../db/prisma.js'

export function createHealthService({
  version = process.env.npm_package_version || '0.1.0',
  checkDatabase = checkDatabaseConnection,
  now = () => new Date(),
} = {}) {
  return {
    liveness() {
      return {
        application: 'VEYRA',
        status: 'ok',
        timestamp: now().toISOString(),
        version,
      }
    },
    async readiness() {
      let result
      try {
        result = await checkDatabase()
      } catch {
        result = { status: 'unavailable' }
      }

      const database = {
        status: result?.status === 'ready'
          ? 'ready'
          : result?.status === 'unconfigured'
            ? 'unconfigured'
            : 'unavailable',
      }
      const ready = database.status === 'ready'
      return {
        httpStatus: ready ? 200 : 503,
        body: {
          application: 'VEYRA',
          status: ready ? 'ready' : 'not_ready',
          timestamp: now().toISOString(),
          version,
          dependencies: { database },
        },
      }
    },
  }
}
