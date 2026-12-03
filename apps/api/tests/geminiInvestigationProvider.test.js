import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createGeminiProvider,
  createInvestigationProvider,
  DEFAULT_GEMINI_MODEL,
  INVESTIGATION_RESPONSE_JSON_SCHEMA,
  InvestigationProviderError,
} from '../src/services/investigationProvider.js'
import { parseEnv } from '../src/config/env.js'
import { investigateIncident } from '../src/services/incidentInvestigationService.js'

const jsonResult = JSON.stringify({
  hypotheses: [{ claim: 'The endpoint returned an error.', explanation: 'The persisted check records HTTP 503.', confidence: 'MEDIUM', evidenceRefs: ['check:check-1'] }],
  recommendations: [{ step: 'Inspect the upstream service for this time window.', priority: 'HIGH', evidenceRefs: ['check:check-1'] }],
})

function mockClient(response) {
  const calls = []
  return {
    calls,
    client: { models: { async generateContent(parameters) { calls.push(parameters); return typeof response === 'function' ? response() : response } } },
  }
}

test('Gemini provider requests bounded JSON structured output from the configured model', async () => {
  const { client, calls } = mockClient({ text: jsonResult })
  const provider = createGeminiProvider({ apiKey: 'test-key', model: DEFAULT_GEMINI_MODEL, clientFactory: () => client })
  const raw = await provider.generate({ instructions: 'evidence only', input: '{"evidence":[]}', schema: INVESTIGATION_RESPONSE_JSON_SCHEMA })
  assert.equal(raw, jsonResult)
  assert.equal(provider.name, 'gemini')
  assert.equal(calls[0].model, 'gemini-3.5-flash-lite')
  assert.equal(calls[0].config.responseMimeType, 'application/json')
  assert.deepEqual(calls[0].config.responseJsonSchema, INVESTIGATION_RESPONSE_JSON_SCHEMA)
  assert.equal(calls[0].config.maxOutputTokens, 1200)
  assert.equal(calls[0].config.httpOptions.retryOptions.attempts, 1)
})

test('Gemini provider classifies malformed response and missing credentials safely', async () => {
  for (const response of [{ text: '' }, Object.defineProperty({}, 'text', { get() { throw new Error('private parse detail') } })]) {
    const malformed = createGeminiProvider({ apiKey: 'test-key', clientFactory: () => ({ models: { async generateContent() { return response } } }) })
    await assert.rejects(malformed.generate({}), (error) => error.code === 'AI_OUTPUT_INVALID' && !error.message.includes('private'))
  }
  const missing = createGeminiProvider({ apiKey: '', model: DEFAULT_GEMINI_MODEL })
  assert.equal(missing.isConfigured(), false)
  await assert.rejects(missing.generate({}), (error) => error.code === 'AI_NOT_CONFIGURED' && !error.message.includes('key'))
})

test('Gemini provider maps quota, rate limiting, auth, timeout and temporary errors without exposing provider details', async () => {
  const failures = [
    [{ status: 429, message: 'RESOURCE_EXHAUSTED quota details must stay private' }, 'AI_PROVIDER_BILLING'],
    [{ status: 429, message: 'Too many requests' }, 'AI_PROVIDER_RATE_LIMITED'],
    [{ status: 403, message: 'secret credential detail' }, 'AI_CREDENTIALS_REJECTED'],
    [{ name: 'TimeoutError', message: 'secret timeout detail' }, 'AI_PROVIDER_TIMEOUT'],
    [{ status: 503, message: 'private upstream detail' }, 'AI_PROVIDER_UNAVAILABLE'],
  ]
  for (const [failure, expectedCode] of failures) {
    const provider = createGeminiProvider({ apiKey: 'test-key', clientFactory: () => ({ models: { async generateContent() { throw failure } } }) })
    await assert.rejects(provider.generate({}), (error) => error instanceof InvestigationProviderError
      && error.code === expectedCode
      && !error.message.includes('private')
      && !error.message.includes('secret'))
  }
})

