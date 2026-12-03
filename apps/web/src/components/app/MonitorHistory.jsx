import { useEffect, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, ChevronLeft, ChevronRight, RotateCw } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider.jsx'
import { apiRequest } from '../../lib/apiClient.js'
import { ANALYTICS_RANGES, fetchMonitorHistory, formatAnalyticsError, formatLatency, formatUptime, toHistoryRow } from './analyticsData.js'
import '../../styles/analytics.css'

const PAGE_SIZE = 20
const REFRESH_MS = 30_000

function dateLabel(value) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' }).format(date) : '—'
}

function HistoryTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip"><span>{dateLabel(label)}</span><p>Response time<b>{formatLatency(payload[0].value)}</b></p></div>
}

export default function MonitorHistory({ monitor }) {
  const { selectedWorkspaceId } = useAuth()
  const [range, setRange] = useState('24h')
  const [offset, setOffset] = useState(0)
  const [history, setHistory] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    let inFlight = false
    let first = true
    if (!selectedWorkspaceId || monitor.workspaceId !== selectedWorkspaceId) {
      setHistory(null)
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
        const result = await fetchMonitorHistory({ monitorId: monitor.id, workspaceId: selectedWorkspaceId, range, limit: PAGE_SIZE, offset }, apiRequest)
        if (active) { setHistory(result); setError('') }
      } catch (requestError) {
        if (active) setError(formatAnalyticsError(requestError, 'Monitor history could not be loaded. Check your connection and retry.'))
      } finally {
        inFlight = false
        if (active && first) { first = false; setLoading(false) }
      }
    }
    void refresh()
    const timer = window.setInterval(() => { void refresh() }, REFRESH_MS)
    return () => { active = false; window.clearInterval(timer) }
  }, [monitor.id, monitor.workspaceId, selectedWorkspaceId, range, offset, reload])

  const checks = history?.checks ?? []
  const summary = history?.summary
  const chartData = checks.filter(({ latencyMs }) => latencyMs != null).slice().reverse().map((check) => ({ time: check.checkedAt, latency: check.latencyMs }))

  return <section className="monitor-history" aria-label="Monitor check history">
    <div className="monitor-history__heading"><div><p className="app-eyebrow">PERSISTED CHECK HISTORY</p><h3>Recent checks</h3></div><label className="range-control"><span className="sr-only">History time range</span><select value={range} onChange={(event) => { setRange(event.target.value); setOffset(0) }}>{ANALYTICS_RANGES.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}</select></label></div>
    {loading ? <p className="monitor-history__state" role="status" aria-busy="true">Loading check history…</p>
      : error && !history ? <div className="monitor-history__state monitor-history__state--error" role="alert"><AlertTriangle size={15} /><span>{error}</span><button type="button" className="app-secondary-button" onClick={() => setReload((value) => value + 1)}><RotateCw size={12} /> Retry</button></div>
        : <>
          {error && <p className="monitor-history__refresh-error" role="status">{error} Showing the last loaded results.</p>}
          <div className="monitor-history__summary">
            <span><small>OBSERVED UPTIME</small><b>{formatUptime(summary?.uptimePercent)}</b></span>
            <span><small>AVERAGE RESPONSE</small><b>{formatLatency(summary?.averageLatencyMs)}</b></span>
            <span><small>MIN / MAX</small><b>{summary?.minimumLatencyMs == null ? '—' : `${summary.minimumLatencyMs} / ${summary.maximumLatencyMs} ms`}</b></span>
            <span><small>MISSING SLOTS*</small><b>{summary?.missingChecks ?? '—'}</b></span>
          </div>
          {chartData.length > 0 && <div className="monitor-history__chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}><CartesianGrid stroke="#302C29" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="time" tickFormatter={(value) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(value))} axisLine={{ stroke: '#403A35' }} tickLine={false} tick={{ fill: '#8F8881', fontSize: 9 }} /><YAxis tickFormatter={(value) => `${value} ms`} axisLine={false} tickLine={false} tick={{ fill: '#8F8881', fontSize: 9 }} /><Tooltip content={<HistoryTooltip />} /><Line dataKey="latency" name="Response time" stroke="#C17A50" strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls={false} /></LineChart></ResponsiveContainer></div>}
          <p className="monitor-history__definition">* Uptime is successful persisted checks ÷ all persisted checks. Estimated missing schedule slots are excluded from uptime and never counted as successes.</p>
          {checks.length === 0 ? <div className="monitor-history__state"><h4>No checks in this period</h4><p>Persisted check history will appear here when checks are recorded.</p></div>
            : <div className="monitor-history__table-wrap"><table className="monitor-history__table"><thead><tr><th>CHECKED AT</th><th>STATUS</th><th>HTTP</th><th>RESPONSE</th><th>FAILURE</th></tr></thead><tbody>{checks.map(toHistoryRow).map((check) => <tr key={check.id}><td><time dateTime={check.checkedAt}>{dateLabel(check.checkedAt)}</time></td><td><span className={`history-status history-status--${check.status.toLowerCase()}`}>{check.statusLabel}</span></td><td>{check.responseStatusCode == null ? '—' : check.responseStatusCode}</td><td>{formatLatency(check.latencyMs)}</td><td>{check.failureCode || '—'}</td></tr>)}</tbody></table></div>}
          <div className="monitor-history__pagination"><span>{history?.pagination?.total ?? 0} persisted checks</span><div><button className="app-secondary-button" type="button" disabled={offset === 0} onClick={() => setOffset((value) => Math.max(0, value - PAGE_SIZE))}><ChevronLeft size={13} /> Previous</button><button className="app-secondary-button" type="button" disabled={!history?.pagination?.hasMore} onClick={() => setOffset((value) => value + PAGE_SIZE)}>Next <ChevronRight size={13} /></button></div></div>
        </>}
  </section>
}
