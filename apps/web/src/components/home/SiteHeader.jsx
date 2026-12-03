import { ArrowUpRight, Menu } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import VeyraLogo from '../ui/VeyraLogo.jsx'

const links = [
  ['Platform', '#capabilities'],
  ['Solutions', '#workflow'],
  ['Resources', '#intelligence'],
]

export default function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <header className="site-header">
      <a className="site-header__logo" href="#top" aria-label="VEYRA home"><VeyraLogo /></a>
      <button className="site-header__menu" type="button" aria-expanded={menuOpen} aria-controls="site-navigation" onClick={() => setMenuOpen((open) => !open)}>
        <Menu size={20} aria-hidden="true" /><span className="sr-only">{menuOpen ? 'Close navigation' : 'Open navigation'}</span>
      </button>
      <nav className={`site-nav ${menuOpen ? 'site-nav--open' : ''}`} id="site-navigation" aria-label="Main navigation">
        {links.map(([label, href]) => <a key={label} href={href} onClick={() => setMenuOpen(false)}>{label}</a>)}
        <span className="site-nav__divider" />
        <Link className="site-nav__signin" to="/login" onClick={() => setMenuOpen(false)}>Sign in</Link>
        <Link className="site-nav__cta" to="/signup" onClick={() => setMenuOpen(false)}>Sign up <ArrowUpRight size={14} aria-hidden="true" /></Link>
      </nav>
    </header>
  )
}
