import { z } from 'zod'

const ranges = ['24h', '7d', '30d']

export const workspaceAnalyticsQuerySchema = z.object({
  workspaceId: z.string().uuid(),
  range: z.enum(ranges).default('24h'),
}).strict()

export const monitorHistoryQuerySchema = z.object({
  workspaceId: z.string().uuid(),
  range: z.enum(ranges).default('24h'),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(2_147_483_647).default(0),
}).strict()

export const monitorHistoryParamsSchema = z.object({ monitorId: z.string().uuid() }).strict()
