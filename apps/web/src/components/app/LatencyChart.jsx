import { useMemo, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { latency24h } from './demoData.js'

const ranges = {
  'Last 24 hours': latency24h,
  'Last 7 days': latency24h.filter((_, index) => index % 2 === 0).map((point, index) => ({ ...point, time: `Day ${index + 1}` })),
  'Last 30 days': latency24h.slice(0, 10).map((point, index) => ({ ...point, time: `Day ${index * 3 + 1}` })),
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip"><span>{label} UTC</span>{payload.map((entry) => <p key={entry.dataKey}><i style={{ background: entry.color }} />{entry.name}<b>{entry.value} ms</b></p>)}</div>
}

export default function LatencyChart({ compact = false }) {
  const [range, setRange] = useState('Last 24 hours')
  const data = useMemo(() => ranges[range], [range])
  return (
    <div className={`latency-chart${compact ? ' latency-chart--compact' : ''}`}>
      <div className="latency-chart__toolbar"><div className="chart-legend"><span><i className="chart-key chart-key--api" />Public API</span><span><i className="chart-key chart-key--portal" />Customer Portal</span><span><i className="chart-key chart-key--gateway" />Events Gateway</span></div><label className="range-control"><span className="sr-only">Chart time range</span><select value={range} onChange={(event) => setRange(event.target.value)}>{Object.keys(ranges).map((label) => <option key={label}>{label}</option>)}</select></label></div>
      {data.length === 0 ? <div className="chart-empty"><span>No check history yet</span><small>Trend lines appear after monitoring data is available.</small></div> : <div className="latency-chart__plot"><ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ top: 12, right: 12, left: -13, bottom: 0 }}>
        <CartesianGrid stroke="#302C29" strokeDasharray="3 5" vertical={false} />
        <XAxis dataKey="time" axisLine={{ stroke: '#403A35' }} tickLine={false} tick={{ fill: '#8F8881', fontSize: 10, fontFamily: 'IBM Plex Mono' }} dy={8} />
        <YAxis domain={[0, 900]} ticks={[0, 300, 600, 900]} axisLine={false} tickLine={false} tick={{ fill: '#8F8881', fontSize: 10, fontFamily: 'IBM Plex Mono' }} tickFormatter={(value) => `${value} ms`} />
        <Tooltip content={<ChartTooltip />} cursor={{ stroke: '#6A5544', strokeDasharray: '3 3' }} />
        <Legend content={() => null} />
        <Line type="monotone" dataKey="api" name="Public API" stroke="#67D8B0" strokeWidth={1.8} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
        <Line type="monotone" dataKey="portal" name="Customer Portal" stroke="#C17A50" strokeWidth={1.8} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
        <Line type="monotone" dataKey="gateway" name="Events Gateway" stroke="#D5B98C" strokeWidth={1.5} strokeDasharray="4 4" dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
      </LineChart></ResponsiveContainer></div>}
      <p className="chart-caption">ILLUSTRATIVE RESPONSE TIME · SAMPLE VALUES · NOT LIVE TELEMETRY</p>
    </div>
  )
}
