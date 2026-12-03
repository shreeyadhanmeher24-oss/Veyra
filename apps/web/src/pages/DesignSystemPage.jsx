import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Braces,
  Check,
  ChevronDown,
  Command,
  Copy,
  Fingerprint,
  MousePointer2,
  Radio,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import SectionHeading from '../components/ui/SectionHeading.jsx'
import StatusBadge from '../components/ui/StatusBadge.jsx'
import VeyraLogo from '../components/ui/VeyraLogo.jsx'

const palette = [
  { name: 'Obsidian', value: '#0D0D0D', role: 'Canvas', color: 'var(--obsidian)' },
  { name: 'Black Iron', value: '#171615', role: 'Surface / raised', color: 'var(--black-iron)' },
  { name: 'Dark Charcoal', value: '#211F1D', role: 'Panel', color: 'var(--dark-charcoal)' },
  { name: 'Graphite', value: '#302C29', role: 'Inset surface', color: 'var(--graphite)' },
  { name: 'Ash Border', value: '#403A35', role: 'Hairline / border', color: 'var(--ash-border)' },
  { name: 'Burnished Copper', value: '#C17A50', role: 'Primary accent', color: 'var(--burnished-copper)' },
  { name: 'Antique Gold', value: '#D5B98C', role: 'Highlight', color: 'var(--antique-gold)' },
  { name: 'Muted Rose', value: '#A77A8C', role: 'AI signature', color: 'var(--muted-rose)' },
  { name: 'Warm Ivory', value: '#F0ECE5', role: 'Primary text', color: 'var(--warm-ivory)' },
  { name: 'Warm Grey', value: '#A9A29A', role: 'Secondary text', color: 'var(--warm-grey)' },
]

const semantic = [
  { name: 'Operational', value: '#67D8B0', status: 'operational' },
  { name: 'Degraded', value: '#E5B65C', status: 'degraded' },
  { name: 'Critical', value: '#EF7185', status: 'critical' },
]

const outlineItems = [
  ['01', 'Colour', '#colour'],
  ['02', 'Type', '#type'],
  ['03', 'Controls', '#controls'],
  ['04', 'Signal states', '#states'],
  ['05', 'Surfaces', '#surfaces'],
  ['06', 'Brand mark', '#brand'],
]

function Swatch({ item }) {
  return (
    <div className="swatch">
      <div className="swatch__sample" style={{ '--swatch-color': item.color }} />
      <div className="swatch__meta">
        <span className="swatch__name">{item.name}</span>
        <span className="swatch__role">{item.role}</span>
        <code>{item.value}</code>
      </div>
    </div>
  )
}

function Sidebar() {
  return (
    <aside className="sidebar" aria-label="Design system navigation">
      <a className="sidebar__brand" href="#top" aria-label="VEYRA design system home">
        <VeyraLogo size="sm" />
      </a>
      <div className="sidebar__rule" />
      <p className="sidebar__label">FOUNDATIONS</p>
      <nav>
        {outlineItems.map(([number, label, href]) => (
          <a className={`sidebar__link ${number === '01' ? 'is-active' : ''}`} href={href} key={number}>
            <span className="sidebar__number">{number}</span>{label}
          </a>
        ))}
      </nav>
      <div className="sidebar__bottom">
        <div className="sidebar__edition"><span />COPPER EDITION</div>
        <span className="sidebar__version">FOUNDATION / 01</span>
      </div>
    </aside>
  )
}

function Topbar() {
  return (
    <header className="topbar">
      <div className="topbar__crumb"><span>DESIGN SYSTEM</span><ArrowRight size={12} /><span>FOUNDATIONS</span></div>
      <div className="topbar__right"><span className="topbar__live"><i /> SYSTEM DESIGN</span><span className="topbar__divider" /><span className="topbar__edition">OBSIDIAN EMBER</span></div>
    </header>
  )
}

