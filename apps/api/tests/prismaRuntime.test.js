import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { disconnectDatabase } from '../src/db/prisma.js'

test('Express exposes the shared lazy Prisma Client singleton', async () => {
  const app = createApp({ requestLogger: (_req, _res, next) => next() })
  const getClient = app.locals.getPrismaClient

  assert.equal(typeof getClient, 'function')

  try {
    const [first, second] = await Promise.all([getClient(), getClient()])
    assert.ok(first)
    assert.strictEqual(first, second)
  } finally {
    await disconnectDatabase()
  }
})
