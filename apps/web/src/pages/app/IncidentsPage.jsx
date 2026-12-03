import { AlertTriangle, Check, Filter, RotateCw, ShieldAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../components/auth/AuthProvider.jsx'
import { PageHeading, Panel } from '../../components/app/AppPrimitives.jsx'
import { apiRequest } from '../../lib/apiClient.js'
import AIInvestigationPanel from '../../components/app/AIInvestigationPanel.jsx'
import {
  acknowledgeIncident,
  fetchIncident,
  fetchIncidents,
  filterIncidents,
  formatIncidentApiError,
  formatIncidentDate,
  getIncidentListState,
  resolveIncident,
} from '../../components/app/incidentData.js'

const REFRESH_INTERVAL_MS = 15_000
const filterOptions = [
  { value: 'ALL', label: 'All incidents' },
  { value: 'OPEN', label: 'Open' },
  { value: 'ACKNOWLEDGED', label: 'Acknowledged' },
  { value: 'RESOLVED', label: 'Resolved' },
]

function IncidentStatus({ incident }) {
  const statusClass = incident.status === 'RESOLVED' ? 'incident-state--resolved' : ''
  return <span className={`incident-state ${statusClass}`.trim()}>{incident.statusLabel}</span>
}

function IncidentEvents({ events }) {
  if (events.length === 0) return <p className="incident-empty-timeline">No events have been recorded for this incident.</p>
  return <ol className="timeline incident-timeline">
    {events.map((event) => <li className="incident-timeline__event" key={event.id}>
      <i className={event.type === 'OPENED' || event.type === 'CHECK_FAILED' ? 'timeline__critical' : event.type === 'RESOLVED' ? 'timeline__degraded' : 'timeline__neutral'} />
      <time dateTime={event.createdAt || undefined}>{event.createdLabel}</time>
      <span><b>{event.type.replaceAll('_', ' ')}</b>{event.message && <small>{event.message}</small>}
        {event.metadata && Object.keys(event.metadata).length > 0 && <dl className="incident-evidence">{Object.entries(event.metadata).map(([key, value]) => <div key={key}><dt>{key.replaceAll(/([A-Z])/g, ' $1').replaceAll('_', ' ')}</dt><dd>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd></div>)}</dl>}
      </span>
    </li>)}
  </ol>
}

export function IncidentsPage() {
  const { selectedWorkspaceId, workspaces } = useAuth()
  const [filter, setFilter] = useState('ALL')
  const [incidents, setIncidents] = useState([])
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailWorkspaceId, setDetailWorkspaceId] = useState(null)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [actionPending, setActionPending] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [actionError, setActionError] = useState('')
  const [reloadList, setReloadList] = useState(0)
  const [reloadDetail, setReloadDetail] = useState(0)
  const listRequest = useRef(0)
  const detailRequest = useRef(0)
  const actionInFlight = useRef(false)
  const workspaceName = workspaces.find(({ id }) => id === selectedWorkspaceId)?.name
  const workspaceRef = useRef(selectedWorkspaceId)
  const selectedIncidentIdRef = useRef(selectedId)
  workspaceRef.current = selectedWorkspaceId
  selectedIncidentIdRef.current = selectedId

  useEffect(() => {
    setIncidents([])
    setSelectedId(null)
    setDetail(null)
    setFeedback('')
    setActionError('')
  }, [selectedWorkspaceId])

  useEffect(() => {
    let active = true
    let inFlight = false
    let initial = true
    const requestId = ++listRequest.current
    if (!selectedWorkspaceId) {
      setIncidents([])
      setListError('')
      setListLoading(false)
      return () => { active = false }
    }

    setListLoading(true)
    setListError('')
    async function refresh() {
      if (!active || inFlight) return
      inFlight = true
      try {
        const result = await fetchIncidents(selectedWorkspaceId, filter, apiRequest)
        if (active && listRequest.current === requestId) {
          setIncidents(result)
          setLoadedWorkspaceId(selectedWorkspaceId)
          setListError('')
        }
      } catch (error) {
        if (active && listRequest.current === requestId) {
          setListError(formatIncidentApiError(error, 'Incidents could not be loaded. Check your connection and try again.'))
          if (initial) setIncidents([])
        }
      } finally {
        inFlight = false
        if (active && initial) {
          initial = false
          setListLoading(false)
        }
      }
    }
    void refresh()
    const interval = window.setInterval(() => { void refresh() }, REFRESH_INTERVAL_MS)
    return () => { active = false; window.clearInterval(interval) }
  }, [selectedWorkspaceId, filter, reloadList])

  useEffect(() => {
    let active = true
    let inFlight = false
    let initial = true
    const requestId = ++detailRequest.current
    if (!selectedId || !selectedWorkspaceId) {
      setDetail(null)
      setDetailError('')
      setDetailLoading(false)
      return () => { active = false }
    }

    setDetailLoading(true)
    setDetailError('')
    async function refresh() {
      if (!active || inFlight) return
      inFlight = true
      try {
        const result = await fetchIncident(selectedId, apiRequest)
        if (active && detailRequest.current === requestId) {
          setDetail(result)
          setDetailWorkspaceId(selectedWorkspaceId)
          setDetailError(result ? '' : 'This incident is no longer available in the selected workspace.')
        }
      } catch (error) {
        if (active && detailRequest.current === requestId) {
          setDetailError(formatIncidentApiError(error, 'Incident details could not be loaded. Try again.'))
        }
      } finally {
        inFlight = false
        if (active && initial) {
          initial = false
          setDetailLoading(false)
        }
      }
    }
    void refresh()
    const interval = window.setInterval(() => { void refresh() }, REFRESH_INTERVAL_MS)
    return () => { active = false; window.clearInterval(interval) }
  }, [selectedId, selectedWorkspaceId, reloadDetail])

  const workspaceIncidents = loadedWorkspaceId === selectedWorkspaceId ? incidents : []
  const visibleIncidents = useMemo(() => filterIncidents(workspaceIncidents, filter), [workspaceIncidents, filter])
  const listState = getIncidentListState({
    workspaceId: selectedWorkspaceId,
    loading: listLoading,
    error: listError,
    hasLoaded: loadedWorkspaceId === selectedWorkspaceId,
    records: visibleIncidents,
  })
  const refreshList = useCallback(() => setReloadList((value) => value + 1), [])
  const refreshDetail = useCallback(() => setReloadDetail((value) => value + 1), [])

  async function runAction(action) {
    if (!detail || actionInFlight.current) return
    const actionWorkspaceId = selectedWorkspaceId
    const actionIncidentId = detail.id
    const actionIsCurrent = () => workspaceRef.current === actionWorkspaceId
      && selectedIncidentIdRef.current === actionIncidentId
    actionInFlight.current = true
    setActionPending(true)
    setActionError('')
    setFeedback('')
    try {
      if (action === 'acknowledge') await acknowledgeIncident(detail.id, apiRequest)
      else await resolveIncident(detail.id, apiRequest)
      if (actionIsCurrent()) {
        setFeedback(action === 'acknowledge' ? 'Incident acknowledged.' : 'Incident resolved.')
        refreshList()
        refreshDetail()
      }
    } catch (error) {
      if (actionIsCurrent()) {
        setActionError(formatIncidentApiError(error, 'The incident could not be updated. Please try again.'))
        refreshDetail()
      }
    } finally {
      actionInFlight.current = false
      setActionPending(false)
    }
  }

  const selectedFromList = workspaceIncidents.find(({ id }) => id === selectedId)
  const selectedIncident = detailWorkspaceId === selectedWorkspaceId && detail?.id === selectedId
    ? detail
    : selectedFromList
  const activeCount = workspaceIncidents.filter(({ status }) => status === 'OPEN' || status === 'ACKNOWLEDGED').length
  const resolvedCount = workspaceIncidents.filter(({ status }) => status === 'RESOLVED').length

  return <div className="dashboard-page incidents-page">
    <PageHeading eyebrow="SERVICE DISRUPTIONS" title="Incidents" description="Review service incidents, follow their evidence timeline, and manage their lifecycle." action={<span className="panel-context"><i /> LIVE WORKSPACE DATA</span>} />
    {!selectedWorkspaceId
      ? <div className="incident-state-card" role="status"><ShieldAlert size={20} /><h2>No workspace available</h2><p>This account has no accessible workspace selected.</p></div>
      : <>
        <div className="resource-summary"><span className="resource-summary__bad"><b>{String(activeCount).padStart(2, '0')}</b> ACTIVE</span><span className="resource-summary__good"><b>{String(resolvedCount).padStart(2, '0')}</b> RESOLVED</span><span><b>{String(workspaceIncidents.length).padStart(2, '0')}</b> {workspaceName || 'WORKSPACE'} INCIDENTS</span></div>
        {listError && <div className="incident-error" role="alert"><p>{listError}</p><button className="app-secondary-button" type="button" onClick={refreshList}><RotateCw size={13} /> Retry</button></div>}
        <Panel className="incident-queue-panel" eyebrow="INCIDENT QUEUE" title="Incidents" action={<label className="filter-select"><Filter size={13} /><span className="sr-only">Filter incidents by status</span><select value={filter} onChange={(event) => setFilter(event.target.value)}>{filterOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label>}>
          {listState === 'loading' ? <p className="incident-state-card" role="status" aria-busy="true">Loading incidents…</p>
            : listState === 'error' ? <div className="incident-state-card"><AlertTriangle size={20} /><h2>Incident list unavailable</h2><p>Retry to load incidents for this workspace.</p></div>
            : listState === 'empty' ? <div className="incident-state-card"><Check size={20} /><h2>{filter === 'ALL' ? 'No incidents yet' : `No ${filter.toLowerCase()} incidents`}</h2><p>{filter === 'ALL' ? 'Incidents will appear here when monitoring detects an issue.' : 'Try another status filter or check back later.'}</p></div>
              : <div className="incident-table">{visibleIncidents.map((incident) => <button className={`incident-table-row incident-table-row--button${selectedId === incident.id ? ' is-selected' : ''}`} type="button" key={incident.id} onClick={() => { setSelectedId(incident.id); setDetail(null); setDetailError(''); setFeedback(''); setActionError('') }}>
                <span className={`incident-item__icon incident-item__icon--${incident.severityClass}`}><ShieldAlert size={15} /></span>
                <span className="incident-table-row__main"><span><b>{incident.title}</b><span className={`severity-label severity-label--${incident.severityClass}`}>{incident.severityLabel}</span></span><small>{incident.monitor?.name || 'Unlinked monitor'}</small></span>
                <span className="incident-table-row__meta"><IncidentStatus incident={incident} /><small><time dateTime={incident.createdAt || undefined}>{incident.createdLabel}</time></small></span>
                <span className="incident-row-arrow" aria-hidden="true">›</span>
              </button>)}</div>}
        </Panel>
        {selectedId && <Panel className="incident-timeline-panel" eyebrow="INCIDENT DETAIL" title={selectedIncident?.title || 'Incident details'} action={selectedIncident && <IncidentStatus incident={selectedIncident} />}>
          {detailLoading ? <p className="incident-detail-state" role="status" aria-busy="true">Loading incident details…</p>
            : detailError ? <div className="incident-detail-state incident-detail-state--error" role="alert"><p>{detailError}</p><button type="button" className="app-secondary-button" onClick={refreshDetail}><RotateCw size={13} /> Retry</button></div>
              : selectedIncident && <>
                <div className="incident-detail-facts"><span><small>SEVERITY</small><b>{selectedIncident.severityLabel}</b></span><span><small>STATUS</small><b>{selectedIncident.statusLabel}</b></span><span><small>MONITOR</small><b>{selectedIncident.monitor?.name || 'Unlinked monitor'}</b></span><span><small>CREATED</small><b>{selectedIncident.createdLabel}</b></span><span><small>ACKNOWLEDGED</small><b>{formatIncidentDate(selectedIncident.acknowledgedAt)}</b></span><span><small>RESOLVED</small><b>{formatIncidentDate(selectedIncident.resolvedAt)}</b></span></div>
                {(feedback || actionError) && <p className={actionError ? 'incident-error' : 'incident-success'} role={actionError ? 'alert' : 'status'}>{actionError || feedback}</p>}
                <div className="incident-detail-actions"><span>{selectedIncident.monitor?.targetUrl || 'No linked monitor URL'}</span>{selectedIncident.status === 'OPEN' && <button type="button" className="app-secondary-button" disabled={actionPending} onClick={() => runAction('acknowledge')}>{actionPending ? 'Updating…' : 'Acknowledge'}</button>}{(selectedIncident.status === 'OPEN' || selectedIncident.status === 'ACKNOWLEDGED') && <button type="button" className="app-primary-button" disabled={actionPending} onClick={() => runAction('resolve')}>{actionPending ? 'Updating…' : 'Resolve incident'}</button>}{actionPending && <span role="status" aria-live="polite">Saving…</span>}</div>
                <IncidentEvents events={selectedIncident.events} />
                <AIInvestigationPanel key={selectedIncident.id} incidentId={selectedIncident.id} />
              </>}
        </Panel>}
      </>}
  </div>
}
