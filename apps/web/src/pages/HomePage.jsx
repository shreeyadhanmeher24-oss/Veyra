import {
  ArrowDown,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  Check,
  ChevronRight,
  CircleCheck,
  Clock3,
  Eye,
  Fingerprint,
  Radio,
  ScanLine,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Waves,
} from 'lucide-react'
import SiteHeader from '../components/home/SiteHeader.jsx'
import { Link } from 'react-router'
import SignalArtwork from '../components/home/SignalArtwork.jsx'
import ProductPreview from '../components/home/ProductPreview.jsx'
import SectionHeading from '../components/ui/SectionHeading.jsx'
import VeyraLogo from '../components/ui/VeyraLogo.jsx'
import '../styles/home.css'

const capabilities = [
  { n: '01', verb: 'MONITOR', title: 'Know what is responding.', description: 'Run scheduled health checks across your registered websites and API endpoints. Keep uptime, response times, and HTTP status codes in one clear view.', icon: Radio, detail: 'SCHEDULED CHECKS / ENDPOINT HEALTH' },
  { n: '02', verb: 'DETECT', title: 'See the change sooner.', description: 'Surface endpoint failures, latency spikes, and service disruptions with monitoring rules your team can configure.', icon: ScanLine, detail: 'THRESHOLDS / INCIDENT SIGNALS' },
  { n: '03', verb: 'INVESTIGATE', title: 'Start with the evidence.', description: 'Turn incident timelines and check history into an AI-assisted summary, possible causes, and useful next steps.', icon: BrainCircuit, detail: 'EVIDENCE / AI-ASSISTED CONTEXT' },
  { n: '04', verb: 'RESOLVE', title: 'Close the loop.', description: 'Track incidents as they evolve, communicate updates, and identify when monitored services recover.', icon: CircleCheck, detail: 'TIMELINE / RECOVERY' },
]

const workflow = [
  { n: '01', name: 'MONITOR', copy: 'Scheduled checks create a dependable view of endpoint health.', icon: Radio },
  { n: '02', name: 'DETECT', copy: 'Configured rules surface changes that need attention.', icon: ScanLine },
  { n: '03', name: 'INVESTIGATE', copy: 'Evidence and AI-assisted context help teams ask better questions.', icon: BrainCircuit },
  { n: '04', name: 'RESOLVE', copy: 'Incident updates make recovery visible to the whole team.', icon: CircleCheck },
]

function Hero() {
  return (
    <section className="home-hero" aria-labelledby="hero-title">
      <div className="home-hero__backdrop" aria-hidden="true"><div className="home-hero__orb" /><div className="home-hero__grid" /></div>
      <div className="home-container home-hero__inner">
        <div className="home-hero__copy"><div className="home-eyebrow"><span /> SYSTEM VISIBILITY / INCIDENT INTELLIGENCE</div><p className="home-hero__tagline">Visibility into every system.</p><h1 id="hero-title">Your systems deserve<br />more than a <em>status check.</em></h1><p className="home-hero__description">Monitor every endpoint. Detect disruptions before they escalate. Investigate incidents with evidence-backed AI intelligence.</p><div className="home-hero__actions"><Link className="home-button home-button--primary" to="/signup">Start monitoring <ArrowUpRight size={16} /></Link><a className="home-button home-button--text" href="#capabilities">Explore the platform <ArrowRight size={15} /></a></div><p className="home-hero__note"><span className="note-rule" /> Public preview · signup is not connected to an account service</p></div>
        <div className="home-hero__visual"><SignalArtwork /></div>
        <a href="#problem" className="home-hero__scroll"><span>SCROLL TO EXPLORE</span><ArrowDown size={13} /></a>
      </div>
      <div className="home-hero__edge"><span>V / 01</span><span>OBSIDIAN EMBER — COPPER EDITION</span></div>
    </section>
  )
}

