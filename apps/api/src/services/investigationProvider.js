import { env } from '../config/env.js'
import { GoogleGenAI } from '@google/genai'

const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const REQUEST_TIMEOUT_MS = 20_000
const MAX_OUTPUT_CHARS = 20_000
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'

export class InvestigationProviderError extends Error {
  constructor(message, { statusCode = 503, code = 'AI_PROVIDER_UNAVAILABLE', retryable = true } = {}) {
    super(message)
    this.name = 'InvestigationProviderError'
    this.statusCode = statusCode
    this.code = code
    this.retryable = retryable
  }
}

function invalidProviderOutput() {
  return new InvestigationProviderError('The investigation provider returned an unusable result.', {
    statusCode: 502,
    code: 'AI_OUTPUT_INVALID',
    retryable: false,
  })
}

function extractOutputText(response) {
  if (!response || response.status !== 'completed' || !Array.isArray(response.output)) throw invalidProviderOutput()
  const content = response.output.filter((item) => item?.type === 'message').flatMap((item) => Array.isArray(item.content) ? item.content : [])
  if (content.some((part) => part?.type === 'refusal')) throw invalidProviderOutput()
  const text = content.filter((part) => part?.type === 'output_text' && typeof part.text === 'string').map((part) => part.text).join('')
  if (!text || text.length > MAX_OUTPUT_CHARS) throw invalidProviderOutput()
  return text
}

function classifyProviderFailure(response, providerError) {
  const code = typeof providerError?.code === 'string' ? providerError.code.toLowerCase() : ''
  const type = typeof providerError?.type === 'string' ? providerError.type.toLowerCase() : ''
  if (code === 'insufficient_quota' || code === 'billing_hard_limit_reached') {
    return new InvestigationProviderError('The AI provider account has no available API quota.', {
      statusCode: 503, code: 'AI_PROVIDER_BILLING', retryable: false,
    })
  }
  if (response.status === 401 || response.status === 403 || code === 'invalid_api_key') {
    return new InvestigationProviderError('The AI provider rejected the configured server credentials.', {
      statusCode: 503, code: 'AI_CREDENTIALS_REJECTED', retryable: false,
    })
  }
  if (response.status === 404 || code === 'model_not_found') {
    return new InvestigationProviderError('The AI provider could not find or access the configured model.', {
      statusCode: 503, code: 'AI_MODEL_UNAVAILABLE', retryable: false,
    })
  }
  if (response.status === 429) {
    return new InvestigationProviderError('The AI provider is rate limiting requests. Retry later.', {
      statusCode: 429, code: 'AI_PROVIDER_RATE_LIMITED', retryable: true,
    })
  }
  if (code === 'invalid_json_schema' || code === 'unsupported_value' || type === 'invalid_request_error') {
    return new InvestigationProviderError('The AI provider rejected the investigation request format.', {
      statusCode: 502, code: 'AI_REQUEST_INVALID', retryable: false,
    })
  }
  return null
}

