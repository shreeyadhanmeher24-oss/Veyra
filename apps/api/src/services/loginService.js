import { verifyPassword as verifyWithArgon2 } from '../utils/password.js'
import { ApiError } from '../utils/ApiError.js'
import { withTransientDatabaseRetry } from '../db/databaseRetry.js'

function invalidCredentials() {
  return new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
}

export async function authenticateUser(prisma, { email, password }, {
  passwordVerifier = verifyWithArgon2,
  retryDatabaseRead = withTransientDatabaseRetry,
} = {}) {
  const normalizedEmail = email.trim().toLowerCase()
  const user = await retryDatabaseRead(() => prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, name: true, email: true, passwordHash: true },
  }))

  if (!user?.passwordHash) throw invalidCredentials()

  const passwordMatches = await passwordVerifier(password, user.passwordHash)
  if (!passwordMatches) throw invalidCredentials()

  return { id: user.id, name: user.name, email: user.email }
}