function ProblemSection() {
  const issues = [
    ['01', 'Unexpected downtime', 'A service fails between checks, and the first signal comes from a customer.'],
    ['02', 'API failures', 'A dependency returns errors while the rest of the stack still looks green.'],
    ['03', 'Unnoticed latency', 'Slow responses creep upward before anyone sees a pattern.'],
    ['04', 'Delayed detection', 'Thresholds are unclear, so important changes blend into background noise.'],
    ['05', 'Fragmented investigation', 'Evidence lives across tools, timelines, and conversations.'],
  ]
  return (
    <section className="problem-section" id="problem">
      <div className="home-container">
        <div className="problem-head"><div><div className="home-eyebrow"><span /> THE SIGNAL GETS LOST</div><h2>When systems drift,<br /><em>clarity should not.</em></h2></div><p>Modern services generate more signals than teams can hold in their heads. The hard part is seeing what changed, when it changed, and what deserves attention.</p></div>
        <div className="problem-layout"><div className="problem-index" aria-hidden="true"><span>OPERATIONAL REALITY</span><div className="problem-index__line"><i /><i /><i /><i /><i /></div><span>FIVE COMMON FRICTIONS</span></div><div className="problem-list">{issues.map(([n, title, copy]) => <article className="problem-item" key={n}><span className="problem-item__n">{n}</span><h3>{title}</h3><p>{copy}</p><ArrowDownRight size={15} aria-hidden="true" /></article>)}</div></div>
      </div>
    </section>
  )
}

function IntroSection() {
  return (
    <section className="intro-section" id="platform"><div className="home-container intro-layout"><div className="intro-mark" aria-hidden="true"><div className="intro-mark__circle"><VeyraLogo variant="mark" size="lg" /></div><span className="intro-mark__orbit intro-mark__orbit--one" /><span className="intro-mark__orbit intro-mark__orbit--two" /><span className="intro-mark__coordinate">SIGNAL / 04</span><span className="intro-mark__coordinate intro-mark__coordinate--bottom">SYSTEM / 01</span></div><div className="intro-copy"><div className="home-eyebrow"><span /> INTRODUCING VEYRA</div><h2>One view from<br /><em>signal to response.</em></h2><p>VEYRA brings system monitoring, incident detection, and AI-assisted investigation into one considered workflow. Every check becomes context. Every incident has a timeline. Every suggestion starts with evidence.</p><div className="intro-points"><span><Check size={13} /> Endpoint health, at a glance</span><span><Check size={13} /> Incidents with their evidence attached</span><span><Check size={13} /> AI suggestions framed as hypotheses</span></div><a className="text-link" href="#workflow">See how it works <ArrowRight size={14} /></a></div></div></section>
  )
}

function CapabilitiesSection() {
  return (
    <section className="capabilities-section" id="capabilities"><div className="home-container"><SectionHeading index="01 / 04" eyebrow="THE VEYRA PLATFORM" title="From first signal to full context." description="Four connected capabilities give engineering teams a calmer way to understand service health and respond to change." /><div className="capability-grid">{capabilities.map(({ n, verb, title, description, icon: Icon, detail }) => <article className="capability" key={n}><div className="capability__top"><span>{n}</span><Icon size={19} strokeWidth={1.5} /></div><p className="capability__verb">{verb}</p><h3>{title}</h3><p className="capability__description">{description}</p><div className="capability__foot"><span>{detail}</span><ChevronRight size={14} /></div></article>)}</div></div></section>
  )
}

function WorkflowSection() {
  return (
    <section className="workflow-section" id="workflow"><div className="home-container"><div className="workflow-head"><div><div className="home-eyebrow"><span /> A CLEARER RESPONSE PATH</div><h2>Four steps.<br /><em>One continuous signal.</em></h2></div><p>Monitoring data becomes useful when teams can move from detection to understanding without losing the thread.</p></div><div className="workflow-line" aria-hidden="true"><span /><span /><span /><span /><i /></div><div className="workflow-steps">{workflow.map(({ n, name, copy, icon: Icon }) => <article className="workflow-step" key={n}><div className="workflow-step__meta"><span>{n}</span><Icon size={17} /></div><h3>{name}</h3><p>{copy}</p></article>)}</div><div className="workflow-note"><Waves size={14} /><span>CHECKS FEED THE INCIDENT. CONTEXT MOVES WITH IT.</span><span>VEYRA / FLOW</span></div></div></section>
  )
}

