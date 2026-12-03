import { z } from 'zod'

const recipientSchema = z.string().trim().email().transform((email) => email.toLowerCase())

export const emailChannelConfigurationSchema = z.object({
  recipients: z.array(recipientSchema).min(1).max(50)
    .refine((recipients) => new Set(recipients).size === recipients.length, 'Recipients must be unique.'),
  fromName: z.string().trim().min(1).max(100)
    .refine((name) => !/[\r\n]/.test(name), 'From name cannot contain line breaks.')
    .optional(),
}).strict()

export const createEmailAlertChannelSchema = z.object({
  workspaceId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  configuration: emailChannelConfigurationSchema,
}).strict()

export const listAlertChannelsQuerySchema = z.object({
  workspaceId: z.string().uuid(),
}).strict()

export const alertChannelParamsSchema = z.object({
  alertChannelId: z.string().uuid(),
}).strict()

export const updateEmailAlertChannelSchema = z.object({
  name: z.string().trim().min(1).max(120),
  configuration: emailChannelConfigurationSchema,
}).strict()
