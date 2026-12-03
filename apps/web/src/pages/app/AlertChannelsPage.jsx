import { useEffect, useRef, useState } from 'react'
import { BellRing, Mail, Plus, X } from 'lucide-react'
import { useAuth } from '../../components/auth/AuthProvider.jsx'
import { PageHeading, Panel } from '../../components/app/AppPrimitives.jsx'
import {
  createEmailChannel,
  disableEmailChannel,
  fetchEmailChannels,
  formatAlertChannelApiError,
  getAlertChannelListState,
  toEmailChannelView,
  updateEmailChannel,
  validateEmailChannelForm,
} from '../../components/app/alertChannelData.js'
import { apiRequest } from '../../lib/apiClient.js'

function ChannelEmptyState({ title, description, icon: Icon }) {
  return <div className="empty-state"><span className="empty-state__icon"><Icon size={19} /></span><h3>{title}</h3><p>{description}</p></div>
}

export default function AlertChannelsPage() {
  const { selectedWorkspaceId, restoreSession } = useAuth()
  const [channels, setChannels] = useState([])
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [showForm, setShowForm] = useState(false)
  const [editingChannel, setEditingChannel] = useState(null)
  const [formError, setFormError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [feedback, setFeedback] = useState('')
  const [pending, setPending] = useState(false)
  const [disablingId, setDisablingId] = useState(null)
  const [confirmDisableId, setConfirmDisableId] = useState(null)
  const operationInFlight = useRef(false)
  const workspaceRef = useRef(selectedWorkspaceId)
  workspaceRef.current = selectedWorkspaceId

  function handleUnauthorized(error) {
    if (error?.status === 401) void restoreSession().catch(() => {})
  }

  useEffect(() => {
    setChannels([])
    setLoadedWorkspaceId(null)
    setFeedback('')
    setFormError('')
    setShowForm(false)
    setEditingChannel(null)
    setConfirmDisableId(null)
  }, [selectedWorkspaceId])

  useEffect(() => {
    let active = true
    const workspaceId = selectedWorkspaceId
    if (!workspaceId) {
      setChannels([])
      setLoadedWorkspaceId(null)
      setLoadError('')
      setLoading(false)
      return () => { active = false }
    }

    setLoading(true)
    setLoadError('')
    async function loadChannels() {
      try {
        const result = await fetchEmailChannels(workspaceId, apiRequest)
        if (!active) return
        setChannels(result.filter((channel) => channel.workspaceId === workspaceId))
        setLoadedWorkspaceId(workspaceId)
        setLoadError('')
      } catch (error) {
        if (!active) return
        handleUnauthorized(error)
        setChannels([])
        setLoadedWorkspaceId(workspaceId)
        setLoadError(formatAlertChannelApiError(error, 'Alert channels could not be loaded. Check your connection and retry.'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadChannels()
    return () => { active = false }
  }, [selectedWorkspaceId, reloadKey])

  function openCreateForm() {
    setEditingChannel(null)
    setFieldErrors({})
    setFormError('')
    setFeedback('')
    setShowForm(true)
  }

  function openEditForm(channel) {
    setEditingChannel(channel)
    setFieldErrors({})
    setFormError('')
    setFeedback('')
    setShowForm(true)
  }

  async function saveChannel(event) {
    event.preventDefault()
    if (!selectedWorkspaceId || operationInFlight.current) return
    const form = new FormData(event.currentTarget)
    const { errors, value } = validateEmailChannelForm({
      name: form.get('name'),
      recipientInput: form.get('recipients'),
      fromName: form.get('fromName'),
    })
    setFieldErrors(errors)
    setFormError('')
    setFeedback('')
    if (Object.keys(errors).length > 0) return

    const workspaceId = selectedWorkspaceId
    const channelId = editingChannel?.id
    operationInFlight.current = true
    setPending(true)
    try {
      if (channelId) await updateEmailChannel(channelId, value, apiRequest)
      else await createEmailChannel(workspaceId, value, apiRequest)
      if (workspaceRef.current === workspaceId) {
        setShowForm(false)
        setEditingChannel(null)
        setFeedback(channelId ? 'Email alert channel updated.' : 'Email alert channel created.')
        setReloadKey((current) => current + 1)
      }
    } catch (error) {
      handleUnauthorized(error)
      if (workspaceRef.current === workspaceId) {
        setFormError(formatAlertChannelApiError(error, 'The alert channel could not be saved. Check your connection and retry.'))
      }
    } finally {
      operationInFlight.current = false
      setPending(false)
    }
  }

  async function disableChannel(channel) {
    if (operationInFlight.current || !channel.enabled) return
    operationInFlight.current = true
    setDisablingId(channel.id)
    setFormError('')
    setFeedback('')
    const workspaceId = selectedWorkspaceId
    try {
      const response = await disableEmailChannel(channel.id, apiRequest)
      if (workspaceRef.current !== workspaceId) return
      if (response?.alertChannel?.workspaceId === workspaceId) {
        const updated = toEmailChannelView(response.alertChannel)
        setChannels((current) => current.map((item) => item.id === updated.id ? updated : item))
      } else {
        setReloadKey((current) => current + 1)
      }
      setConfirmDisableId(null)
      setFeedback('Email alert channel disabled.')
    } catch (error) {
      handleUnauthorized(error)
      if (workspaceRef.current === workspaceId) {
        setFormError(formatAlertChannelApiError(error, 'The alert channel could not be disabled. Check your connection and retry.'))
      }
    } finally {
      operationInFlight.current = false
      setDisablingId(null)
    }
  }

  const visibleChannels = loadedWorkspaceId === selectedWorkspaceId ? channels : []
  const listState = getAlertChannelListState({
    workspaceId: selectedWorkspaceId,
    loading,
    error: loadError,
    channels: visibleChannels,
  })
  const closeForm = () => {
    if (pending) return
    setShowForm(false)
    setEditingChannel(null)
    setFormError('')
    setFieldErrors({})
  }

  return <div className="dashboard-page">
    <PageHeading eyebrow="INCIDENT COMMUNICATION" title="Alert channels" description="Manage email destinations for incident notifications." action={<button type="button" className="app-primary-button" disabled={!selectedWorkspaceId} onClick={openCreateForm}><Plus size={15} /> Add email channel</button>} />
    {!selectedWorkspaceId && <p className="channel-notice" role="status">No accessible workspace is selected. Join or select a workspace to manage its channels.</p>}
    {feedback && <p className="channel-success" role="status">{feedback}</p>}
    {formError && !showForm && <p className="auth-action-error" role="alert">{formError}</p>}
    <div className="channel-notice"><BellRing size={15} /><p><b>Channels are stored in the selected workspace.</b> Notifications may be queued for these destinations. This page does not show queue or delivery status.</p></div>
    <Panel className="empty-panel" eyebrow="DELIVERY DESTINATIONS" title="Email alert channels" action={selectedWorkspaceId && <button type="button" className="app-secondary-button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>Refresh</button>}>
      {listState === 'no-workspace' ? <ChannelEmptyState title="No workspace selected" description="A workspace membership is required to view or manage alert channels." icon={BellRing} />
        : listState === 'loading' ? <p className="monitor-state" role="status" aria-busy="true">Loading alert channels…</p>
          : listState === 'error' ? <div className="monitor-state monitor-state--error" role="alert"><p>{loadError}</p><button type="button" className="app-secondary-button" onClick={() => setReloadKey((current) => current + 1)}>Retry</button></div>
            : listState === 'empty' ? <ChannelEmptyState title="No email channels configured" description="Add an email channel to queue incident notifications for one or more recipients." icon={BellRing} />
              : <div className="channel-list">{visibleChannels.map((channel) => <article key={channel.id}>
                <span className="channel-list__icon"><Mail size={16} /></span>
                <span className="channel-list__details"><b>{channel.name}</b><small>{channel.configuration.recipients.join(', ') || 'No recipients configured'}{channel.configuration.fromName ? ` · From ${channel.configuration.fromName}` : ''}</small></span>
                <span className={`channel-list__state${channel.enabled ? ' is-enabled' : ''}`}>{channel.enabled ? 'ENABLED' : 'DISABLED'}</span>
                <div className="channel-list__actions"><button type="button" className="app-secondary-button" onClick={() => openEditForm(channel)} disabled={Boolean(disablingId)}>Edit</button>{channel.enabled && <button type="button" className="app-secondary-button" onClick={() => setConfirmDisableId((current) => current === channel.id ? null : channel.id)} disabled={Boolean(disablingId)}>{disablingId === channel.id ? 'Disabling…' : confirmDisableId === channel.id ? 'Cancel' : 'Disable'}</button>}</div>
                {confirmDisableId === channel.id && <div className="channel-disable-confirm" role="group" aria-label={`Confirm disabling ${channel.name}`}><span>Disable this channel? It will no longer receive new notification records.</span><button type="button" className="app-primary-button" disabled={Boolean(disablingId)} onClick={() => void disableChannel(channel)}>{disablingId === channel.id ? 'Disabling…' : 'Confirm disable'}</button></div>}
              </article>)}</div>}
    </Panel>
    {formError && showForm && <p className="auth-action-error" role="alert">{formError}</p>}
    <div className="channel-types-panel channel-capability-note"><span className="app-eyebrow">DELIVERY STATUS</span><p>Adding a channel configures recipients for future incident notifications. This page does not send a test email, and queued notifications are not proof of delivery.</p></div>
    {showForm && <div className="app-modal-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && closeForm()}><section className="app-modal" role="dialog" aria-modal="true" aria-labelledby="channel-modal-title"><header><div><p className="app-eyebrow">{editingChannel ? 'UPDATE DESTINATION' : 'WORKSPACE DESTINATION'}</p><h2 id="channel-modal-title">{editingChannel ? 'Edit email channel' : 'Add email channel'}</h2></div><button className="icon-action" type="button" onClick={closeForm} aria-label="Close dialog" disabled={pending}><X size={16} /></button></header><p className="app-modal-copy">Configure one or more recipients. Provider credentials are not entered here.</p><form onSubmit={saveChannel} noValidate>
      <label>Channel name<input name="name" defaultValue={editingChannel?.name ?? ''} maxLength={120} required aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldErrors.name ? 'channel-name-error' : undefined} placeholder="On-call email" />{fieldErrors.name && <small id="channel-name-error" className="channel-field-error">{fieldErrors.name}</small>}</label>
      <label>Recipient email addresses<textarea name="recipients" defaultValue={editingChannel?.configuration.recipients.join('\n') ?? ''} rows={4} required aria-invalid={Boolean(fieldErrors.recipients)} aria-describedby={fieldErrors.recipients ? 'channel-recipients-error' : 'channel-recipients-help'} placeholder="on-call@example.com, platform@example.com" />{fieldErrors.recipients ? <small id="channel-recipients-error" className="channel-field-error">{fieldErrors.recipients}</small> : <small id="channel-recipients-help">Separate multiple addresses with commas or new lines. Up to 50 recipients.</small>}</label>
      <label>Sender display name <span className="optional-label">OPTIONAL</span><input name="fromName" defaultValue={editingChannel?.configuration.fromName ?? ''} maxLength={100} aria-invalid={Boolean(fieldErrors.fromName)} aria-describedby={fieldErrors.fromName ? 'channel-from-name-error' : undefined} placeholder="VEYRA Alerts" />{fieldErrors.fromName && <small id="channel-from-name-error" className="channel-field-error">{fieldErrors.fromName}</small>}</label>
      <div className="app-modal-actions"><button type="button" className="app-secondary-button" onClick={closeForm} disabled={pending}>Cancel</button><button type="submit" className="app-primary-button" disabled={pending}>{pending ? 'Saving…' : editingChannel ? 'Save changes' : 'Create channel'}</button></div>
    </form></section></div>}
  </div>
}
