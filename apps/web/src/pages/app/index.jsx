import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  BellRing,
  BrainCircuit,
  Check,
  ChevronRight,
  CircleCheck,
  Clock3,
  ExternalLink,
  FileSearch,
  Filter,
  Plus,
  Radio,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  UsersRound,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { IncidentList, MetricCard, MonitorTable, PageHeading, Panel, StatusPill, ViewAllLink } from '../../components/app/AppPrimitives.jsx'
import { activity, incidents, monitors } from '../../components/app/demoData.js'
import { formatMonitorApiError, toMonitorRow } from '../../components/app/monitorData.js'
import LatencyChart from '../../components/app/LatencyChart.jsx'
import MonitorHistory from '../../components/app/MonitorHistory.jsx'
import AnalyticsDashboard from '../../components/app/AnalyticsDashboard.jsx'
import VeyraLogo from '../../components/ui/VeyraLogo.jsx'
import { useAuth } from '../../components/auth/AuthProvider.jsx'
import { useDemoValue } from '../../components/app/useDemoValue.js'
import { apiRequest } from '../../lib/apiClient.js'
import AIInvestigationPanel from '../../components/app/AIInvestigationPanel.jsx'

const todayLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
}).format(new Date()).toUpperCase()
const MONITOR_REFRESH_INTERVAL_MS = 15_000

export function OverviewPage() {
  const { user } = useAuth()
  const userName = user?.name || user?.email?.split('@')[0] || 'there'
  const [monitorRows] = useDemoValue('monitors', monitors)
  const [incidentRows] = useDemoValue('incidents', incidents)
  const count = (number) => String(number).padStart(2, '0')
  return (
    <div className="dashboard-page">
      <PageHeading eyebrow={todayLabel} title={`Welcome back, ${userName}.`} description="Here's what's happening across your systems." action={<Link className="app-primary-button" to="/app/monitors"><Plus size={15} /> Add monitor <span className="demo-action-hint">DEMO</span></Link>} />
      <div className="metric-grid">
        <MetricCard label="TOTAL MONITORS" value={count(monitorRows.length)} note="Across this workspace" status="neutral" icon={Radio} href="/app/monitors" />
        <MetricCard label="OPERATIONAL" value={count(monitorRows.filter((monitor) => monitor.status === 'operational').length)} note="Checks are passing" status="operational" icon={CircleCheck} href="/app/monitors" />
        <MetricCard label="DEGRADED" value={count(monitorRows.filter((monitor) => monitor.status === 'degraded').length)} note="Response time elevated" status="degraded" icon={Activity} href="/app/monitors" />
        <MetricCard label="DOWN" value={count(monitorRows.filter((monitor) => monitor.status === 'critical').length)} note="Needs investigation" status="critical" icon={ArrowDownRight} href="/app/monitors" />
        <MetricCard label="ACTIVE INCIDENTS" value={count(incidentRows.filter((incident) => incident.state !== 'Resolved').length)} note="Illustrative incident queue" status="critical" icon={ShieldAlert} href="/app/incidents" />
      </div>
      <div className="dashboard-grid dashboard-grid--overview">
        <Panel className="chart-panel" eyebrow="LATENCY / RESPONSE TIME" title="Monitoring activity" action={<span className="panel-context"><i /> SAMPLE SERIES</span>}><LatencyChart /></Panel>
        <Panel className="incident-panel" eyebrow="NEEDS ATTENTION" title="Active incidents" action={<ViewAllLink to="/app/incidents" /> }><IncidentList rows={incidentRows.filter((incident) => incident.state !== 'Resolved')} compact /><div className="panel-bottom-link"><Link to="/app/incidents">Open incident queue <ArrowRight size={13} /></Link></div></Panel>
      </div>
      <div className="dashboard-grid dashboard-grid--lower">
        <Panel className="monitors-panel" eyebrow="ENDPOINT HEALTH" title="Monitored endpoints" action={<ViewAllLink to="/app/monitors" /> }><MonitorTable rows={monitorRows.slice(0, 4)} compact /></Panel>
        <Panel className="activity-panel" eyebrow="LATEST EVENTS" title="Recent activity" action={<span className="panel-context">SAMPLE FEED</span>}><ActivityFeed /></Panel>
      </div>
    </div>
  )
}

