import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { z } from 'zod'
import { createApp } from '../src/app.js'
import { createErrorHandler, errorHandler } from '../src/middleware/errorHandler.js'
import { validateRequest } from '../src/middleware/validateRequest.js'
import { env, parseEnv } from '../src/config/env.js'
import { checkDatabaseConnection } from '../src/db/prisma.js'

async function withServer(app, run) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  try {
    await run(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

const quietRequestLogger = (_req, _res, next) => next()

test('environment configuration accepts defaults and rejects unsafe or invalid values without echoing secrets', () => {
  const urls = {
    DATABASE_URL: 'postgresql://pooler.example.invalid:5432/veyra?sslmode=require',
    DIRECT_URL: 'postgresql://direct.example.invalid:5432/veyra?sslmode=require',
  }
  const parsed = parseEnv(urls)
  assert.equal(parsed.PORT, 4000)
  assert.equal(parsed.NODE_ENV, 'development')
  assert.equal(parsed.FRONTEND_URL, 'http://localhost:5173')
  assert.throws(() => parseEnv({}), (error) => error.message.includes('DATABASE_URL') && error.message.includes('DIRECT_URL'))
  assert.throws(() => parseEnv({ ...urls, PORT: '70000' }), /PORT: Too big/)
  assert.throws(() => parseEnv({ ...urls, FRONTEND_URL: 'https://veyra.example/path' }), /FRONTEND_URL: FRONTEND_URL must be an HTTP or HTTPS origin/)
  assert.throws(() => parseEnv({ ...urls, DIRECT_URL: 'https://invalid.example' }), (error) => {
    assert.equal(error.message.includes('invalid.example'), false)
    return error.message.includes('DIRECT_URL must be a PostgreSQL connection URL')
  })
})

test('liveness works without querying PostgreSQL and returns service metadata', async () => {
  let readinessCalls = 0
  const app = createApp({
    version: 'test-version',
    checkDatabase: async () => { readinessCalls += 1; throw new Error('must not run on liveness') },
    requestLogger: quietRequestLogger,
  })

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`)
    const body = await response.json()

    assert.equal(response.status, 200)
    assert.equal(body.application, 'VEYRA')
    assert.equal(body.status, 'ok')
    assert.equal(body.version, 'test-version')
    assert.equal(Number.isNaN(Date.parse(body.timestamp)), false)
    assert.equal(readinessCalls, 0)
  })
})

test('readiness returns ready only when the dependency check succeeds', async () => {
  const app = createApp({
    checkDatabase: async () => ({ status: 'ready' }),
    requestLogger: quietRequestLogger,
  })

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health/ready`)
    const body = await response.json()
    assert.equal(response.status, 200)
    assert.equal(body.status, 'ready')
    assert.deepEqual(body.dependencies.database, { status: 'ready' })
  })
})

test('readiness reflects a database outage and subsequent recovery', async () => {
  let databaseAvailable = false
  const app = createApp({
    checkDatabase: async () => ({ status: databaseAvailable ? 'ready' : 'unavailable' }),
    requestLogger: quietRequestLogger,
  })

  await withServer(app, async (baseUrl) => {
    const unavailable = await fetch(`${baseUrl}/api/v1/health/ready`)
    assert.equal(unavailable.status, 503)
    assert.deepEqual((await unavailable.json()).dependencies.database, { status: 'unavailable' })

    databaseAvailable = true
    const recovered = await fetch(`${baseUrl}/api/v1/health/ready`)
    assert.equal(recovered.status, 200)
    assert.deepEqual((await recovered.json()).dependencies.database, { status: 'ready' })
  })
})

test('recognized database connection errors map to a safe retryable 503', async () => {
  const app = express()
  app.get('/database', (_req, _res, next) => next(Object.assign(
    new Error('private postgres://user:secret@db.invalid/socket failure'),
    { code: 'EACCES' },
  )))
  app.use(createErrorHandler({ nodeEnv: 'development' }))

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/database`)
    const body = await response.json()
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('retry-after'), '1')
    assert.equal(body.error.code, 'DATABASE_UNAVAILABLE')
    assert.match(body.error.message, /temporarily unable/)
    assert.equal(JSON.stringify(body).includes('secret'), false)
    assert.equal(JSON.stringify(body).includes('db.invalid'), false)
    assert.equal(Object.hasOwn(body.error, 'debug'), false)
  })
})

test('database connectivity check runs SELECT 1 using the shared client accessor', async () => {
  let clientRequests = 0
  let queryText
  const result = await checkDatabaseConnection(async () => {
    clientRequests += 1
    return {
      async $queryRaw(strings) {
        queryText = strings.join('?')
        return [{ result: 1 }]
      },
    }
  })

  assert.deepEqual(result, { status: 'ready' })
  assert.equal(clientRequests, 1)
  assert.equal(queryText, 'SELECT 1')
})

test('database connectivity check maps query failures to a safe unavailable status', async () => {
  const result = await checkDatabaseConnection(async () => ({
    async $queryRaw() {
      throw new Error('private connection details must not be returned')
    },
  }))

  assert.deepEqual(result, { status: 'unavailable' })
  assert.equal(JSON.stringify(result).includes('private connection details'), false)
})

test('readiness returns 503 and a safe status when the database check throws', async () => {
  const app = createApp({
    version: 'test-version',
    checkDatabase: async () => { throw new Error('database credentials must not be returned') },
    requestLogger: quietRequestLogger,
  })

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health/ready`)
    const body = await response.json()

    assert.equal(response.status, 503)
    assert.equal(body.status, 'not_ready')
    assert.deepEqual(body.dependencies.database, { status: 'unavailable' })
    assert.equal(JSON.stringify(body).includes('database credentials'), false)
  })
})

