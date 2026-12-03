import { z } from 'zod'

const incidentStatuses = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED']

export const incidentListQuerySchema = z.object({
  workspaceId: z.string().uuid(),
  status: z.enum(incidentStatuses).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(2147483647).default(0),
}).strict()

export const incidentParamsSchema = z.object({
  incidentId: z.string().uuid(),
}).strict()
