import { getPrismaClient as getSharedPrismaClient } from '../db/prisma.js'
import { SESSION_COOKIE_NAME, SESSION_LAST_SEEN_UPDATE_INTERVAL_MS, SESSION_TOKEN_PATTERN } from '../config/auth.js'
import { ApiError } from '../utils/ApiError.js'
import { hashSessionToken } from '../utils/sessionToken.js'
import { withTransientDatabaseRetry } from '../db/databaseRetry.js'

const sessionSelect = {
  id: true,
  userId: true,
  expiresAt: true,
  lastSeenAt: true,
  revokedAt: true,
  user: { select: { id: true, name: true, email: true, createdAt: true } },
}

function unauthorized() {
  return new ApiError(401, 'UNAUTHENTICATED', 'Authentication is required.')
}

function readSessionToken(cookieHeader) {
  if (typeof cookieHeader !== 'string' || cookieHeader.length === 0) return null

  let token
  for (const part of cookieHeader.split(';')) {
    const item = part.trim()
    const separator = item.indexOf('=')
    const name = (separator < 0 ? item : item.slice(0, separator)).trim()
    if (name !== SESSION_COOKIE_NAME) continue
    if (separator < 0 || token !== undefined) return null
    token = item.slice(separator + 1).trim()
  }

  if (!token || !SESSION_TOKEN_PATTERN.test(token)) return null
  const decoded = Buffer.from(token, 'base64url')
  if (decoded.length !== 32 || decoded.toString('base64url') !== token) return null
  return token
}

async function findSession(prisma, tokenHash) {
  return prisma.session.findUnique({
    where: { tokenHash },
    select: sessionSelect,
  })
}

function isUsableSession(session, now) {
  if (!session || session.revokedAt != null || !session.user) return false
  const expiresAt = new Date(session.expiresAt).getTime()
  return Number.isFinite(expiresAt) && expiresAt > now.getTime()
}

function attachAuthentication(req, session) {
  req.auth = {
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      createdAt: session.user.createdAt,
    },
    session: {
      id: session.id,
      expiresAt: session.expiresAt,
      lastSeenAt: session.lastSeenAt,
    },
  }
}

export function createRequireAuth({
  getPrismaClient = getSharedPrismaClient,
  clock = () => new Date(),
  lastSeenUpdateIntervalMs = SESSION_LAST_SEEN_UPDATE_INTERVAL_MS,
} = {}) {
  return async function requireAuth(req, _res, next) {
    const token = readSessionToken(req.headers.cookie)
    if (!token) return next(unauthorized())

    try {
      const prisma = await getPrismaClient()
      const tokenHash = hashSessionToken(token)
      const now = clock()
      let session = await withTransientDatabaseRetry(() => findSession(prisma, tokenHash))
      if (!isUsableSession(session, now)) return next(unauthorized())

      const lastSeenAt = new Date(session.lastSeenAt).getTime()
      const isStale = !Number.isFinite(lastSeenAt)
        || lastSeenAt < now.getTime() - lastSeenUpdateIntervalMs

      if (isStale) {
        const cutoff = new Date(now.getTime() - lastSeenUpdateIntervalMs)
        const updated = await withTransientDatabaseRetry(() => prisma.session.updateMany({
          where: {
            id: session.id,
            tokenHash,
            revokedAt: null,
            expiresAt: { gt: now },
            lastSeenAt: { lt: cutoff },
          },
          data: { lastSeenAt: now },
        }))

        if (updated.count > 0) {
          session = { ...session, lastSeenAt: now }
        } else {
          // Another request may have refreshed the timestamp, or the session
          // may have been revoked/deleted while this request was in flight.
          session = await withTransientDatabaseRetry(() => findSession(prisma, tokenHash))
          if (!isUsableSession(session, now)) return next(unauthorized())
        }
      }

      attachAuthentication(req, session)
      return next()
    } catch (error) {
      return next(error)
    }
  }
}

export const requireAuth = createRequireAuth()
