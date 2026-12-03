import 'dotenv/config'
import { z } from 'zod'

const postgresUrlSchema = (name) => z.string().refine((value) => {
  try {
    const url = new URL(value)
    return (url.protocol === 'postgres:' || url.protocol === 'postgresql:') && Boolean(url.hostname)
  } catch {
    return false
  }
}, `${name} must be a PostgreSQL connection URL`)

const frontendOriginSchema = z.url().refine((value) => {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value
  } catch {
    return false
  }
}, 'FRONTEND_URL must be an HTTP or HTTPS origin without a path')

const aiBaseUrlSchema = z.url().superRefine((value, context) => {
  try {
    const url = new URL(value)
    const isDevelopmentHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
    if ((url.protocol !== 'https:' && !isDevelopmentHttp) || url.username || url.password || url.search || url.hash) {
      context.addIssue({ code: 'custom', message: 'AI_BASE_URL must be HTTPS (or local HTTP in development) without credentials, query, or fragment' })
    }
  } catch {
    context.addIssue({ code: 'custom', message: 'AI_BASE_URL must be a valid provider URL' })
  }
})

const optionalConfiguredString = (schema) => z.preprocess((value) => value === '' ? undefined : value, schema.optional())

export const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: postgresUrlSchema('DATABASE_URL'),
  DIRECT_URL: postgresUrlSchema('DIRECT_URL'),
  FRONTEND_URL: frontendOriginSchema.default('http://localhost:5173'),
  AI_PROVIDER: z.preprocess((value) => value === '' ? undefined : value, z.enum(['openai', 'gemini']).default('openai')),
  AI_API_KEY: optionalConfiguredString(z.string().trim().min(1).max(500)),
  AI_MODEL: optionalConfiguredString(z.string().trim().min(1).max(120)),
  AI_BASE_URL: optionalConfiguredString(aiBaseUrlSchema),
  GEMINI_API_KEY: optionalConfiguredString(z.string().trim().min(1).max(500)),
  GEMINI_MODEL: optionalConfiguredString(z.string().trim().min(1).max(120)),
})

export function parseEnv(source = process.env) {
  const result = envSchema.safeParse(source)
  if (result.success) return result.data

  const issues = result.error.issues.map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
  throw new Error(`Invalid API environment configuration: ${issues.join('; ')}`)
}

export const env = parseEnv()
