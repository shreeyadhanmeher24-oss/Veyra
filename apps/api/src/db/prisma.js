import { env } from '../config/env.js'
import { withTransientDatabaseRetry } from './databaseRetry.js'

let clientPromise

export async function getPrismaClient() {
  if (!env.DATABASE_URL) return null
  if (!clientPromise) {
    clientPromise = Promise.all([
      import('@prisma/adapter-pg'),
      import('../generated/prisma/client.ts'),
    ]).then(([adapterModule, clientModule]) => {
      const adapter = new adapterModule.PrismaPg({
        connectionString: env.DATABASE_URL,
        max: 3,
        connectionTimeoutMillis: 2000,
      })
      return new clientModule.PrismaClient({ adapter })
    }).catch((error) => {
      clientPromise = undefined
      throw error
    })
  }
  return clientPromise
}

export async function checkDatabaseConnection(getClient = getPrismaClient, {
  isConfigured = () => Boolean(env.DATABASE_URL),
  retryOptions,
} = {}) {
  if (!isConfigured()) return { status: 'unconfigured' }

  try {
    const client = await getClient()
    if (!client) return { status: 'unconfigured' }
    await withTransientDatabaseRetry(() => client.$queryRaw`SELECT 1`, retryOptions)
    return { status: 'ready' }
  } catch {
    return { status: 'unavailable' }
  }
}

export async function disconnectDatabase() {
  if (!clientPromise) return
  try {
    const client = await clientPromise
    await client?.$disconnect()
  } catch {
    // The API may shut down before an unavailable database can connect.
  }
}
