import { ArrowRight, ChevronRight, CircleCheck, Clock3, Ellipsis, ExternalLink, Radio, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import StatusBadge from '../ui/StatusBadge.jsx'

export function PageHeading({ eyebrow, title, description, action, children }) {
  return (
    <div className="app-page-heading"><div><p className="app-eyebrow">{eyebrow}</p><h1>{title}</h1><p className="app-page-description">{description}</p></div>{action && <div className="app-page-heading__action">{action}</div>}{children}</div>
  )
}

export function Panel({ title, eyebrow, action, className = '', children }) {
  return (
    <section className={`app-panel ${className}`.trim()}><header className="app-panel__header"><div>{eyebrow && <p className="app-eyebrow">{eyebrow}</p>}<h2>{title}</h2></div>{action}</header>{children}</section>
  )
}

export function MetricCard({ label, value, note, status = 'neutral', icon: Icon, href }) {
  const content = <><div className="metric-card__top"><span>{label}</span>{Icon && <span className={`metric-card__icon metric-card__icon--${status}`}><Icon size={15} strokeWidth={1.7} /></span>}</div><strong>{value}</strong><div className="metric-card__bottom"><span className={`metric-card__dot metric-card__dot--${status}`} /><span>{note}</span>{href && <ArrowRight size={13} />}</div></>
  return href ? <Link className="metric-card metric-card--link" to={href}>{content}</Link> : <article className="metric-card">{content}</article>
}

export function StatusPill({ status, children }) {
  const statusKey = status === 'operational' ? 'operational' : status === 'degraded' ? 'degraded' : status === 'critical' || status === 'down' ? 'critical' : 'neutral'
  return <StatusBadge status={statusKey}>{children ?? (status === 'critical' ? 'Down' : status)}</StatusBadge>
}

export function MonitorTable({ rows, compact = false, onSelect, demoActions = true, statusHeading = 'STATUS', showCheckDetails = false }) {
  const [openMenu, setOpenMenu] = useState(null)
  return (
    <div className={`monitor-table-wrap${compact ? ' monitor-table-wrap--compact' : ''}`}>
      <table className="monitor-table">
        <thead><tr>
          <th scope="col">MONITOR</th>
          <th scope="col">{statusHeading}</th>
          {showCheckDetails && <th scope="col">LATEST CHECK</th>}
          {showCheckDetails && <th scope="col">HTTP</th>}
          <th scope="col">RESPONSE</th>
          <th scope="col">LAST CHECKED</th>
          <th scope="col"><span className="sr-only">Actions</span></th>
        </tr></thead>
        <tbody>{rows.map((monitor) => <tr key={monitor.id}>
          <td><div className="monitor-cell"><span className={`monitor-cell__mark monitor-cell__mark--${monitor.status}`}>{demoActions ? <CircleCheck size={13} /> : <Radio size={13} />}</span><span><b>{monitor.name}</b><small><code>{monitor.method}</code> {monitor.host}{monitor.path}</small></span></div></td>
          <td><StatusPill status={monitor.status}>{monitor.statusLabel ?? monitor.status}</StatusPill></td>
          {showCheckDetails && <td>{monitor.latestCheckStatus ? <StatusPill status={monitor.checkBadgeStatus}>{monitor.checkStatusLabel}</StatusPill> : <span className="table-time">Not checked</span>}</td>}
          {showCheckDetails && <td><span className="mono-value">{monitor.responseStatusCode == null ? '—' : `HTTP ${monitor.responseStatusCode}`}</span></td>}
          <td><span className={`mono-value${monitor.status === 'critical' ? ' mono-value--critical' : ''}`}>{monitor.latency == null ? '—' : `${monitor.latency} ms`}</span></td>
          <td><span className="table-time">{monitor.checked === 'Not checked' ? monitor.checked : <time dateTime={monitor.checkedAt || undefined}><Clock3 size={12} />{monitor.checked}</time>}</span></td>
          <td>{demoActions
            ? <div className="table-actions"><button className="icon-action" type="button" aria-label={`Actions for ${monitor.name}`} aria-expanded={openMenu === monitor.id} onClick={() => setOpenMenu(openMenu === monitor.id ? null : monitor.id)}><Ellipsis size={16} /></button>{openMenu === monitor.id && <div className="row-action-menu"><span>DEMO RECORD</span><button type="button" onClick={() => { setOpenMenu(null); onSelect?.(monitor) }}>View details</button><button type="button" onClick={() => setOpenMenu(null)} disabled title="Monitor settings are not persisted">Edit settings</button></div>}</div>
            : <div className="table-actions"><button className="icon-action" type="button" aria-label={`View details for ${monitor.name}`} onClick={() => onSelect?.(monitor)}><Ellipsis size={16} /></button></div>}
          </td>
        </tr>)}</tbody>
      </table>
      {rows.length === 0 && <div className="table-empty"><p>No monitors match these filters.</p><span>Adjust the search or status filter.</span></div>}
    </div>
  )
}

export function IncidentList({ rows, compact = false }) {
  return (
    <div className={`incident-list${compact ? ' incident-list--compact' : ''}`}>{rows.map((incident) => <article className="incident-item" key={incident.id}><span className={`incident-item__icon incident-item__icon--${incident.severity}`}><ShieldAlert size={15} /></span><div className="incident-item__copy"><div className="incident-item__title"><b>{incident.title}</b><span className={`severity-label severity-label--${incident.severity}`}>{incident.severity}</span></div><p>{incident.monitor} <span>·</span> {incident.id}</p></div><div className="incident-item__meta"><span className={`incident-state${incident.state === 'Resolved' ? ' incident-state--resolved' : ''}`}>{incident.state}</span><small>{incident.started}</small></div>{!compact && <ChevronRight className="incident-item__arrow" size={15} />}</article>)}</div>
  )
}

export function ViewAllLink({ to, children = 'View all' }) {
  return <Link className="panel-link" to={to}>{children}<ExternalLink size={12} /></Link>
}
