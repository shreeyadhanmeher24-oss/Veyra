import { Activity, ArrowDownRight, ArrowUpRight, ArrowUpRight as UpRight, Clock3, Ellipsis, Radio, ShieldAlert, Signal, Sparkles } from 'lucide-react'
import StatusBadge from '../ui/StatusBadge.jsx'

const endpoints = [
  { name: 'api.veyra.example', path: '/v1/health', status: 'operational', latency: '128 ms', time: 'just now' },
  { name: 'console.veyra.example', path: '/', status: 'degraded', latency: '642 ms', time: '1 min ago' },
  { name: 'events.veyra.example', path: '/ready', status: 'critical', latency: '—', time: '2 min ago' },
]


export default function ProductPreview() {
  return (
    <div className="product-window" aria-label="Illustrative VEYRA monitoring interface preview">
      <div className="product-window__chrome"><div className="window-lights"><i /><i /><i /></div><span className="window-route"><span /> app.veyra.example / workspace / overview</span><Ellipsis size={17} /></div>
      <div className="product-app">
        <aside className="product-side"><div className="product-side__brand"><span className="product-mini-mark">⌁</span><b>VEYRA<span>.</span></b></div><span className="product-side__workspace">WORKSPACE <Ellipsis size={13} /></span><div className="product-side__item product-side__item--active"><Signal size={13} /> Overview</div><div className="product-side__item"><Radio size={13} /> Monitors <span>08</span></div><div className="product-side__item"><ShieldAlert size={13} /> Incidents <span className="side-alert">02</span></div><div className="product-side__bottom"><span className="product-side__avatar">AC</span><span>Alex Chen<small>Workspace owner</small></span><Ellipsis size={13} /></div></aside>
        <div className="product-main">
          <div className="product-main__head"><div><span className="product-kicker">WORKSPACE / OVERVIEW</span><h3>System overview</h3><p>A clear view of the services you care about.</p></div><button type="button" className="preview-filter">Last 24 hours <Clock3 size={12} /></button></div>
          <div className="preview-notice"><span><i />ILLUSTRATIVE SAMPLE DATA</span><span>Interface concept · not live monitoring</span></div>
          <div className="product-stats"><div className="product-stat"><span>MONITOR STATUS</span><strong><i className="status-dot status-dot--green" />6 <small>operational</small></strong><em>of 8 monitored endpoints</em></div><div className="product-stat"><span>NEEDS ATTENTION</span><strong><i className="status-dot status-dot--amber" />1 <small>degraded</small></strong><em>Elevated response time</em></div><div className="product-stat"><span>ACTIVE INCIDENTS</span><strong><i className="status-dot status-dot--rose" />1 <small>investigating</small></strong><em>Updated moments ago</em></div></div>
          <div className="product-chart"><div className="product-chart__head"><div><span className="preview-label">RESPONSE TIME</span><strong>Endpoint latency</strong></div><div className="chart-legend"><span><i /> typical</span><span><i /> elevated</span></div></div><div className="chart-area"><div className="chart-y"><span>800 ms</span><span>400 ms</span><span>0 ms</span></div><div className="chart-lines"><i /><i /><i /><svg viewBox="0 0 650 110" preserveAspectRatio="none" aria-label="Illustrative endpoint response time trend"><path className="chart-line chart-line--base" d="M0 76 C24 70 45 83 68 73 S104 69 128 76 S167 78 194 72 S226 68 248 74 S279 82 302 73 S341 68 364 75 S403 80 426 73" /><path className="chart-line chart-line--alert" d="M426 73 C445 64 452 35 468 41 S484 91 501 77 S517 49 534 61 S552 82 570 70 S602 75 620 67 S640 63 650 65" /></svg><div className="chart-event"><span /><b>INCIDENT</b></div><div className="chart-axis"><span>09:00</span><span>12:00</span><span>15:00</span><span>18:00</span><span>NOW</span></div></div></div></div>
          <div className="product-lower"><div className="endpoint-table"><div className="table-heading"><span className="preview-label">MONITORED ENDPOINTS</span><span>VIEW ALL <UpRight size={11} /></span></div>{endpoints.map((endpoint) => <div className="endpoint-row" key={endpoint.name}><span className={`endpoint-symbol endpoint-symbol--${endpoint.status}`}><Activity size={12} /></span><span className="endpoint-info"><b>{endpoint.name}</b><small>{endpoint.path}</small></span><StatusBadge status={endpoint.status}>{endpoint.status === 'critical' ? 'Down' : endpoint.status === 'degraded' ? 'Degraded' : 'Operational'}</StatusBadge><code>{endpoint.latency}</code><span className="endpoint-time">{endpoint.time}</span></div>)}</div>
            <div className="incident-preview"><div className="table-heading"><span className="preview-label">RECENT INCIDENT</span><span className="incident-count">01 ACTIVE</span></div><div className="incident-preview__body"><div className="incident-preview__icon"><ShieldAlert size={14} /></div><div><span className="incident-type">ELEVATED LATENCY</span><h4>Events API response delays</h4><p>Investigating <span>·</span> events.veyra.example</p></div></div><div className="incident-preview__activity"><i /><span>Investigation started</span><small>14:32 UTC</small></div><div className="incident-preview__ai"><Sparkles size={12} /><span>Evidence summary available</span><ArrowUpRight size={12} /></div></div></div>
        </div>
      </div>
      <div className="product-window__caption"><span><i /> CONCEPT PREVIEW</span><span>All names and values shown are illustrative.</span><span>NOT CONNECTED TO LIVE SERVICES</span></div>
    </div>
  )
}