function ActivityFeed({ limit = activity.length }) {
  const icons = { critical: ShieldAlert, degraded: Activity, operational: CircleCheck }
  return <ol className="activity-feed">{activity.slice(0, limit).map((item) => { const Icon = icons[item.kind]; return <li key={`${item.time}-${item.title}`}><span className={`activity-feed__icon activity-feed__icon--${item.kind}`}><Icon size={13} /></span><div><b>{item.title}</b><p>{item.detail}</p></div><time>{item.time}</time></li> })}</ol>
}

export function MonitorsPage() {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [refreshError, setRefreshError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [showForm, setShowForm] = useState(false)
  const [selectedMonitor, setSelectedMonitor] = useState(null)
  const [formError, setFormError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [creating, setCreating] = useState(false)
  const { workspaces, selectedWorkspaceId } = useAuth()

  useEffect(() => {
    setSelectedMonitor(null)
    setSuccessMessage('')
    setRefreshError('')
  }, [selectedWorkspaceId])

  useEffect(() => {
    let active = true
    let requestInFlight = false
    let initialAttempt = true
    if (!selectedWorkspaceId) {
      setRows([])
      setLoadError('')
      setRefreshError('')
      setLoading(false)
      return () => { active = false }
    }

    setLoadError('')
    setRefreshError('')

    async function refreshMonitors() {
      if (!active || requestInFlight) return
      requestInFlight = true
      if (initialAttempt) setLoading(true)
      try {
        const response = await apiRequest('monitors')
        if (!active) return
        const records = Array.isArray(response?.monitors) ? response.monitors : []
        const monitorRows = records.filter((monitor) => monitor.workspaceId === selectedWorkspaceId).map(toMonitorRow)
        setRows(monitorRows)
        setSelectedMonitor((selected) => selected ? monitorRows.find(({ id }) => id === selected.id) ?? null : null)
        setLoadError('')
        setRefreshError('')
      } catch (error) {
        if (!active) return
        const message = formatMonitorApiError(error, 'Monitors could not be loaded. Check your connection and try again.')
        if (initialAttempt) {
          setRows([])
          setLoadError(message)
        } else {
          setRefreshError(message)
        }
      } finally {
        requestInFlight = false
        if (active && initialAttempt) {
          initialAttempt = false
          setLoading(false)
        }
      }
    }

    void refreshMonitors()
    const interval = window.setInterval(() => { void refreshMonitors() }, MONITOR_REFRESH_INTERVAL_MS)

    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [selectedWorkspaceId, reloadKey])

  const filteredRows = useMemo(() => rows.filter((monitor) => {
    const matchesQuery = `${monitor.name} ${monitor.host}${monitor.path}`.toLowerCase().includes(query.toLowerCase())
    return matchesQuery && (filter === 'all' || monitor.status === filter)
  }), [rows, query, filter])

  async function addMonitor(event) {
    event.preventDefault()
    if (!selectedWorkspaceId || creating) return
    const formElement = event.currentTarget
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name')).trim()
    const rawUrl = String(form.get('url')).trim()
    let parsed
    if (!name || !rawUrl) { setFormError('Enter a monitor name and endpoint URL.'); return }
    if (name.length > 120) { setFormError('Monitor name must be 120 characters or fewer.'); return }
    try { parsed = new URL(rawUrl) } catch { setFormError('Enter a complete endpoint URL, including https://.'); return }
    if (!['http:', 'https:'].includes(parsed.protocol)) { setFormError('Endpoint URL must use HTTP or HTTPS.'); return }

    setFormError('')
    setSuccessMessage('')
    setCreating(true)
    try {
      await apiRequest('monitors', {
        method: 'POST',
        body: { workspaceId: selectedWorkspaceId, name, targetUrl: parsed.href },
      })
      setSuccessMessage('Monitor created. Its first check will run according to the configured schedule.')
      setShowForm(false)
      formElement.reset()
      setReloadKey((current) => current + 1)
    } catch (error) {
      setFormError(formatMonitorApiError(error, 'Monitor could not be created. Check your connection and try again.'))
    } finally {
      setCreating(false)
    }
  }

  const retryLoading = () => setReloadKey((current) => current + 1)

  return (
    <div className="dashboard-page"><PageHeading eyebrow="ENDPOINT HEALTH" title="Monitors" description="Manage scheduled health checks for endpoints in your selected workspace." action={<button className="app-primary-button" type="button" disabled={!selectedWorkspaceId} onClick={() => { setFormError(''); setSuccessMessage(''); setShowForm(true) }}><Plus size={15} /> Add monitor</button>} />
      {!selectedWorkspaceId && <div className="inline-note" role="status"><Radio size={14} /><span>No accessible workspace is selected. A workspace membership is required to view or create monitors.</span></div>}
      {successMessage && <p className="demo-action-notice" role="status">{successMessage}</p>}
      {selectedWorkspaceId && !loading && !loadError && <div className="resource-summary"><span><b>{String(rows.length).padStart(2, '0')}</b> TOTAL</span><span className="resource-summary__good"><b>{String(rows.filter((row) => row.status === 'active').length).padStart(2, '0')}</b> ACTIVE</span><span className="resource-summary__warn"><b>{String(rows.filter((row) => row.status === 'paused').length).padStart(2, '0')}</b> PAUSED</span></div>}
      {refreshError && !loading && <p className="auth-action-error" role="status">{refreshError} Showing the last loaded results.</p>}
      {selectedWorkspaceId && <Panel className="resource-table-panel" eyebrow="WORKSPACE MONITORS" title="All monitors" action={selectedWorkspaceId ? <span className="panel-context">{workspaces.find(({ id }) => id === selectedWorkspaceId)?.name}</span> : null}>
        {loading ? <p className="monitor-state" role="status" aria-live="polite" aria-busy="true">Loading monitors…</p>
          : loadError ? <div className="monitor-state monitor-state--error" role="alert"><p>{loadError}</p><button type="button" className="app-secondary-button" onClick={retryLoading}>Retry</button></div>
            : rows.length === 0 ? <div className="monitor-state"><h3>No monitors yet</h3><p>Create a monitor to schedule health checks for an endpoint in this workspace.</p><button type="button" className="app-primary-button" onClick={() => { setFormError(''); setShowForm(true) }}><Plus size={14} /> Add monitor</button></div>
              : <><div className="table-toolbar"><label className="table-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a monitor" /></label><label className="filter-select"><Filter size={13} /><span className="sr-only">Filter by lifecycle status</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="paused">Paused</option></select></label></div><MonitorTable rows={filteredRows} onSelect={setSelectedMonitor} demoActions={false} statusHeading="LIFECYCLE" showCheckDetails /></>}
      </Panel>}
      {selectedMonitor && <Panel className="monitor-detail-panel" eyebrow={`MONITOR / ${selectedMonitor.id}`} title={selectedMonitor.name} action={<button type="button" className="icon-action" onClick={() => setSelectedMonitor(null)} aria-label="Close monitor details"><X size={15} /></button>}><div className="monitor-detail"><StatusPill status={selectedMonitor.status}>{selectedMonitor.statusLabel}</StatusPill><StatusPill status={selectedMonitor.checkBadgeStatus}>{selectedMonitor.checkStatusLabel}</StatusPill><code>{selectedMonitor.method} {selectedMonitor.displayUrl}</code><span>HTTP response {selectedMonitor.responseStatusCode ?? '—'}</span><span>Response {selectedMonitor.latency == null ? '—' : `${selectedMonitor.latency} ms`}</span><span>Last checked {selectedMonitor.checked}</span></div><MonitorHistory monitor={selectedMonitor} /></Panel>}
      {showForm && <div className="app-modal-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !creating && setShowForm(false)}><section className="app-modal" role="dialog" aria-modal="true" aria-labelledby="monitor-modal-title"><header><div><p className="app-eyebrow">NEW MONITOR</p><h2 id="monitor-modal-title">Add a monitor</h2></div><button className="icon-action" type="button" onClick={() => !creating && setShowForm(false)} aria-label="Close dialog" disabled={creating}><X size={16} /></button></header><p className="app-modal-copy">The monitor is saved to this workspace and scheduled for health checks.</p><form onSubmit={addMonitor}><label>Monitor name<input name="name" maxLength={120} placeholder="Production API" required /></label><label>Endpoint URL<input name="url" type="url" maxLength={2048} placeholder="https://api.example.com/health" required /></label>{formError && <p role="alert" className="auth-action-error">{formError}</p>}<div className="app-modal-actions"><button type="button" className="app-secondary-button" onClick={() => setShowForm(false)} disabled={creating}>Cancel</button><button type="submit" className="app-primary-button" disabled={creating}>{creating ? 'Creating…' : 'Create monitor'}</button></div></form></section></div>}
    </div>
  )
}

function EmptyState({ title, description, icon: Icon = FileSearch, children }) {
  return <div className="empty-state"><span className="empty-state__icon"><Icon size={19} /></span><h3>{title}</h3><p>{description}</p>{children}</div>
}

export function AIIntelligencePage() {
  const { selectedWorkspaceId } = useAuth()
  const [incidents, setIncidents] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setIncidents([])
    setSelectedId('')
    if (!selectedWorkspaceId) { setLoading(false); setError(''); return () => { active = false } }
    setLoading(true)
    setError('')
    apiRequest(`incidents?${new URLSearchParams({ workspaceId: selectedWorkspaceId, limit: '100' })}`)
      .then((response) => {
        if (!active) return
        const rows = Array.isArray(response?.incidents) ? response.incidents : []
        setIncidents(rows)
        setSelectedId(rows[0]?.id || '')
      })
      .catch((requestError) => { if (active) setError(requestError?.status === 401 ? 'Your session expired. Sign in again.' : 'Incidents could not be loaded. Retry to continue.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [selectedWorkspaceId, retry])
  return <div className="dashboard-page">
    <PageHeading eyebrow="EVIDENCE-LED ASSISTANCE" title="AI Intelligence" description="Request a bounded investigation based on persisted incident and monitoring evidence." action={<span className="ai-preview-tag"><Sparkles size={13} /> USER REQUESTED</span>} />
    {!selectedWorkspaceId ? <Panel eyebrow="WORKSPACE" title="No workspace available"><p>This account has no accessible workspace selected.</p></Panel>
      : loading ? <Panel eyebrow="INCIDENTS" title="Loading incidents"><p role="status" aria-busy="true">Loading incidents for this workspace…</p></Panel>
        : error ? <Panel eyebrow="INCIDENTS" title="Incident list unavailable"><p role="alert">{error}</p><button type="button" className="app-secondary-button" onClick={() => setRetry((value) => value + 1)}>Retry</button></Panel>
          : incidents.length === 0 ? <Panel eyebrow="INCIDENTS" title="No incidents to investigate"><p>Real workspace incidents will appear here when they are available.</p></Panel>
            : <><Panel eyebrow="WORKSPACE INCIDENTS" title="Choose an incident"><label className="ai-investigation__select">Incident<select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>{incidents.map((incident) => <option key={incident.id} value={incident.id}>{incident.title} · {incident.status}</option>)}</select></label></Panel>{selectedId && <AIInvestigationPanel key={selectedId} incidentId={selectedId} />}</>}
  </div>
}

export function AnalyticsPage() {
  return <AnalyticsDashboard />
}

export function TeamPage() {
  const { user } = useAuth()
  const actualName = user?.name || user?.email || 'Workspace owner'
  const actualEmail = user?.email || ''
  const actualInitials = actualName.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
  const [people, setPeople] = useDemoValue('team', [{ initials: actualInitials, name: actualName, email: actualEmail, role: 'Owner', state: 'Active' }, { initials: 'JM', name: 'Jordan Miller', email: 'jordan@example.invalid', role: 'Admin', state: 'Active' }, { initials: 'RK', name: 'Riley Kim', email: 'riley@example.invalid', role: 'Member', state: 'Invited' }])
  const displayPeople = people.map((person, index) => index === 0
    ? { ...person, initials: actualInitials, name: actualName, email: actualEmail }
    : person)
  const [showForm, setShowForm] = useState(false)
  const [notice, setNotice] = useState('')
  function invitePerson(event) { event.preventDefault(); const data = new FormData(event.currentTarget); const email = String(data.get('email')).trim(); const role = String(data.get('role')); const name = email.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()); setPeople((current) => [...current, { initials: name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(), name, email, role, state: 'Invited' }]); setShowForm(false); setNotice(`A demo invitation for ${email} was added locally. No email was sent.`) }
  return <div className="dashboard-page"><PageHeading eyebrow="PEOPLE & ACCESS" title="Team & Workspace" description="A sample workspace roster and membership layout." action={<button className="app-primary-button" type="button" onClick={() => setShowForm(true)}><Plus size={15} /> Invite member <span className="demo-action-hint">DEMO</span></button>} /><div className="workspace-overview"><div className="workspace-overview__mark">ND</div><div><p className="app-eyebrow">CURRENT WORKSPACE</p><h2>Northstar Demo</h2><span>DEMO WORKSPACE · MEMBERSHIP IS ILLUSTRATIVE</span></div><div className="workspace-overview__count"><UsersRound size={15} /><b>{String(people.length).padStart(2, '0')}</b><span>MEMBERS</span></div></div>{notice && <p className="demo-action-notice" role="status">{notice}</p>}<Panel className="team-panel" eyebrow="DEMO ROSTER" title="Workspace members" action={<span className="panel-context">{people.length} EXAMPLE USERS</span>}><div className="team-table"><div className="team-table__head"><span>MEMBER</span><span>ROLE</span><span>STATUS</span><span><span className="sr-only">Actions</span></span></div>{displayPeople.map((person) => <div className="team-row" key={person.email}><span className="team-person"><i>{person.initials}</i><span><b>{person.name}</b><small>{person.email}</small></span></span><span className="team-role">{person.role}</span><span className={`team-state${person.state === 'Invited' ? ' team-state--invited' : ''}`}><i />{person.state}</span><button className="icon-action" type="button" aria-label={`Member options for ${person.name}`} disabled title="Team management is not connected"><ArrowRight size={14} /></button></div>)}</div></Panel><div className="inline-note"><UsersRound size={14} /><span>Invites, membership changes, and workspace access controls are not connected; roster changes stay in this browser.</span></div>{showForm && <div className="app-modal-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setShowForm(false)}><section className="app-modal" role="dialog" aria-modal="true" aria-labelledby="invite-modal-title"><header><div><p className="app-eyebrow">LOCAL DEMO ACTION</p><h2 id="invite-modal-title">Invite a teammate</h2></div><button className="icon-action" type="button" onClick={() => setShowForm(false)} aria-label="Close dialog"><X size={16} /></button></header><p className="app-modal-copy">Adds an illustrative invitation to this browser. It does not send email or grant access.</p><form onSubmit={invitePerson}><label>Email address<input name="email" type="email" placeholder="teammate@example.com" required /></label><label>Workspace role<select name="role"><option>Member</option><option>Admin</option></select></label><div className="app-modal-actions"><button type="button" className="app-secondary-button" onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className="app-primary-button">Add demo invite</button></div></form></section></div>}</div>
}

export function SettingsPage() {
  const [preferences, setPreferences] = useDemoValue('preferences', { digest: true, incidentUpdates: true })
  const { digest, incidentUpdates } = preferences
  return <div className="dashboard-page"><PageHeading eyebrow="PREFERENCES & CONFIGURATION" title="Settings" description="A frontend preview of workspace and user preferences. Demo changes stay in this browser." action={<span className="page-sample-stamp"><Settings2 size={13} /> LOCAL PREVIEW</span>} /><Panel className="settings-panel" eyebrow="WORKSPACE" title="Workspace details"><div className="settings-fields"><label>Workspace name<input value="Northstar Demo" readOnly /></label><label>Workspace identifier<input value="ws_northstar_demo" readOnly /></label><label>Default timezone<select defaultValue="UTC"><option>UTC</option><option>Asia/Kolkata</option><option>America/Los_Angeles</option></select></label></div><p className="settings-caption">Fields are read-only sample values and are not saved.</p></Panel><Panel className="settings-panel" eyebrow="NOTIFICATION PREFERENCES" title="Your preferences"><div className="preference-row"><div><b>Daily summary digest</b><small>Receive a summary of the workspace state.</small></div><button className={`toggle-switch${digest ? ' is-on' : ''}`} type="button" role="switch" aria-checked={digest} onClick={() => setPreferences((value) => ({ ...value, digest: !value.digest }))}><i /></button></div><div className="preference-row"><div><b>Incident status updates</b><small>Show notifications when incident status changes.</small></div><button className={`toggle-switch${incidentUpdates ? ' is-on' : ''}`} type="button" role="switch" aria-checked={incidentUpdates} onClick={() => setPreferences((value) => ({ ...value, incidentUpdates: !value.incidentUpdates }))}><i /></button></div><p className="settings-caption">These local preferences do not control workspace email delivery.</p></Panel><Panel className="settings-panel settings-security" eyebrow="ACCESS & SECURITY" title="Authentication status"><div className="auth-status"><ShieldAlert size={16} /><div><b>Demo authentication active</b><small>This local preview is not production-secure. Real workspace security requires backend authentication.</small></div><span>DEMO</span></div></Panel></div>
}

export { EmptyState }