function ColourSection() {
  return (
    <section className="showcase-section" aria-labelledby="colour-title">
      <SectionHeading index="01" eyebrow="FOUNDATIONS / COLOUR" title="A considered spectrum." description="Dark mineral surfaces hold the interface. Copper carries intent; state colours stay reserved for system meaning." id="colour" />
      <div className="palette-grid">{palette.map((item) => <Swatch item={item} key={item.name} />)}</div>
      <div className="semantic-panel">
        <div className="semantic-panel__intro"><span className="micro-label">SIGNAL ONLY</span><p>Semantic hues are reserved for monitoring state. They never become decoration.</p></div>
        <div className="semantic-panel__items">{semantic.map((item) => <div className="semantic-swatch" key={item.name}><span className={`semantic-swatch__dot semantic-swatch__dot--${item.status}`} /><span>{item.name}</span><code>{item.value}</code></div>)}</div>
      </div>
    </section>
  )
}

function TypeSection() {
  return (
    <section className="showcase-section" aria-label="Typography specimens">
      <SectionHeading index="02" eyebrow="FOUNDATIONS / TYPE" title="Clarity with character." description="Editorial headlines. Quietly precise interface copy. Monospaced data with a clear rhythm." id="type" />
      <div className="type-specimen">
        <div className="type-row type-row--display"><span className="type-row__label">DISPLAY / SPACE GROTESK</span><div><p className="display-sample">See the signal.<br /><em>Find the source.</em></p><span className="type-row__detail">56 / 1.02 — Semibold, tight tracking</span></div></div>
        <div className="type-row"><span className="type-row__label">HEADING / SPACE GROTESK</span><div><h3 className="heading-sample">Clarity when systems are under pressure.</h3><span className="type-row__detail">24 / 1.25 — Medium</span></div></div>
        <div className="type-row"><span className="type-row__label">BODY / INTER</span><div><p className="body-sample">An incident is a moment in a larger story. VEYRA brings the evidence, context, and next step into focus.</p><span className="type-row__detail">15 / 1.7 — Regular</span></div></div>
        <div className="type-row"><span className="type-row__label">SYSTEM / IBM PLEX MONO</span><div><p className="mono-sample">GET&nbsp; /api/v1/health &nbsp;·&nbsp; 503 SERVICE_UNAVAILABLE</p><span className="type-row__detail">12 / 1.5 — Medium</span></div></div>
      </div>
    </section>
  )
}

function ControlsSection() {
  return (
    <section className="showcase-section" aria-label="Interactive controls">
      <SectionHeading index="03" eyebrow="COMPONENTS / INPUT" title="Quietly responsive." description="Controls are direct and tactile. Focus is visible; hover is restrained; hierarchy comes from contrast and shape." id="controls" />
      <div className="controls-grid">
        <div className="component-panel component-panel--buttons"><span className="panel-kicker">BUTTONS <span>01 / 04</span></span><div className="button-stack"><div className="button-example"><Button icon>New monitor</Button><span>Primary / default</span></div><div className="button-example"><Button variant="secondary" icon>View details</Button><span>Secondary / default</span></div><div className="button-example"><Button variant="quiet">Cancel</Button><span>Quiet / default</span></div><div className="button-example"><Button disabled>Unavailable</Button><span>Primary / disabled</span></div></div><div className="button-states"><span><i className="state-dot state-dot--default" />DEFAULT</span><ArrowRight size={13} /><span><i className="state-dot state-dot--hover" />HOVER</span><ArrowRight size={13} /><span><i className="state-dot state-dot--focus" />FOCUS</span></div></div>
        <div className="component-panel component-panel--inputs"><span className="panel-kicker">TEXT INPUT <span>02 / 04</span></span><label className="field-label" htmlFor="endpoint-field">ENDPOINT URL <span>REQUIRED</span></label><div className="input-wrap"><Radio size={15} /><input id="endpoint-field" type="url" placeholder="https://service.example/health" /><ChevronDown size={15} /></div><p className="field-hint">The address VEYRA will check from its monitoring network.</p><label className="field-label field-label--spaced" htmlFor="interval-field">CHECK INTERVAL</label><div className="input-wrap input-wrap--select"><input id="interval-field" value="Every 60 seconds" readOnly /><ChevronDown size={15} /></div><div className="input-wrap input-wrap--error"><input aria-label="Example invalid field" value="internal host" readOnly /><span className="input-error">Enter a public HTTPS address.</span></div></div>
        <div className="component-panel component-panel--focus"><span className="panel-kicker">KEYBOARD FOCUS <span>03 / 04</span></span><div className="focus-demo"><div className="focus-demo__frame"><Button variant="secondary" icon>Focused action</Button><span className="focus-demo__ring" /></div><p>High-contrast copper ring<br />visible against every surface.</p><span className="kbd-hint"><Command size={12} /> TAB TO NAVIGATE</span></div></div>
        <div className="component-panel component-panel--icon"><span className="panel-kicker">ICONOGRAPHY <span>04 / 04</span></span><div className="icon-grid"><div><ShieldCheck /><span>TRUST</span></div><div><Terminal /><span>RUNTIME</span></div><div><Braces /><span>API</span></div><div><Fingerprint /><span>IDENTITY</span></div><div><MousePointer2 /><span>ACTION</span></div><div><Copy /><span>UTILITY</span></div></div></div>
      </div>
    </section>
  )
}

