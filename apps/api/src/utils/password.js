import argon2 from 'argon2'

const PASSWORD_MAX_BYTES = 1024
const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
  saltLength: 16,
})

function isValidPassword(password) {
  return typeof password === 'string'
    && password.length > 0
    && Buffer.byteLength(password, 'utf8') <= PASSWORD_MAX_BYTES
}

export async function hashPassword(password) {
  if (!isValidPassword(password)) {
    throw new TypeError('Password must be a non-empty string of at most 1024 UTF-8 bytes.')
  }

  return argon2.hash(password, ARGON2_OPTIONS)
}

export async function verifyPassword(password, passwordHash) {
  if (!isValidPassword(password) || typeof passwordHash !== 'string' || passwordHash.length > 512) {
    return false
  }

  if (!passwordHash.startsWith('$argon2id$')) return false

  try {
    return await argon2.verify(passwordHash, password)
  } catch {
    return false
  }
}
