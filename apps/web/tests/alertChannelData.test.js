import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createEmailChannel,
  disableEmailChannel,
  fetchEmailChannels,
  formatAlertChannelApiError,
  getAlertChannelListState,
  parseRecipientInput,
  toEmailChannelView,
  updateEmailChannel,
  validateEmailChannelForm,
} from '../src/components/app/alertChannelData.js'
import { apiRequest } from '../src/lib/apiClient.js'

test('lists only safe channel fields for the requested workspace', async () => {
  let requestedPath
  const channels = await fetchEmailChannels('workspace-1', async (path) => {
    requestedPath = path
    return { alertChannels: [{
      id: 'channel-1', workspaceId: 'workspace-1', name: 'On-call', type: 'EMAIL',
      configuration: { recipients: ['ops@example.com'], fromName: 'VEYRA', smtpPassword: 'must-not-render' },
      secretRef: 'must-not-render', enabled: false,
    }] }
  })

  assert.equal(requestedPath, 'alert-channels?workspaceId=workspace-1')
  assert.deepEqual(channels[0], {
    id: 'channel-1', workspaceId: 'workspace-1', name: 'On-call', type: 'EMAIL',
    configuration: { recipients: ['ops@example.com'], fromName: 'VEYRA' },
    enabled: false, createdAt: null, updatedAt: null,
  })
  assert.equal(JSON.stringify(channels).includes('must-not-render'), false)
})

test('creates and updates email channels with the backend request contract', async () => {
  const value = { name: 'Primary', configuration: { recipients: ['a@example.com', 'b@example.com'] } }
  const calls = []
  const request = async (path, options) => { calls.push({ path, options }); return { alertChannel: { id: 'saved' } } }

  await createEmailChannel('workspace-1', value, request)
  await updateEmailChannel('channel/1', value, request)

  assert.deepEqual(calls, [
    { path: 'alert-channels', options: { method: 'POST', body: { workspaceId: 'workspace-1', ...value } } },
    { path: 'alert-channels/channel%2F1', options: { method: 'PUT', body: value } },
  ])
})

test('disables a channel through the existing endpoint', async () => {
  let call
  await disableEmailChannel('channel-1', async (path, options) => { call = { path, options }; return { alertChannel: { enabled: false } } })
  assert.deepEqual(call, { path: 'alert-channels/channel-1/disable', options: { method: 'POST' } })
})

test('parses, normalizes and validates multiple recipients and optional sender name', () => {
  assert.deepEqual(parseRecipientInput(' OPS@example.com,\nteam@example.com '), ['ops@example.com', 'team@example.com'])
  const result = validateEmailChannelForm({
    name: ' Primary ',
    recipientInput: ' OPS@example.com,\nteam@example.com ',
    fromName: ' VEYRA Alerts ',
  })
  assert.deepEqual(result.errors, {})
  assert.deepEqual(result.value, {
    name: 'Primary',
    configuration: { recipients: ['ops@example.com', 'team@example.com'], fromName: 'VEYRA Alerts' },
  })
})

test('rejects missing, malformed, duplicate, excessive recipients and invalid channel fields', () => {
  const missing = validateEmailChannelForm({ name: '', recipientInput: '', fromName: '' })
  assert.equal(missing.errors.name, 'Enter a channel name.')
  assert.equal(missing.errors.recipients, 'Enter at least one recipient email address.')

  const malformed = validateEmailChannelForm({ name: 'Ops', recipientInput: 'not-an-email', fromName: '' })
  assert.match(malformed.errors.recipients, /valid email addresses/)

  const duplicates = validateEmailChannelForm({ name: 'Ops', recipientInput: 'ops@example.com, OPS@example.com', fromName: '' })
  assert.match(duplicates.errors.recipients, /unique/)

  const tooMany = validateEmailChannelForm({ name: 'Ops', recipientInput: Array.from({ length: 51 }, (_, index) => `user${index}@example.com`).join(','), fromName: '' })
  assert.match(tooMany.errors.recipients, /at most 50/)

  const unsafe = validateEmailChannelForm({ name: 'x'.repeat(121), recipientInput: 'ops@example.com', fromName: 'First\nSecond' })
  assert.match(unsafe.errors.name, /120 characters/)
  assert.match(unsafe.errors.fromName, /line breaks/)
})

test('list state distinguishes loading, empty, errors, ready and missing workspace', () => {
  assert.equal(getAlertChannelListState({ workspaceId: null, loading: true, error: '', channels: [] }), 'no-workspace')
  assert.equal(getAlertChannelListState({ workspaceId: 'workspace-1', loading: true, error: '', channels: [] }), 'loading')
  assert.equal(getAlertChannelListState({ workspaceId: 'workspace-1', loading: false, error: 'unavailable', channels: [] }), 'error')
  assert.equal(getAlertChannelListState({ workspaceId: 'workspace-1', loading: false, error: '', channels: [] }), 'empty')
  assert.equal(getAlertChannelListState({ workspaceId: 'workspace-1', loading: false, error: '', channels: [{ id: 'channel-1' }] }), 'ready')
})

test('API errors show validation, expired-session and temporary-service feedback safely', () => {
  assert.equal(formatAlertChannelApiError({ status: 400, details: [{ path: 'configuration.recipients', message: 'Invalid email' }] }, 'fallback'), 'configuration.recipients: Invalid email')
  assert.match(formatAlertChannelApiError({ status: 401 }, 'fallback'), /session has expired/)
  assert.match(formatAlertChannelApiError({ status: 503 }, 'fallback'), /temporarily unavailable/)
  assert.equal(formatAlertChannelApiError({ status: 500, message: 'database secret details' }, 'fallback'), 'fallback')
})

test('API client sends credentials for alert-channel requests', async () => {
  const originalFetch = globalThis.fetch
  let requestOptions
  globalThis.fetch = async (_url, options) => {
    requestOptions = options
    return new Response(JSON.stringify({ alertChannels: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    await fetchEmailChannels('workspace-1', apiRequest)
    assert.equal(requestOptions.credentials, 'include')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('channel mapping preserves backend disabled state instead of assuming enabled', () => {
  assert.equal(toEmailChannelView({ id: 'c', enabled: false }).enabled, false)
})
