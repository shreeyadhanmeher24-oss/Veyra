export function getAuthErrorFeedback(error, { isSignup = false, isSessionRestore = false } = {}) {
  if (error?.code === 'INVALID_CREDENTIALS') {
    return { message: 'Email or password is incorrect.', retryable: false, retryMode: null }
  }
  const retryableServiceError = error?.status === 503 || error?.status === 502 || error?.status === 504 || error instanceof TypeError
  if (isSessionRestore && retryableServiceError) {
    return {
      message: 'VEYRA could not verify your existing session because the service is temporarily unavailable. Retry session restoration.',
      retryable: true,
      retryMode: 'restore-session',
    }
  }
  if (error?.authSessionCreated && retryableServiceError) {
    return {
      message: 'Sign-in succeeded, but VEYRA could not restore your workspace yet. Retry session restoration.',
      retryable: true,
      retryMode: 'restore-session',
    }
  }
  if (retryableServiceError) {
    return {
      message: isSignup
        ? 'VEYRA is temporarily unavailable. Check your connection before trying account creation again.'
        : 'VEYRA is temporarily unavailable. Your password was not saved; you can retry sign in.',
      retryable: !isSignup,
      retryMode: isSignup ? null : 'login',
    }
  }
  if (Array.isArray(error?.details) && error.details.length > 0) {
    return {
      message: error.details.map(({ path, message }) => path ? `${path}: ${message}` : message).join(' '),
      retryable: false,
      retryMode: null,
    }
  }
  return { message: error?.message || 'Unable to complete the request. Please try again.', retryable: false, retryMode: null }
}
