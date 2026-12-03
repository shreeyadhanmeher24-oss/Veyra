import IORedis from 'ioredis'

export function createRedisConnection(redisUrl) {
  return new IORedis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    connectTimeout: 10_000,
    retryStrategy: (attempt) => Math.min(attempt * 500, 5_000),
  })
}
