import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import pinoHttp from 'pino-http'
import { env } from './config/env.js'
import { logger } from './config/logger.js'
import { errorHandler } from './middleware/errorHandler.js'
import { notFoundHandler } from './middleware/notFound.js'
import { createApiRouter } from './routes/index.js'
import { checkDatabaseConnection, getPrismaClient as getSharedPrismaClient } from './db/prisma.js'
import { hashPassword as hashWithArgon2, verifyPassword as verifyWithArgon2 } from './utils/password.js'

export function createApp({
  checkDatabase = checkDatabaseConnection,
  getPrismaClient = getSharedPrismaClient,
  passwordHasher = hashWithArgon2,
  passwordVerifier = verifyWithArgon2,
  sessionCreator,
  investigationProvider,
  nodeEnv = env.NODE_ENV,
  version = process.env.npm_package_version || '0.1.0',
  requestLogger = pinoHttp({ logger }),
} = {}) {
  const app = express()
  app.locals.getPrismaClient = getPrismaClient
  const api = createApiRouter({ checkDatabase, version, getPrismaClient, passwordHasher, passwordVerifier, sessionCreator, nodeEnv, investigationProvider })

  app.disable('x-powered-by')
  app.use(requestLogger)
  app.use(helmet())
  app.use(cors({
    origin(origin, callback) {
      callback(null, Boolean(origin) && origin === env.FRONTEND_URL)
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
    maxAge: 600,
  }))
  app.use(express.json({ limit: '100kb', strict: true }))
  app.use('/api/v1', api)
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}

export const app = createApp()

export default app
