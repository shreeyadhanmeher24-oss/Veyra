import { Activity, AlertTriangle, CircleCheck, CircleHelp, Sparkles } from 'lucide-react'

const statusMeta = {
  operational: { label: 'Operational', Icon: CircleCheck },
  degraded: { label: 'Degraded', Icon: Activity },
  critical: { label: 'Critical', Icon: AlertTriangle },
  neutral: { label: 'Awaiting signal', Icon: CircleHelp },
  ai: { label: 'AI insight', Icon: Sparkles },
}

export default function StatusBadge({ status = 'neutral', children }) {
  const { label, Icon } = statusMeta[status] ?? statusMeta.neutral
  return (
    <span className={`status-badge status-badge--${status}`}>
      <Icon size={13} strokeWidth={1.8} aria-hidden="true" />
      {children ?? label}
    </span>
  )
}
