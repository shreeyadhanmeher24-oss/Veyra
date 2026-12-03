import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true })

const redisUrlSchema = z.string().superRefine((value, context) => {
  try {
    const url = new URL(value)
    if (!['redis:', 'rediss:'].includes(url.protocol) || !url.hostname) {
      context.addIssue({ code: 'custom', message: 'must be a Redis connection URL' })
    }
  } catch {
    context.addIssue({ code: 'custom', message: 'must be a valid Redis connection URL' })
  }
})

const postgresUrlSchema = z.string().superRefine((value, context) => {
  try {
    const url = new URL(value)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
      context.addIssue({ code: 'custom', message: 'must be a PostgreSQL connection URL' })
    }
  } catch {
    context.addIssue({ code: 'custom', message: 'must be a valid PostgreSQL connection URL' })
  }
})

const appUrlSchema = z.string().url().superRefine((value, context) => {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    context.addIssue({ code: 'custom', message: 'must be an HTTP(S) application URL without credentials' })
  }
})

const optionalNonEmptyString = z.preprocess(
  (value) => typeof value === 'string' && !value.trim() ? undefined : value,
  z.string().trim().min(1).optional(),
)

export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  REDIS_URL: redisUrlSchema,
  DATABASE_URL: postgresUrlSchema,
  RESEND_API_KEY: optionalNonEmptyString,
  EMAIL_FROM: optionalNonEmptyString,
  APP_BASE_URL: appUrlSchema.optional(),
  WORKER_RECONCILE_INTERVAL_MS: z.coerce.number().int().min(5_000).max(300_000).default(30_000),
  NOTIFICATION_DISPATCH_INTERVAL_MS: z.coerce.number().int().min(1_000).max(300_000).default(5_000),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(10),
  NOTIFICATION_DELIVERY_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(5),
  WORKER_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(600_000).default(320_000),
})

export function parseWorkerEnv(source = process.env) {
  const result = workerEnvSchema.safeParse(source)
  if (result.success) return result.data

  const issues = result.error.issues.map((issue) => {
    const name = issue.path.join('.') || 'environment'
    return `${name}: ${issue.message}`
  })
  throw new Error(`Invalid worker environment configuration: ${issues.join('; ')}`)
}

export function hasResendConfiguration(configuration) {
  return typeof configuration?.RESEND_API_KEY === 'string'
    && Boolean(configuration.RESEND_API_KEY.trim())
    && typeof configuration?.EMAIL_FROM === 'string'
    && Boolean(configuration.EMAIL_FROM.trim())
}

export const workerEnv = parseWorkerEnv()
