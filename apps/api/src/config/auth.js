export const SESSION_COOKIE_NAME = 'veyra_session'
export const SESSION_LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1000

export const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

export function getSessionCookieOptions(nodeEnv) {
  return {
    httpOnly: true,
    secure: nodeEnv === 'production',
    sameSite: 'lax',
    path: '/',
  }
}
