import { createServer } from 'node:http'
import app from './app.js'
import { env } from './config/env.js'
import { logger } from './config/logger.js'
import { disconnectDatabase } from './db/prisma.js'

const server = createServer(app)
let shuttingDown = false

server.listen(env.PORT, () => {
  logger.info({
    port: env.PORT,
    environment: env.NODE_ENV,
    aiInvestigationConfigured: Boolean(env.AI_API_KEY && env.AI_MODEL),
  }, 'VEYRA API listening')
})

server.on('error', (error) => {
  logger.error({ errorName: error.name, code: error.code }, 'API server failed to start')
  process.exitCode = 1
})

async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  logger.info({ signal }, 'API shutdown requested')

  const forceExit = setTimeout(() => {
    logger.error('API shutdown timed out')
    process.exit(1)
  }, 10_000)
  forceExit.unref()

  server.close(async (error) => {
    await disconnectDatabase()
    clearTimeout(forceExit)
    if (error) {
      logger.error({ errorName: error.name }, 'API server close failed')
      process.exitCode = 1
    } else {
      logger.info('API server closed')
    }
  })
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
