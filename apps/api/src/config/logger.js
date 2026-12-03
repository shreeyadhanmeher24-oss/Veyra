import pino from 'pino'
import { env } from './env.js'

export const logger = pino({
  name: 'veyra-api',
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
  base: { application: 'VEYRA', service: 'api' },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["set-cookie"]',
      'req.headers["x-api-key"]',
    ],
    censor: '[REDACTED]',
  },
  messageKey: 'message',
  timestamp: pino.stdTimeFunctions.isoTime,
})
