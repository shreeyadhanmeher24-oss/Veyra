import { z } from 'zod'

const postgresInt = z.number().int().min(1).max(2147483647)

// Defaults match the Prisma Monitor model. Compose this object into monitor
// request schemas and pass it through validateRequest at the API boundary.
export const monitorConfigurationSchema = z.object({
  checkIntervalSeconds: postgresInt.default(60),
  timeoutSeconds: postgresInt.default(10),
  failureThreshold: postgresInt.default(3),
  recoveryThreshold: postgresInt.default(2),
})

const monitorTargetUrlSchema = z.string()
  .trim()
  .min(1)
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const url = new URL(value)
      return (url.protocol === 'http:' || url.protocol === 'https:')
        && url.username.length === 0
        && url.password.length === 0
    } catch {
      return false
    }
  }, 'Target URL must use HTTP or HTTPS and cannot contain embedded credentials.')

// Worker policy starts at a 30-second cadence and caps scheduling at one day.
// These operational bounds are stricter than the database's positive-integer CHECK.
export const createMonitorSchema = z.object({
  workspaceId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  targetUrl: monitorTargetUrlSchema,
  checkIntervalSeconds: z.number().int().min(30).max(86400).default(60),
  timeoutSeconds: z.number().int().min(1).max(300).default(10),
  failureThreshold: monitorConfigurationSchema.shape.failureThreshold,
  recoveryThreshold: monitorConfigurationSchema.shape.recoveryThreshold,
}).strict()

// A missing HTTP response is represented by null; when present, status codes
// must be in the registered HTTP response range.
export const monitorCheckMeasurementSchema = z.object({
  latencyMs: z.number().int().min(0).max(2147483647).nullable().optional(),
  responseStatusCode: z.number().int().min(100).max(599).nullable().optional(),
})

// Canonical lowercase storage makes the existing unique email key
// case-insensitive when paired with the lowercase database CHECK constraint.
export const userEmailSchema = z.string().trim().email().transform((email) => email.toLowerCase())
