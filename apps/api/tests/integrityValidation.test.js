import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { validateRequest } from '../src/middleware/validateRequest.js'
import { monitorCheckMeasurementSchema, monitorConfigurationSchema, userEmailSchema } from '../src/validation/monitorSchemas.js'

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

test('monitor configuration request validation aligns with positive PostgreSQL integer constraints', async () => {
  const app = express()
  app.use(express.json())
  app.post('/monitors', validateRequest({ body: monitorConfigurationSchema }), (req, res) => res.json(req.validated.body))
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ code: error.code }))

  await withServer(app, async (baseUrl) => {
    const valid = await fetch(`${baseUrl}/monitors`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ checkIntervalSeconds: 30, timeoutSeconds: 5, failureThreshold: 2, recoveryThreshold: 1 }),
    })
    assert.equal(valid.status, 200)
    assert.deepEqual(await valid.json(), { checkIntervalSeconds: 30, timeoutSeconds: 5, failureThreshold: 2, recoveryThreshold: 1 })

    const invalid = await fetch(`${baseUrl}/monitors`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ checkIntervalSeconds: 0, timeoutSeconds: -1, failureThreshold: 1.5, recoveryThreshold: 1 }),
    })
    assert.equal(invalid.status, 400)
    assert.equal((await invalid.json()).code, 'VALIDATION_ERROR')
  })
})

test('monitor check measurements permit absent responses but reject invalid latency and HTTP codes', () => {
  assert.equal(monitorCheckMeasurementSchema.safeParse({ latencyMs: 0, responseStatusCode: 200 }).success, true)
  assert.equal(monitorCheckMeasurementSchema.safeParse({ latencyMs: null, responseStatusCode: null }).success, true)
  assert.equal(monitorCheckMeasurementSchema.safeParse({ latencyMs: -1 }).success, false)
  assert.equal(monitorCheckMeasurementSchema.safeParse({ responseStatusCode: 99 }).success, false)
  assert.equal(monitorCheckMeasurementSchema.safeParse({ responseStatusCode: 600 }).success, false)
})

test('email validation trims and normalizes addresses to lowercase', () => {
  assert.equal(userEmailSchema.parse('  VEYRA.Team@Example.com  '), 'veyra.team@example.com')
})
