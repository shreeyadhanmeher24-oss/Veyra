import pino from 'pino'
import { workerEnv } from './env.js'

export const logger = pino({
  name: 'veyra-worker',
  level: workerEnv.NODE_ENV === 'test' ? 'silent' : 'info',
  base: { application: 'VEYRA', service: 'worker' },
  redact: {
    paths: ['REDIS_URL', 'redisUrl', 'connectionString', 'password'],
    censor: '[REDACTED]',
  },
  messageKey: 'message',
  timestamp: pino.stdTimeFunctions.isoTime,
})
