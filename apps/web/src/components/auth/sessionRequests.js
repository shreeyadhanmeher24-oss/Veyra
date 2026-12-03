export function createSingleFlightRequest(request) {
  let inFlight
  return (...args) => {
    if (inFlight) return inFlight
    const pending = Promise.resolve().then(() => request(...args))
    inFlight = pending
    pending.finally(() => {
      if (inFlight === pending) inFlight = undefined
    }).catch(() => {})
    return pending
  }
}

export async function loginAndRestoreSession(request, restoreSession, credentials) {
  await request('auth/login', { method: 'POST', body: credentials })
  try {
    return await restoreSession()
  } catch (error) {
    // The POST may already have created a session cookie. A UI retry should
    // restore that cookie with GET rather than repeat the login mutation.
    error.authSessionCreated = true
    throw error
  }
}
