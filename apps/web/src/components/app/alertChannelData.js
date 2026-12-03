const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function parseRecipientInput(value) {
  return String(value ?? '')
    .split(/[\n,]+/)
    .map((recipient) => recipient.trim().toLowerCase())
    .filter(Boolean)
}

export function validateEmailChannelForm({ name, recipientInput, fromName }) {
  const errors = {}
  const normalizedName = String(name ?? '').trim()
  const recipients = parseRecipientInput(recipientInput)
  const normalizedFromName = String(fromName ?? '').trim()

  if (!normalizedName) errors.name = 'Enter a channel name.'
  else if (normalizedName.length > 120) errors.name = 'Channel name must be 120 characters or fewer.'
  if (recipients.length === 0) errors.recipients = 'Enter at least one recipient email address.'
  else if (recipients.length > 50) errors.recipients = 'A channel can have at most 50 recipients.'
  else if (recipients.some((recipient) => !EMAIL_PATTERN.test(recipient))) errors.recipients = 'Enter valid email addresses, separated by commas or new lines.'
  else if (new Set(recipients).size !== recipients.length) errors.recipients = 'Recipient email addresses must be unique.'
  if (normalizedFromName.length > 100) errors.fromName = 'Sender name must be 100 characters or fewer.'
  else if (/[\r\n]/.test(normalizedFromName)) errors.fromName = 'Sender name cannot contain line breaks.'

  return {
    errors,
    value: {
      name: normalizedName,
      configuration: {
        recipients,
        ...(normalizedFromName ? { fromName: normalizedFromName } : {}),
      },
    },
  }
}

export function toEmailChannelView(record) {
  const configuration = record?.configuration && typeof record.configuration === 'object'
    ? record.configuration
    : {}
  return {
    id: record?.id,
    workspaceId: record?.workspaceId,
    name: record?.name ?? '',
    type: record?.type ?? 'EMAIL',
    configuration: {
      recipients: Array.isArray(configuration.recipients)
        ? configuration.recipients.filter((recipient) => typeof recipient === 'string')
        : [],
      ...(typeof configuration.fromName === 'string' ? { fromName: configuration.fromName } : {}),
    },
    enabled: record?.enabled === true,
    createdAt: record?.createdAt ?? null,
    updatedAt: record?.updatedAt ?? null,
  }
}

export function getAlertChannelListState({ workspaceId, loading, error, channels }) {
  if (!workspaceId) return 'no-workspace'
  if (loading) return 'loading'
  if (error) return 'error'
  return channels.length === 0 ? 'empty' : 'ready'
}

export async function fetchEmailChannels(workspaceId, request) {
  const query = new URLSearchParams({ workspaceId })
  const response = await request(`alert-channels?${query.toString()}`)
  return Array.isArray(response?.alertChannels)
    ? response.alertChannels.map(toEmailChannelView)
    : []
}

export function createEmailChannel(workspaceId, value, request) {
  return request('alert-channels', {
    method: 'POST',
    body: { workspaceId, ...value },
  })
}

export function updateEmailChannel(channelId, value, request) {
  return request(`alert-channels/${encodeURIComponent(channelId)}`, {
    method: 'PUT',
    body: value,
  })
}

export function disableEmailChannel(channelId, request) {
  return request(`alert-channels/${encodeURIComponent(channelId)}/disable`, { method: 'POST' })
}

export function formatAlertChannelApiError(error, fallback) {
  if (error?.status === 400 && Array.isArray(error.details) && error.details.length > 0) {
    return error.details
      .map(({ path, message }) => [path, message].filter((part) => typeof part === 'string' && part.length > 0).join(': '))
      .filter(Boolean)
      .join(' ')
      .slice(0, 400)
  }
  if (error?.status === 401) return 'Your session has expired. Sign in again to manage alert channels.'
  if (error?.status === 404) return 'This channel or workspace is no longer available. Refresh the page and try again.'
  if ([502, 503, 504].includes(error?.status) || error instanceof TypeError) {
    return 'The service is temporarily unavailable. Check your connection and retry.'
  }
  if (error?.status && error.status < 500 && typeof error.message === 'string' && error.message.length > 0) {
    return error.message.slice(0, 400)
  }
  return fallback
}