function StatesSection() {
  return (
    <section className="showcase-section" aria-label="Status and AI treatments">
      <SectionHeading index="04" eyebrow="COMPONENTS / SIGNAL" title="Status means something." description="One colour, one meaning. AI assistance has its own muted rose treatment and stays visibly separate from system state." id="states" />
      <div className="signal-grid">
        <div className="component-panel signal-panel"><span className="panel-kicker">SYSTEM STATES <span>LIVE LANGUAGE</span></span><div className="badge-list"><div><StatusBadge status="operational" /><span>Checks are passing.</span></div><div><StatusBadge status="degraded" /><span>Performance is affected.</span></div><div><StatusBadge status="critical" /><span>An incident is active.</span></div><div><StatusBadge status="neutral" /><span>No check has run yet.</span></div></div><div className="status-divider" /><div className="state-inline"><span className="pulse-mark" /><span>MONITORING ACTIVE</span><code>LISTENING FOR CHANGE</code></div></div>
        <div className="ai-panel"><div className="ai-panel__top"><span className="ai-mark"><Sparkles size={15} /></span><span className="micro-label">INVESTIGATION ASSIST</span><span className="ai-panel__tag">AI / ADVISORY</span></div><h3>Evidence, put in context.</h3><p>Related timeout events appeared after the latest deployment window. Review the upstream dependency before attributing cause.</p><div className="ai-panel__evidence"><span>BASED ON</span><span className="evidence-chip"><Radio size={12} />CHECK HISTORY</span><span className="evidence-chip"><Terminal size={12} />INCIDENT EVENTS</span></div><div className="ai-panel__footer"><span><Sparkles size={13} />AI-GENERATED · VERIFY BEFORE ACTION</span><ArrowUpRight size={15} /></div></div>
      </div>
    </section>
  )
}

function SurfacesSection() {
  return (
    <section className="showcase-section" aria-label="Surface and data examples">
      <SectionHeading index="05" eyebrow="COMPONENTS / SURFACE" title="Structure over ornament." description="Layered charcoal, fine rules, and generous breathing room make dense operational information easier to scan." id="surfaces" />
      <div className="surface-grid">
        <article className="surface-card"><div className="surface-card__head"><span className="micro-label">PANEL / DEFAULT</span><span className="surface-card__symbol"><ArrowUpRight size={15} /></span></div><div className="surface-card__body"><h3>Service configuration</h3><p>Manage the signal source and define what healthy means for this endpoint.</p></div><div className="surface-card__foot"><span>CONFIGURATION</span><span>EDIT SETTINGS <ArrowRight size={13} /></span></div></article>
        <article className="surface-card surface-card--inset"><div className="surface-card__head"><span className="micro-label">PANEL / INSET</span><span className="surface-card__symbol"><Check size={15} /></span></div><div className="surface-card__body"><h3>Evidence stays close.</h3><p>Context sits beside the event it explains, with provenance easy to inspect.</p></div><div className="surface-card__foot"><span>EVENT CONTEXT</span><span>TRACEABLE</span></div></article>
        <article className="data-card"><div className="data-card__head"><span className="micro-label">TECHNICAL DATA / MONO</span><span className="data-card__copy"><Copy size={13} /> COPY</span></div><div className="data-card__rows"><div><span>METHOD</span><code>GET</code></div><div><span>PATH</span><code>/api/v1/health</code></div><div><span>RESPONSE</span><code className="data-card__critical">503 SERVICE_UNAVAILABLE</code></div><div><span>REQUEST ID</span><code>req_8fb2…c10e</code></div></div><div className="data-card__foot"><span>EXAMPLE EVENT PAYLOAD</span><span>REDACTED FIELDS <ShieldCheck size={13} /></span></div></article>
      </div>
    </section>
  )
}