export function createOpenAIResponsesProvider({
  apiKey = env.AI_API_KEY,
  model = env.AI_MODEL,
  baseUrl = env.AI_BASE_URL ?? DEFAULT_BASE_URL,
  fetchImpl = globalThis.fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
} = {}) {
  const normalizedBaseUrl = String(baseUrl).replace(/\/+$/, '')
  return {
    name: 'openai-responses-compatible',
    model: model ?? null,
    isConfigured: () => Boolean(apiKey && model && typeof fetchImpl === 'function'),
    async generate({ instructions, input, schema }) {
      if (!apiKey || !model) {
        throw new InvestigationProviderError('AI investigation is not configured on this server.', {
          statusCode: 503,
          code: 'AI_NOT_CONFIGURED',
          retryable: false,
        })
      }
      if (typeof fetchImpl !== 'function') throw invalidProviderOutput()

      let response
      try {
        response = await fetchImpl(`${normalizedBaseUrl}/responses`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            instructions,
            input,
            max_output_tokens: 1_200,
            store: false,
            text: { format: { type: 'json_schema', name: 'veyra_incident_investigation', strict: true, schema } },
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (error) {
        const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError'
        throw new InvestigationProviderError(timedOut ? 'The AI provider request timed out.' : 'The AI provider could not be reached.', {
          statusCode: timedOut ? 504 : 503,
          code: timedOut ? 'AI_PROVIDER_TIMEOUT' : 'AI_PROVIDER_UNAVAILABLE',
          retryable: true,
        })
      }

      if (!response.ok) {
        let providerError
        try {
          const body = await response.json()
          providerError = body?.error
        } catch {
          // Provider error bodies are diagnostic input only; never expose or log their messages.
        }
        const classified = classifyProviderFailure(response, providerError)
        if (classified) throw classified
        if (response.status >= 500 || response.status === 408) {
          throw new InvestigationProviderError('The AI provider is temporarily unavailable.', {
            statusCode: 503,
            code: 'AI_PROVIDER_UNAVAILABLE',
            retryable: true,
          })
        }
        throw new InvestigationProviderError('The AI provider rejected the configured investigation request.', {
          statusCode: 502,
          code: 'AI_PROVIDER_REJECTED',
          retryable: false,
        })
      }

      let providerResponse
      try {
        providerResponse = await response.json()
      } catch {
        throw invalidProviderOutput()
      }
      return extractOutputText(providerResponse)
    },
  }
}

function classifyGeminiFailure(error) {
  const status = Number(error?.status ?? error?.statusCode)
  const message = typeof error?.message === 'string' ? error.message.toLowerCase() : ''
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || status === 408) {
    return new InvestigationProviderError('The AI provider request timed out.', {
      statusCode: 504, code: 'AI_PROVIDER_TIMEOUT', retryable: true,
    })
  }
  if (status === 401 || status === 403) {
    return new InvestigationProviderError('The AI provider rejected the configured server credentials.', {
      statusCode: 503, code: 'AI_CREDENTIALS_REJECTED', retryable: false,
    })
  }
  if (status === 404) {
    return new InvestigationProviderError('The AI provider could not find or access the configured model.', {
      statusCode: 503, code: 'AI_MODEL_UNAVAILABLE', retryable: false,
    })
  }
  if (status === 429 && /(quota|billing|resource_exhausted|limit: 0)/i.test(message)) {
    return new InvestigationProviderError('The Gemini API quota is exhausted. Check the project quota or billing configuration.', {
      statusCode: 503, code: 'AI_PROVIDER_BILLING', retryable: false,
    })
  }
  if (status === 429) {
    return new InvestigationProviderError('The AI provider is rate limiting requests. Retry later.', {
      statusCode: 429, code: 'AI_PROVIDER_RATE_LIMITED', retryable: true,
    })
  }
  if (status === 400) {
    return new InvestigationProviderError('The AI provider rejected the investigation request format.', {
      statusCode: 502, code: 'AI_REQUEST_INVALID', retryable: false,
    })
  }
  if (status >= 500 || !Number.isFinite(status)) {
    return new InvestigationProviderError('The AI provider is temporarily unavailable.', {
      statusCode: 503, code: 'AI_PROVIDER_UNAVAILABLE', retryable: true,
    })
  }
  return new InvestigationProviderError('The AI provider rejected the investigation request.', {
    statusCode: 502, code: 'AI_PROVIDER_REJECTED', retryable: false,
  })
}

export function createGeminiProvider({
  apiKey = env.GEMINI_API_KEY,
  model = env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
  timeoutMs = REQUEST_TIMEOUT_MS,
  clientFactory = (key) => new GoogleGenAI({
    apiKey: key,
    httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 1 } },
  }),
} = {}) {
  const client = apiKey ? clientFactory(apiKey) : null
  return {
    name: 'gemini',
    model: model ?? null,
    isConfigured: () => Boolean(apiKey && model && client?.models?.generateContent),
    async generate({ instructions, input, schema }) {
      if (!apiKey || !model || !client?.models?.generateContent) {
        throw new InvestigationProviderError('AI investigation is not configured on this server.', {
          statusCode: 503, code: 'AI_NOT_CONFIGURED', retryable: false,
        })
      }

      let response
      try {
        response = await client.models.generateContent({
          model,
          contents: input,
          config: {
            systemInstruction: instructions,
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
            maxOutputTokens: 1_200,
            temperature: 0.1,
            httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 1 } },
            abortSignal: AbortSignal.timeout(timeoutMs),
          },
        })
      } catch (error) {
        throw classifyGeminiFailure(error)
      }

      let text
      try {
        text = response?.text
      } catch {
        throw invalidProviderOutput()
      }
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_OUTPUT_CHARS) throw invalidProviderOutput()
      return text
    },
  }
}

export function createInvestigationProvider({ provider = env.AI_PROVIDER, ...options } = {}) {
  if (provider === 'gemini') return createGeminiProvider(options)
  if (provider === 'openai') return createOpenAIResponsesProvider(options)
  throw new InvestigationProviderError('The configured AI provider is not supported.', {
    statusCode: 503, code: 'AI_NOT_CONFIGURED', retryable: false,
  })
}

export const INVESTIGATION_RESPONSE_JSON_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['hypotheses', 'recommendations'],
  properties: {
    hypotheses: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claim', 'explanation', 'confidence', 'evidenceRefs'],
        properties: {
          claim: { type: 'string' },
          explanation: { type: 'string' },
          confidence: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'] },
          evidenceRefs: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    recommendations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['step', 'priority', 'evidenceRefs'],
        properties: {
          step: { type: 'string' },
          priority: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
          evidenceRefs: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
})
