import { isTransientDatabaseError } from './databaseErrors.js'

export const DATABASE_RETRY_DELAYS_MS = Object.freeze([50, 150])

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

/** Retry a read-only database operation only for known connection failures. */
export async function withTransientDatabaseRetry(operation, {
  delays = DATABASE_RETRY_DELAYS_MS,
  sleep = wait,
  isTransient = isTransientDatabaseError,
} = {}) {
  let retryIndex = 0
  while (true) {
    try {
      return await operation()
    } catch (error) {
      if (!isTransient(error) || retryIndex >= delays.length) throw error
      await sleep(delays[retryIndex])
      retryIndex += 1
    }
  }
}
