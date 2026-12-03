import { randomBytes } from 'node:crypto'
import { hashSessionToken } from '../utils/sessionToken.js'

export const SESSION_LIFETIME_SECONDS = 7 * 24 * 60 * 60
export const SESSION_LIFETIME_MS = SESSION_LIFETIME_SECONDS * 1000

export async function createSession(prisma, userId, { now = new Date() } = {}) {
  const token = randomBytes(32).toString('base64url')
  const tokenHash = hashSessionToken(token)
  const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS)

  await prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      lastSeenAt: now,
    },
    select: { id: true },
  })

  return { token, expiresAt }
}

export async function revokeSession(prisma, sessionId, { now = new Date() } = {}) {
  return prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: now },
  })
}
