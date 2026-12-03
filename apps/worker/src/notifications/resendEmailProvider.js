const RESEND_ENDPOINT = 'https://api.resend.com/emails'

export class EmailDeliveryError extends Error {
  constructor(message, { retryable, failureCode, cause } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'EmailDeliveryError'
    this.retryable = Boolean(retryable)
    this.failureCode = failureCode ?? 'EMAIL_DELIVERY_FAILED'
  }
}

export function createResendEmailProvider({ apiKey, from, fetchImpl = globalThis.fetch, timeoutMs = 10_000 }) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('RESEND_API_KEY is required for email delivery.')
  const sender = typeof from === 'string' ? from.trim() : ''
  const senderAddress = sender.match(/<([^<>\s]+)>$/)?.[1] ?? sender
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(senderAddress) || /[\r\n]/.test(sender)) {
    throw new Error('EMAIL_FROM must be a valid sender identity.')
  }
  if (typeof fetchImpl !== 'function') throw new Error('Email delivery requires fetch support.')

  return {
    async send(message, { idempotencyKey }) {
      if (typeof idempotencyKey !== 'string' || !idempotencyKey || idempotencyKey.length > 256) {
        throw new EmailDeliveryError('Email idempotency key is invalid.', { failureCode: 'INVALID_IDEMPOTENCY_KEY' })
      }
      let response
      try {
        response = await fetchImpl(RESEND_ENDPOINT, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({
            from: message.from ?? from,
            to: message.to,
            subject: message.subject,
            html: message.html,
            text: message.text,
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (cause) {
        throw new EmailDeliveryError('Email provider request failed.', {
          retryable: true,
          failureCode: cause?.name === 'TimeoutError' ? 'EMAIL_PROVIDER_TIMEOUT' : 'EMAIL_PROVIDER_NETWORK_ERROR',
        })
      }

      if (response.ok) return { accepted: true }
      let providerErrorName
      if (response.status === 409) {
        try {
          const body = await response.json()
          providerErrorName = body?.name ?? body?.error?.name
        } catch { /* response body is intentionally not logged */ }
      }
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500
        || (response.status === 409 && providerErrorName === 'concurrent_idempotent_requests')
      throw new EmailDeliveryError('Email provider rejected the message.', {
        retryable,
        failureCode: `EMAIL_PROVIDER_HTTP_${response.status}`,
      })
    },
  }
}
