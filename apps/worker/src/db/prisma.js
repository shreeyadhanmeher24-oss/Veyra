import { workerEnv } from '../config/env.js'

let clientPromise

export async function getPrismaClient() {
  if (!clientPromise) {
    clientPromise = Promise.all([
      import('@prisma/adapter-pg'),
      import('../../../api/src/generated/prisma/client.ts'),
    ]).then(([adapterModule, clientModule]) => {
      const adapter = new adapterModule.PrismaPg({
        connectionString: workerEnv.DATABASE_URL,
        max: 3,
        connectionTimeoutMillis: 2_000,
      })
      return new clientModule.PrismaClient({ adapter })
    }).catch((error) => {
      clientPromise = undefined
      throw error
    })
  }

  return clientPromise
}

export async function disconnectDatabase() {
  if (!clientPromise) return
  try {
    const client = await clientPromise
    await client.$disconnect()
  } finally {
    clientPromise = undefined
  }
}