function IntelligenceSection() {
  return (
    <section className="intelligence-section" id="intelligence"><div className="home-container intelligence-layout"><div className="intelligence-copy"><div className="home-eyebrow home-eyebrow--rose"><span /> AI-ASSISTED INVESTIGATION</div><h2>Make the first question<br />a <em>better one.</em></h2><p>During an incident, VEYRA can organize available monitoring evidence into a useful starting point for your team.</p><ul><li><span><Check size={12} /></span>Summarize incident information</li><li><span><Check size={12} /></span>Interpret available monitoring evidence</li><li><span><Check size={12} /></span>Suggest possible causes to investigate</li><li><span><Check size={12} /></span>Recommend practical next steps</li></ul><div className="intelligence-disclaimer"><ShieldCheck size={14} /><span>Suggestions are hypotheses grounded in available evidence, not confirmed root causes. Your team stays in control.</span></div></div><div className="intelligence-art"><div className="intelligence-art__top"><span><Sparkles size={14} /> INVESTIGATION NOTE</span><span>AI / ADVISORY</span></div><div className="intelligence-art__body"><div className="intelligence-art__signal"><span className="intelligence-art__icon"><BrainCircuit size={18} /></span><div><span className="micro-home-label">INCIDENT CONTEXT</span><h3>Events API response delays</h3></div></div><div className="intelligence-art__divider"><span>AVAILABLE EVIDENCE</span><i /></div><div className="intelligence-evidence"><div><Clock3 size={13} /><span>Latency increased before failures</span><b>CHECK HISTORY</b></div><div><TriangleAlert size={13} /><span>Intermittent upstream timeouts</span><b>HTTP OUTCOME</b></div><div><Fingerprint size={13} /><span>Incident began after a deploy window</span><b>TIMELINE</b></div></div><div className="intelligence-hypothesis"><span className="hypothesis-mark"><Sparkles size={13} /></span><div><span className="micro-home-label">POSSIBLE CAUSE / HYPOTHESIS</span><p>A recent upstream change may be contributing to the elevated response times. Compare dependency health around the event window.</p></div></div><div className="intelligence-art__footer"><span><ShieldCheck size={12} /> EVIDENCE-LINKED · HUMAN REVIEW</span><ArrowUpRight size={14} /></div></div><span className="intelligence-art__note">ILLUSTRATIVE EXAMPLE / NOT A LIVE ANALYSIS</span></div></div></section>
  )
}

function PreviewSection() {
  return (
    <section className="preview-section" id="product-preview"><div className="home-container"><div className="preview-intro"><div><div className="home-eyebrow"><span /> A VIEW INTO THE PRODUCT</div><h2>Operational detail.<br /><em>Without the noise.</em></h2></div><p>See endpoint health, recent incidents, response-time patterns, and activity in one workspace. This concept preview uses illustrative sample data and is not connected to live services.</p></div><ProductPreview /></div></section>
  )
}

function FinalCta() {
  return (
    <section className="final-cta" id="get-started"><div className="final-cta__grid" aria-hidden="true" /><div className="home-container final-cta__inner"><div className="final-cta__eyebrow"><span /> READY WHEN YOU ARE <span /></div><h2>See your systems clearly.<br /><em>Act before it matters.</em></h2><p>Bring your websites and API endpoints into one place. Follow each signal from the first check through investigation and recovery.</p><Link className="home-button home-button--primary" to="/signup">Get started <ArrowUpRight size={16} /></Link><span className="final-cta__note">SIGNUP IS A FRONTEND PREVIEW · NO ACCOUNT IS CREATED</span></div></section>
  )
}

function SiteFooter() {
  return (
    <footer className="site-footer"><div className="home-container"><div className="site-footer__main"><div className="site-footer__brand"><a href="#top" aria-label="VEYRA home"><VeyraLogo /></a><p>Visibility into every system.</p><span>OBSIDIAN EMBER / COPPER EDITION</span></div><div className="site-footer__column"><b>PLATFORM</b><a href="#capabilities">Monitor</a><a href="#capabilities">Detect</a><a href="#intelligence">Investigate</a><a href="#workflow">Resolve</a></div><div className="site-footer__column"><b>EXPLORE</b><a href="#platform">About VEYRA</a><a href="#workflow">How it works</a><a href="#product-preview">Product preview</a><a href="/design-system">Design system</a></div><div className="site-footer__column"><b>RESOURCES</b><a href="#intelligence">AI investigation</a><a href="#problem">Why visibility matters</a><Link to="/signup">Get started</Link><Link to="/login">Sign in</Link></div></div><div className="site-footer__bottom"><span>© 2026 VEYRA. ALL RIGHTS RESERVED.</span><span>VISIBILITY INTO EVERY SYSTEM.</span><a href="#top">BACK TO TOP <ArrowUpRight size={12} /></a></div></div></footer>
  )
}

export default function HomePage() {
  return (
    <div className="public-home" id="top"><a className="home-skip" href="#main-content">Skip to content</a><SiteHeader /><main id="main-content"><Hero /><ProblemSection /><IntroSection /><CapabilitiesSection /><WorkflowSection /><IntelligenceSection /><PreviewSection /><FinalCta /></main><SiteFooter /></div>
  )
}
