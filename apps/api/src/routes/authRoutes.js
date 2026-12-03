import { Router } from 'express'
import { createAuthController } from '../controllers/authController.js'
import { createRequireAuth } from '../middleware/requireAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { loginSchema, signupSchema } from '../validation/authSchemas.js'

export function createAuthRoutes(options) {
  const router = Router()
  const auth = createAuthController(options)
  const requireAuth = createRequireAuth({ getPrismaClient: options?.getPrismaClient })

  // Session identity must be revalidated from the origin on every request.
  // no-cache on the request also prevents Express from turning a matching
  // conditional GET into an empty 304 response.
  router.use((req, res, next) => {
    req.headers['cache-control'] = 'no-cache'
    res.set('Cache-Control', 'private, no-store, max-age=0')
    next()
  })

  router.get('/me', requireAuth, auth.me)
  router.post('/signup', validateRequest({ body: signupSchema }), auth.signup)
  router.post('/login', validateRequest({ body: loginSchema }), auth.login)
  router.post('/logout', requireAuth, auth.logout)

  return router
}