test('unconfigured or unavailable PostgreSQL keeps readiness unavailable', async () => {
  const app = createApp({
    checkDatabase: async () => ({ status: 'unconfigured' }),
    requestLogger: quietRequestLogger,
  })

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health/ready`)
    const body = await response.json()
    assert.equal(response.status, 503)
    assert.equal(body.status, 'not_ready')
    assert.deepEqual(body.dependencies.database, { status: 'unconfigured' })
  })

  if (!env.DATABASE_URL) {
    assert.deepEqual(await checkDatabaseConnection(), { status: 'unconfigured' })
  }
})

test('unknown API routes use the JSON 404 handler', async () => {
  const app = createApp({ requestLogger: quietRequestLogger })
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/missing`)
    const body = await response.json()
    assert.equal(response.status, 404)
    assert.equal(body.error.code, 'NOT_FOUND')
  })
})

test('validation middleware returns safe field errors for invalid request data', async () => {
  const app = express()
  app.get('/items', validateRequest({ query: z.object({ limit: z.coerce.number().int().min(1).max(100) }) }), (req, res) => {
    res.json(req.validated.query)
  })
  app.use(errorHandler)

  await withServer(app, async (baseUrl) => {
    const invalid = await fetch(`${baseUrl}/items?limit=0`)
    const invalidBody = await invalid.json()
    assert.equal(invalid.status, 400)
    assert.equal(invalidBody.error.code, 'VALIDATION_ERROR')
    assert.equal(invalidBody.error.details[0].path, 'limit')
    assert.equal(invalidBody.error.debug, undefined)

    const valid = await fetch(`${baseUrl}/items?limit=10`)
    assert.deepEqual(await valid.json(), { limit: 10 })
  })
})

test('malformed JSON receives a safe client error response', async () => {
  const app = createApp({ requestLogger: quietRequestLogger })
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    })
    const body = await response.json()
    assert.equal(response.status, 400)
    assert.equal(body.error.code, 'INVALID_JSON')
    assert.equal(body.error.message, 'Request body must contain valid JSON.')
    assert.equal(body.error.debug, undefined)
  })
})

test('development unexpected failures include safe diagnostic fields', async () => {
  const app = express()
  app.get('/failure', (_req, _res, next) => {
    const error = new Error('Database request failed at postgresql://user:private@db.example.invalid:5432/app?password=secret Authorization: Bearer abc123')
    error.code = 'P1000'
    error.meta = {
      modelName: 'Monitor',
      databaseUrl: 'postgresql://user:private@db.example.invalid/app',
      details: { field: 'workspaceId', password: 'hidden', environment: 'DATABASE_URL=private' },
      headers: { authorization: 'Bearer abc123' },
    }
    next(error)
  })
  app.use(createErrorHandler({ nodeEnv: 'development' }))

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/failure`)
    const body = await response.json()
    assert.equal(response.status, 500)
    assert.equal(body.error.code, 'INTERNAL_ERROR')
    assert.equal(body.error.message, 'An unexpected error occurred.')
    assert.deepEqual(body.error.debug, {
      name: 'Error',
      message: 'Database request failed at [REDACTED_URL] Authorization: [REDACTED]',
      code: 'P1000',
      meta: {
        modelName: 'Monitor',
        details: { field: 'workspaceId' },
      },
    })
    const serialized = JSON.stringify(body.error.debug)
    for (const forbidden of ['private', 'secret', 'hidden', 'abc123', 'databaseUrl', 'headers', 'DATABASE_URL', 'Bearer abc123']) {
      assert.equal(serialized.includes(forbidden), false, forbidden)
    }
    assert.equal(serialized.includes('stack'), false)
  })
})

test('production unexpected failures never include diagnostic details', async () => {
  const app = express()
  app.get('/failure', (_req, _res, next) => {
    const error = new Error('private failure message')
    error.code = 'PRIVATE_CODE'
    error.meta = { private: 'database detail' }
    next(error)
  })
  app.use(createErrorHandler({ nodeEnv: 'production' }))

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/failure`)
    const body = await response.json()
    assert.equal(response.status, 500)
    assert.deepEqual(body.error, {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
    })
    assert.equal(Object.hasOwn(body.error, 'debug'), false)
    assert.equal(JSON.stringify(body).includes('private failure message'), false)
    assert.equal(JSON.stringify(body).includes('PRIVATE_CODE'), false)
  })
})

test('CORS only grants the configured frontend origin', async () => {
  const app = createApp({ requestLogger: quietRequestLogger })
  await withServer(app, async (baseUrl) => {
    const allowed = await fetch(`${baseUrl}/api/v1/health`, { headers: { origin: env.FRONTEND_URL } })
    const blocked = await fetch(`${baseUrl}/api/v1/health`, { headers: { origin: 'https://untrusted.example' } })
    assert.equal(allowed.headers.get('access-control-allow-origin'), env.FRONTEND_URL)
    assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true')
    assert.equal(blocked.headers.get('access-control-allow-origin'), null)
    assert.equal(blocked.headers.get('access-control-allow-credentials'), null)
    assert.equal(allowed.headers.get('x-content-type-options'), 'nosniff')
  })
})