test('provider selection chooses Gemini explicitly and retains OpenAI as the default and fallback', () => {
  assert.equal(createInvestigationProvider({ provider: 'gemini', apiKey: '', model: DEFAULT_GEMINI_MODEL }).name, 'gemini')
  assert.equal(createInvestigationProvider({ provider: 'openai', apiKey: 'test-key', model: 'test-model' }).name, 'openai-responses-compatible')
  assert.equal(createInvestigationProvider({ provider: 'openai', apiKey: '', model: '' }).name, 'openai-responses-compatible')
  assert.throws(() => createInvestigationProvider({ provider: 'unsupported' }), { code: 'AI_NOT_CONFIGURED' })
})

test('environment parsing supports Gemini selection and keeps its credential optional', () => {
  const common = {
    DATABASE_URL: 'postgresql://localhost/veyra',
    DIRECT_URL: 'postgresql://localhost/veyra',
    AI_PROVIDER: 'gemini',
    GEMINI_API_KEY: '',
    GEMINI_MODEL: 'gemini-3.5-flash-lite',
  }
  const parsed = parseEnv(common)
  assert.equal(parsed.AI_PROVIDER, 'gemini')
  assert.equal(parsed.GEMINI_API_KEY, undefined)
  assert.equal(parsed.GEMINI_MODEL, 'gemini-3.5-flash-lite')
  assert.equal(parseEnv({ ...common, AI_PROVIDER: undefined }).AI_PROVIDER, 'openai')
  assert.throws(() => parseEnv({ ...common, AI_PROVIDER: 'other' }), /AI_PROVIDER/)
})

test('Gemini malformed JSON and invented evidence citations still fail Veyra validation', async () => {
  const incidentId = '44444444-4444-4444-8444-444444444444'
  const now = new Date('2026-11-20T12:00:00.000Z')
  const analysisRows = []
  const incident = {
    id: incidentId, workspaceId: '11111111-1111-4111-8111-111111111111', monitorId: 'monitor-1',
    title: 'Origin error', severity: 'HIGH', status: 'OPEN', openedAt: now, acknowledgedAt: null, resolvedAt: null,
    monitor: { id: 'monitor-1', name: 'API monitor', status: 'ACTIVE' },
  }
  const prisma = {
    incident: { async findFirst() { return incident }, async findMany() { return [] } },
    monitorCheck: { async findMany() { return [{ id: 'check-1', status: 'FAILED', checkedAt: now, latencyMs: 500, responseStatusCode: 503, failureCode: 'HTTP_STATUS' }] } },
    incidentEvent: { async findMany() { return [] } },
    async $transaction(callback) {
      return callback({
        async $executeRaw() { return 1 },
        aIIncidentAnalysis: {
          async findFirst() { return analysisRows.at(-1) ?? null },
          async create({ data, select }) {
            const row = { id: `analysis-${analysisRows.length + 1}`, createdAt: now, ...data }
            analysisRows.push(row)
            return Object.fromEntries(Object.keys(select).map((key) => [key, row[key]]))
          },
        },
      })
    },
    aIIncidentAnalysis: {
      async update({ where, data }) { Object.assign(analysisRows.find((row) => row.id === where.id), data) },
    },
  }
  for (const responseText of ['not-json', JSON.stringify({ hypotheses: [{ claim: 'Maybe', explanation: 'Unsupported citation.', confidence: 'LOW', evidenceRefs: ['invented-id'] }], recommendations: [{ step: 'Inspect.', priority: 'LOW', evidenceRefs: [`incident:${incidentId}`] }] })]) {
    const gemini = createGeminiProvider({ apiKey: 'test-key', clientFactory: () => ({ models: { async generateContent() { return { text: responseText } } } }) })
    await assert.rejects(investigateIncident(prisma, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', incidentId, gemini, now), { code: 'AI_OUTPUT_INVALID' })
    assert.equal(analysisRows.at(-1).status, 'FAILED')
  }
})