function BrandSection() {
  return (
    <section className="showcase-section showcase-section--brand" aria-label="VEYRA brand mark">
      <SectionHeading index="06" eyebrow="IDENTITY / VEYRA" title="A signal of its own." description="An original waveform mark: three measured peaks bracketed by live endpoints. Built to hold its shape at small sizes." id="brand" />
      <div className="brand-stage">
        <div className="brand-stage__main"><span className="micro-label">PRIMARY LOCKUP / DARK</span><VeyraLogo size="lg" /><span className="brand-stage__caption">OBSIDIAN EMBER / COPPER EDITION</span></div>
        <div className="brand-stage__variants"><div><span className="micro-label">MARK / 24PX</span><span className="brand-chip"><VeyraLogo variant="mark" size="sm" /></span></div><div><span className="micro-label">WORDMARK / COPPER</span><span className="word-only">VEYRA<span>.</span></span></div><div><span className="micro-label">WORDMARK / IVORY</span><span className="word-only word-only--ivory">VEYRA<span>.</span></span></div></div>
      </div>
    </section>
  )
}

export default function DesignSystemPage() {
  return (
    <div className="design-shell" id="top">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Sidebar />
      <main className="main-area" id="main-content">
        <Topbar />
        <div className="page-content">
          <section className="hero-block">
            <div className="hero-block__copy"><div className="hero-kicker"><span className="hero-kicker__line" />PRODUCT LANGUAGE <span>·</span> 2026</div><h1>Built for the<br /><em>moments that matter.</em></h1><p className="hero-block__summary">A visual system for seeing clearly when infrastructure gets complicated. Precise by nature. Warm by design.</p><div className="hero-meta"><span><i /> FOUNDATION / 01</span><span>OBSIDIAN EMBER <b>—</b> COPPER EDITION</span></div></div>
            <div className="hero-art" aria-hidden="true"><div className="hero-art__ring hero-art__ring--outer" /><div className="hero-art__ring hero-art__ring--middle" /><div className="hero-art__ring hero-art__ring--inner" /><div className="hero-art__axis hero-art__axis--horizontal" /><div className="hero-art__axis hero-art__axis--vertical" /><div className="hero-art__core"><VeyraLogo variant="mark" size="lg" /></div><span className="hero-art__annotation hero-art__annotation--top">SIGNAL / 01</span><span className="hero-art__annotation hero-art__annotation--bottom">NOISE → CLARITY</span><span className="hero-art__pin hero-art__pin--a" /><span className="hero-art__pin hero-art__pin--b" /></div>
            <div className="hero-bottom"><span>DESIGN SYSTEM <ArrowDownRight size={14} /></span><span>BUILT ON EVIDENCE. DESIGNED FOR CLARITY.</span></div>
          </section>
          <ColourSection />
          <TypeSection />
          <ControlsSection />
          <StatesSection />
          <SurfacesSection />
          <BrandSection />
          <footer className="page-footer"><VeyraLogo size="sm" /><span>VEYRA DESIGN SYSTEM <b>·</b> OBSIDIAN EMBER / COPPER EDITION</span><a href="#top">BACK TO TOP <ArrowUpRight size={12} /></a></footer>
        </div>
      </main>
      <div className="mobile-rail" aria-hidden="true"><VeyraLogo variant="mark" size="sm" /><span>FOUNDATION / 01</span><span className="mobile-rail__dot" /></div>
    </div>
  )
}
