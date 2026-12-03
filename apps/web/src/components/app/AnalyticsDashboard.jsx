import { useCallback, useEffect, useState } from 'react'
import { Activity, AlertTriangle, ArrowDown, ArrowUp, Clock3, Radio, RotateCw, ShieldAlert } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useAuth } from '../auth/AuthProvider.jsx'
import { apiRequest } from '../../lib/apiClient.js'
import { ANALYTICS_RANGES, fetchWorkspaceAnalytics, formatAnalyticsError, formatDuration, formatLatency, formatUptime } from './analyticsData.js'
import { MetricCard, PageHeading, Panel } from './AppPrimitives.jsx'
import '../../styles/analytics.css'

const REFRESH_MS = 30_000
const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']

function labelDate(value, range) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '—'
  return new Intl.DateTimeFormat(undefined, range === '24h' ? { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' } : { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(date)
}

function LatencyTooltip({ active, payload, label, range }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip"><span>{labelDate(label, range)} UTC</span><p>Average latency<b>{formatLatency(payload[0].value)}</b></p></div>
}

function IncidentTooltip({ active, payload, label, range }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip"><span>{labelDate(label, range)} UTC</span><p>Incidents<b>{payload[0].value}</b></p></div>
}

function EmptyAnalytics({ hasChecks, hasIncidents }) {
  if (hasChecks || hasIncidents) return null
  return <div className="analytics-empty" role="status"><Radio size={18} /><h2>No persisted activity in this period</h2><p>Monitor measurements and incident summaries will appear here when records exist for the selected workspace and range.</p></div>
}

export default function AnalyticsDashboard() {
  const { selectedWorkspaceId, workspaces } = useAuth()
  const [range, setRange] = useState('24h')
  const [analytics, setAnalytics] = useState(null)
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState(null)
  const [loadedRange, setLoadedRange] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const workspaceName = workspaces.find(({ id }) => id === selectedWorkspaceId)?.name

  useEffect(() => {
    let active = true
    let inFlight = false
    let first = true
    if (!selectedWorkspaceId) {
      setAnalytics(null)
      setLoadedWorkspaceId(null)
      setError('')
      setLoading(false)
      return () => { active = false }
    }
    setLoading(true)
    setError('')
    async function refresh() {
      if (!active || inFlight) return
      inFlight = true
      try {
        const result = await fetchWorkspaceAnalytics(selectedWorkspaceId, range, apiRequest)
        if (active) { setAnalytics(result); setLoadedWorkspaceId(selectedWorkspaceId); setLoadedRange(range); setError('') }
      } catch (requestError) {
        if (active) setError(formatAnalyticsError(requestError, 'Analytics could not be loaded. Check your connection and retry.'))
      } finally {
        inFlight = false
        if (active && first) { first = false; setLoading(false) }
      }
    }
    void refresh()
    const timer = window.setInterval(() => { void refresh() }, REFRESH_MS)
    return () => { active = false; window.clearInterval(timer) }
  }, [selectedWorkspaceId, range, reload])

  const retry = useCallback(() => setReload((value) => value + 1), [])
  const data = loadedWorkspaceId === selectedWorkspaceId && loadedRange === range ? analytics : null
  const hasChecks = (data?.uptime?.observedChecks ?? 0) > 0
  const hasIncidents = (data?.incidents?.total ?? 0) > 0
  const latencyTrend = data?.latency?.trend ?? []
  const incidentTrend = data?.incidents?.frequency ?? []

  return <div className="dashboard-page analytics-page">
    <PageHeading eyebrow="PERSISTED SERVICE TRENDS" title="Analytics" description="Review monitor measurements and incident activity recorded for the selected workspace." action={<span className="panel-context">WORKSPACE SCOPE</span>} />
    <div className="analytics-toolbar"><label className="filter-select"><span>TIME RANGE</span><select value={range} onChange={(event) => setRange(event.target.value)}>{ANALYTICS_RANGES.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select></label><span>{workspaceName || 'No workspace selected'}</span></div>
    {!selectedWorkspaceId ? <div className="analytics-empty" role="status"><ShieldAlert size={18} /><h2>No accessible workspace</h2><p>Select a workspace membership to view its monitor and incident analytics.</p></div>
      : loading && !data ? <div className="analytics-empty" role="status" aria-busy="true">Loading workspace analytics…</div>
        : error && !data ? <div className="analytics-empty analytics-empty--error" role="alert"><AlertTriangle size={18} /><h2>Analytics unavailable</h2><p>{error}</p><button className="app-secondary-button" type="button" onClick={retry}><RotateCw size={13} /> Retry</button></div>
          : data && <>
            {error && <p className="analytics-refresh-error" role="status">{error} Showing the last loaded results.</p>}
            <div className="metric-grid metric-grid--analytics"><MetricCard label="OBSERVED UPTIME" value={formatUptime(data.uptime.percentage)} note={`${data.uptime.successfulChecks} successful of ${data.uptime.observedChecks} persisted checks`} status="operational" icon={Activity} /><MetricCard label="AVG RESPONSE" value={formatLatency(data.latency.averageMs)} note={`${data.latency.sampleCount} latency samples`} status="neutral" icon={Clock3} /><MetricCard label="SLOWEST MONITOR" value={formatLatency(data.slowestMonitors[0]?.averageLatencyMs)} note={data.slowestMonitors[0]?.name ?? 'No measurements'} status="degraded" icon={ArrowUp} /><MetricCard label="TOTAL INCIDENTS" value={data.incidents.total} note="Opened during this period" status="neutral" icon={ShieldAlert} /><MetricCard label="OPEN" value={data.incidents.byStatus.OPEN} note="Current status of period incidents" status="critical" icon={ShieldAlert} /><MetricCard label="ACKNOWLEDGED" value={data.incidents.byStatus.ACKNOWLEDGED} note="Current status of period incidents" status="degraded" icon={Radio} /><MetricCard label="RESOLVED" value={data.incidents.byStatus.RESOLVED} note={data.incidents.averageResolutionTimeMs == null ? 'No resolved incidents' : `Avg. ${formatDuration(data.incidents.averageResolutionTimeMs)}`} status="operational" icon={ArrowDown} /></div>
            <p className="analytics-calculation-note">{data.uptime.calculation} {data.uptime.missingChecks} estimated missing schedule slots are reported separately.</p>
            <EmptyAnalytics hasChecks={hasChecks} hasIncidents={hasIncidents} />
            {(hasChecks || hasIncidents) && <>
              <div className="analytics-chart-grid">
                <Panel className="analytics-chart-panel" eyebrow="MEASURED RESPONSE TIME" title="Latency trend" action={<span className="panel-context">{data.latency.sampleCount} SAMPLES</span>}>
                  {latencyTrend.length ? <div className="analytics-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={latencyTrend} margin={{ top: 12, right: 12, left: -12, bottom: 0 }}><CartesianGrid stroke="#302C29" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="bucket" tickFormatter={(value) => labelDate(value, range)} axisLine={{ stroke: '#403A35' }} tickLine={false} tick={{ fill: '#8F8881', fontSize: 9 }} /><YAxis tickFormatter={(value) => `${value} ms`} axisLine={false} tickLine={false} tick={{ fill: '#8F8881', fontSize: 9 }} /><Tooltip content={<LatencyTooltip range={range} />} /><Line dataKey="averageLatencyMs" name="Latency" stroke="#C17A50" strokeWidth={2} dot={false} connectNulls={false} /></LineChart></ResponsiveContainer></div> : <p className="analytics-chart-empty">No latency measurements in this period.</p>}
                </Panel>
                <Panel className="analytics-chart-panel" eyebrow="INCIDENTS OPENED" title="Incident frequency" action={<span className="panel-context">{data.incidents.total} INCIDENTS</span>}>
                  {incidentTrend.length ? <div className="analytics-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={incidentTrend} margin={{ top: 12, right: 12, left: -12, bottom: 0 }}><CartesianGrid stroke="#302C29" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="bucket" tickFormatter={(value) => labelDate(value, range)} axisLine={{ stroke: '#403A35' }} tickLine={false} tick={{ fill: '#8F8881', fontSize: 9 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#8F8881', fontSize: 9 }} /><Tooltip content={<IncidentTooltip range={range} />} /><Bar dataKey="count" name="Incidents" fill="#D5B98C" maxBarSize={22} /></BarChart></ResponsiveContainer></div> : <p className="analytics-chart-empty">No incidents opened in this period.</p>}
                </Panel>
              </div>
              <Panel className="analytics-detail-panel" eyebrow="MONITOR PERFORMANCE" title="Measured endpoints" action={<span className="panel-context">{data.monitors.length} MONITORS</span>}>
                {data.monitors.length === 0 ? <p className="analytics-chart-empty">No monitors belong to this workspace yet.</p> : <div className="analytics-table-wrap"><table className="analytics-table"><thead><tr><th>MONITOR</th><th>UPTIME</th><th>CHECKS</th><th>AVG / MIN / MAX</th><th>LATENCY TREND</th></tr></thead><tbody>{data.monitors.map((monitor) => <tr key={monitor.id}><td>{monitor.name}<small>{monitor.status}</small></td><td>{formatUptime(monitor.uptimePercent)}</td><td>{monitor.succeededChecks} / {monitor.failedChecks + monitor.timedOutChecks} failed · {monitor.missingChecks} missing</td><td>{formatLatency(monitor.averageLatencyMs)} / {formatLatency(monitor.minimumLatencyMs)} / {formatLatency(monitor.maximumLatencyMs)}</td><td><span className={`analytics-trend analytics-trend--${monitor.latencyTrend.direction.toLowerCase()}`}>{monitor.latencyTrend.direction.replaceAll('_', ' ')}{monitor.latencyTrend.changePercent == null ? '' : ` · ${monitor.latencyTrend.changePercent}%`}</span></td></tr>)}</tbody></table></div>}
              </Panel>
              <Panel className="analytics-severity-panel" eyebrow="INCIDENT BREAKDOWN" title="By severity" action={<span className="panel-context">AVERAGE RESOLUTION {formatDuration(data.incidents.averageResolutionTimeMs)}</span>}><div className="analytics-severity-grid">{SEVERITIES.map((severity) => <div key={severity}><span className={`severity-label severity-label--${severity.toLowerCase()}`}>{severity}</span><b>{data.incidents.bySeverity[severity] ?? 0}</b></div>)}</div></Panel>
            </>}
          </>}
  </div>
}
