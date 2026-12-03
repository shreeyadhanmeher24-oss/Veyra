import { signupUser } from '../services/signupService.js'
import { authenticateUser } from '../services/loginService.js'
import { createSession, revokeSession, SESSION_LIFETIME_MS, SESSION_LIFETIME_SECONDS } from '../services/sessionService.js'
import { env } from '../config/env.js'
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from '../config/auth.js'
import { withTransientDatabaseRetry } from '../db/databaseRetry.js'

export { SESSION_COOKIE_NAME } from '../config/auth.js'

export function createAuthController({
  getPrismaClient,
  passwordHasher,
  passwordVerifier,
  sessionCreator = createSession,
  sessionRevoker = revokeSession,
  nodeEnv = env.NODE_ENV,
} = {}) {
  return {
    async me(req, res) {
      const prisma = await getPrismaClient()
      const memberships = await withTransientDatabaseRetry(() => prisma.workspaceMember.findMany({
        where: { userId: req.auth.user.id },
        select: { workspace: { select: { id: true, name: true } } },
        orderBy: { joinedAt: 'asc' },
      }))
      return res.status(200).json({
        user: {
          id: req.auth.user.id,
          name: req.auth.user.name,
          email: req.auth.user.email,
          createdAt: req.auth.user.createdAt,
        },
        session: { expiresAt: req.auth.session.expiresAt },
        workspaces: memberships.map(({ workspace }) => ({ id: workspace.id, name: workspace.name })),
      })
    },
    async signup(req, res) {
      const prisma = await getPrismaClient()
      const result = await signupUser(prisma, req.validated.body, { passwordHasher })
      return res.status(201).json(result)
    },
    async login(req, res) {
      const prisma = await getPrismaClient()
      const user = await authenticateUser(prisma, req.validated.body, { passwordVerifier })
      const session = await sessionCreator(prisma, user.id)

      res.cookie(SESSION_COOKIE_NAME, session.token, {
        ...getSessionCookieOptions(nodeEnv),
        maxAge: SESSION_LIFETIME_MS,
      })

      return res.status(200).json({ user, expiresAt: session.expiresAt, sessionLifetimeSeconds: SESSION_LIFETIME_SECONDS })
    },
    async logout(req, res) {
      const prisma = await getPrismaClient()
      await sessionRevoker(prisma, req.auth.session.id)
      res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions(nodeEnv))
      return res.status(200).json({ status: 'ok', message: 'Logged out successfully.' })
    },
  }
}
