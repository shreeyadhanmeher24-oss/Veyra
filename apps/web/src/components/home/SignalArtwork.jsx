import { Activity, ArrowDownRight, ArrowUpRight, ScanLine } from 'lucide-react'

const phases = [
  { n: '01', label: 'STEADY STATE', icon: Activity },
  { n: '02', label: 'ANOMALY', icon: ArrowDownRight },
  { n: '03', label: 'DETECTED', icon: ScanLine },
  { n: '04', label: 'RECOVERED', icon: ArrowUpRight },
]

export default function SignalArtwork() {
  return (
    <div className="signal-art" role="img" aria-label="Illustration of a stable service signal, an unexpected disruption detected by VEYRA, and recovery to a steady state">
      <div className="signal-art__topline"><span><i /> LIVE SIGNAL MODEL</span><span>ILLUSTRATIVE FLOW <b>·</b> 01—04</span></div>
      <div className="signal-art__plot">
        <div className="signal-art__plot-label signal-art__plot-label--top">RESPONSE SIGNAL</div>
        <div className="signal-art__plot-label signal-art__plot-label--bottom">TIME →</div>
        <div className="signal-art__grid" />
        <div className="signal-art__threshold"><span>EXPECTED RANGE</span></div>
        <svg className="signal-art__svg" viewBox="0 0 720 250" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="signalLine" x1="0" x2="1"><stop offset="0" stopColor="#D5B98C" /><stop offset=".36" stopColor="#C17A50" /><stop offset=".7" stopColor="#EF7185" /><stop offset="1" stopColor="#67D8B0" /></linearGradient>
            <linearGradient id="signalFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#C17A50" stopOpacity=".14" /><stop offset="1" stopColor="#C17A50" stopOpacity="0" /></linearGradient>
          </defs>
          <path className="signal-art__area" d="M0 126 C30 124 42 130 68 126 S108 123 136 126 S174 130 204 126 S244 124 270 126 L300 127 L321 72 L339 192 L357 52 L375 171 L393 112 L416 126 C441 130 463 122 489 126 S534 130 560 126 S610 123 638 126 S686 128 720 125 L720 250 L0 250Z" />
          <path className="signal-art__trace" d="M0 126 C30 124 42 130 68 126 S108 123 136 126 S174 130 204 126 S244 124 270 126 L300 127 L321 72 L339 192 L357 52 L375 171 L393 112 L416 126 C441 130 463 122 489 126 S534 130 560 126 S610 123 638 126 S686 128 720 125" />
          <path className="signal-art__ghost" d="M0 126 C30 124 42 130 68 126 S108 123 136 126 S174 130 204 126 S244 124 270 126 M416 126 C441 130 463 122 489 126 S534 130 560 126 S610 123 638 126 S686 128 720 125" />
        </svg>
        <div className="signal-art__event signal-art__event--alert"><span /><b>DEVIATION DETECTED</b><small>THRESHOLD CROSSED</small></div>
        <div className="signal-art__event signal-art__event--recover"><span /><b>SIGNAL STABLE</b></div>
        <div className="signal-art__scan" />
      </div>
      <div className="signal-art__phases">{phases.map(({ n, label, icon: Icon }) => <div className="signal-phase" key={n}><span className="signal-phase__icon"><Icon size={13} strokeWidth={1.7} /></span><span className="signal-phase__copy"><b>{n} /</b> {label}</span></div>)}</div>
      <div className="signal-art__foot"><span>CHECK → DEVIATION → INCIDENT → RECOVERY</span><span>VEYRA / SIGNAL MODEL</span></div>
    </div>
  )
}
