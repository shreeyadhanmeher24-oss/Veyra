import { z } from 'zod'
import { userEmailSchema } from './monitorSchemas.js'

const signupEmailSchema = userEmailSchema.pipe(z.string().max(320, 'Email must be 320 characters or fewer'))

export const signupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name must be 100 characters or fewer'),
  email: signupEmailSchema,
  password: z.string()
    .min(12, 'Password must be at least 12 characters')
    .max(256, 'Password must be 256 characters or fewer'),
}).strict()

export const loginSchema = z.object({
  email: signupEmailSchema,
  password: z.string().min(1, 'Password is required').max(256, 'Password must be 256 characters or fewer'),
}).strict()
