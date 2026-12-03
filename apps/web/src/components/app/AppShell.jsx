import {
  Activity,
  Bell,
  BellRing,
  ChartNoAxesCombined,
  ChevronDown,
  Command,
  LifeBuoy,
  LogOut,
  Menu,
  PanelsTopLeft,
  Radio,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  UsersRound,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../auth/AuthProvider.jsx'
import VeyraLogo from '../ui/VeyraLogo.jsx'
import { navItems } from './demoData.js'
import { isDemoDataPage } from './pageDataSource.js'

const iconMap = { PanelsTopLeft, Radio, ShieldAlert, Sparkles, ChartNoAxesCombined, BellRing, UsersRound, Settings2 }
const utilityItems = [
  { label: 'Team & Workspace', path: '/app/team', icon: 'UsersRound' },
  { label: 'Settings', path: '/app/settings', icon: 'Settings2' },
]
const pageTitles = {
  '/app': 'Overview',
  '/app/overview': 'Overview',
  '/app/monitors': 'Monitors',
  '/app/incidents': 'Incidents',
  '/app/ai-intelligence': 'AI Intelligence',
  '/app/analytics': 'Analytics',
  '/app/alert-channels': 'Alert Channels',
  '/app/team': 'Team & Workspace',
  '/app/settings': 'Settings',
}

function NavigationLink({ item, onNavigate }) {
  const Icon = iconMap[item.icon]
  return (
    <NavLink to={item.path} end className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`} onClick={onNavigate}>
      <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
      <span>{item.label}</span>
      {item.count && <span className="app-nav__count">{item.count}</span>}
    </NavLink>
  )
}

function workspaceMonogram(workspace) {
  return workspace?.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '—'
}

function WorkspaceMenu({ onClose, workspaces, selected, onSelect }) {
  return (
    <div className="workspace-picker">
      <button className="workspace-current" type="button" aria-haspopup="menu" aria-expanded={Boolean(onClose.open)} onClick={onClose.toggle} disabled={workspaces.length === 0}>
        <span className="workspace-avatar">{workspaceMonogram(selected)}</span><span className="workspace-current__text"><b>{selected?.name || 'No workspace'}</b><small>WORKSPACE</small></span>{workspaces.length > 1 && <ChevronDown size={14} aria-hidden="true" />}
      </button>
      {onClose.open && workspaces.length > 1 && <div className="workspace-menu" role="menu" aria-label="Select workspace">
        {workspaces.map((workspace) => <button type="button" key={workspace.id} role="menuitem" onClick={() => { onSelect(workspace.id); onClose.toggle() }}><span className="workspace-avatar workspace-avatar--small">{workspaceMonogram(workspace)}</span><span>{workspace.name}</span>{selected?.id === workspace.id && <span className="menu-check">✓</span>}</button>)}
      </div>}
      {workspaces.length === 0 && <p className="workspace-empty" role="status">No workspace memberships are available for this account.</p>}
    </div>
  )
}

function CommandDialog({ open, onClose }) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const choices = useMemo(() => [...navItems, ...utilityItems].filter((item) => item.label.toLowerCase().includes(query.toLowerCase())), [query])

  useEffect(() => {
    if (!open) return undefined
    const closeOnEscape = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="command-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="command-dialog" role="dialog" aria-modal="true" aria-labelledby="command-title">
        <h2 className="sr-only" id="command-title">Search workspace pages</h2>
        <label className="command-search"><Search size={17} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search pages..." /><kbd>ESC</kbd></label>
        <p className="command-label">WORKSPACE</p>
        <div className="command-results">{choices.map((item) => { const Icon = iconMap[item.icon]; return <button key={item.path} type="button" onClick={() => { navigate(item.path); onClose() }}><Icon size={15} /><span>{item.label}</span><span className="command-enter">↵</span></button> })}{choices.length === 0 && <p className="command-empty">No matching pages.</p>}</div>
        <div className="command-foot"><span><Command size={12} /> COMMAND SEARCH</span><span>PAGE NAVIGATION</span></div>
      </section>
    </div>
  )
}

function NotificationsPopover({ open, onClose, illustrative = true }) {
  if (!open) return null
  if (!illustrative) return <div className="notification-popover" role="dialog" aria-label="Notifications"><div className="popover-title"><b>Notifications</b><button type="button" onClick={onClose} aria-label="Close notifications"><X size={14} /></button></div><p className="popover-note">This menu does not retrieve notification records or show delivery status.</p></div>
  return (
    <div className="notification-popover" role="dialog" aria-label="Notifications">
      <div className="popover-title"><b>Notifications</b><button type="button" onClick={onClose} aria-label="Close notifications"><X size={14} /></button></div>
      <p className="popover-demo">ILLUSTRATIVE ACTIVITY</p>
      <div className="notification-row"><i className="signal-dot signal-dot--critical" /><span><b>Incident opened</b><small>Customer Portal · 18 min ago</small></span></div>
      <div className="notification-row"><i className="signal-dot signal-dot--degraded" /><span><b>Latency above threshold</b><small>Customer Portal · 19 min ago</small></span></div>
      <p className="popover-note">Example activity only. This menu does not retrieve notification records or show delivery status.</p>
    </div>
  )
}

export default function AppShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, workspaces, selectedWorkspaceId, setSelectedWorkspaceId, logout: revokeSession } = useAuth()
  const userName = user?.name || user?.email || 'VEYRA user'
  const userEmail = user?.email || ''
  const initials = userName.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [sidebarProfileOpen, setSidebarProfileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [logoutPending, setLogoutPending] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const selectedWorkspace = workspaces.find(({ id }) => id === selectedWorkspaceId) ?? null
  const isDemoPage = isDemoDataPage(location.pathname)
  const title = pageTitles[location.pathname] ?? 'Overview'
  const closeMobile = () => setMobileOpen(false)
  const toggleWorkspace = () => setWorkspaceOpen((value) => !value)
  const closeSearch = () => setSearchOpen(false)
  async function logout() {
    if (logoutPending) return
    setLogoutError('')
    setLogoutPending(true)
    try {
      await revokeSession()
      navigate('/login', { replace: true })
    } catch {
      setLogoutError('We could not confirm that your session was revoked. Please try logging out again.')
    } finally {
      setLogoutPending(false)
    }
  }

  useEffect(() => {
    const onShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [])

  return (
    <div className={`app-shell${collapsed ? ' app-shell--collapsed' : ''}${mobileOpen ? ' app-shell--mobile-open' : ''}`}>
      {mobileOpen && <button className="app-scrim" type="button" aria-label="Close navigation menu" onClick={closeMobile} />}
      <aside className="app-sidebar" aria-label="Application navigation">
        <div className="app-brand-row"><NavLink to="/app/overview" className="app-brand" aria-label="VEYRA workspace overview"><VeyraLogo size="sm" /><span className="app-brand__edition">WORKSPACE</span></NavLink><button className="sidebar-collapse" type="button" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}><span /></button><button className="mobile-close" type="button" onClick={closeMobile} aria-label="Close navigation"><X size={17} /></button></div>
        <WorkspaceMenu onClose={{ open: workspaceOpen, toggle: toggleWorkspace }} workspaces={workspaces} selected={selectedWorkspace} onSelect={setSelectedWorkspaceId} />
        <div className="app-nav-block"><p className="app-nav__heading">WORKSPACE</p><nav aria-label="Workspace pages">{navItems.map((item) => <NavigationLink key={item.path} item={item} onNavigate={closeMobile} />)}</nav></div>
        <div className="app-nav-block app-nav-block--manage"><p className="app-nav__heading">MANAGE</p><nav aria-label="Workspace management">{utilityItems.map((item) => <NavigationLink key={item.path} item={item} onNavigate={closeMobile} />)}</nav></div>
        <div className="sidebar-helper"><LifeBuoy size={14} /><span>Need a hand?</span><a href="mailto:support@veyra.invalid">Contact support</a></div>
        <div className="sidebar-profile"><span className="profile-avatar">{initials}</span><span className="sidebar-profile__name"><b>{userName}</b><small>{userEmail}</small></span><button type="button" className="profile-more" aria-label="Open profile menu" aria-expanded={sidebarProfileOpen} onClick={() => setSidebarProfileOpen((value) => !value)}>···</button>{sidebarProfileOpen && <div className="profile-menu"><p>ACCOUNT</p><NavLink to="/app/team" onClick={() => setSidebarProfileOpen(false)}><UsersRound size={13} /> Team & Workspace</NavLink><button type="button" onClick={logout} disabled={logoutPending}><LogOut size={13} /> {logoutPending ? 'Logging out…' : 'Log out'}</button></div>}</div>
      </aside>
      <div className="app-main-wrap">
        <header className="app-topbar">
          <div className="app-topbar__left"><button className="mobile-menu-button" type="button" aria-label="Open navigation menu" onClick={() => setMobileOpen(true)}><Menu size={18} /></button><div className="app-breadcrumb"><span>{selectedWorkspace?.name || 'No workspace'}</span><span className="breadcrumb-slash">/</span><b>{title}</b></div></div>
          <div className="app-topbar__actions">{isDemoPage && <span className="demo-indicator"><i /> SAMPLE DATA</span>}<button className="topbar-search" type="button" onClick={() => setSearchOpen(true)} aria-label="Search workspace"><Search size={14} /><span>Search</span><kbd><Command size={10} /> K</kbd></button><div className="notification-wrap"><button className={`topbar-icon-button${notificationsOpen ? ' is-open' : ''}`} type="button" aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen((value) => !value)}><Bell size={16} /></button><NotificationsPopover open={notificationsOpen} onClose={() => setNotificationsOpen(false)} illustrative={isDemoPage} /></div><div className="top-profile-wrap"><button className="topbar-user" type="button" aria-label="Open profile menu" aria-expanded={profileOpen} onClick={() => setProfileOpen((value) => !value)}><span className="profile-avatar profile-avatar--top">{initials}</span><ChevronDown size={13} /></button>{profileOpen && <div className="top-profile-menu"><span className="top-profile-menu__user"><b>{userName}</b><small>{userEmail}</small></span><NavLink to="/app/team" onClick={() => setProfileOpen(false)}><UsersRound size={13} /> Team & Workspace</NavLink><button type="button" onClick={logout} disabled={logoutPending}><LogOut size={13} /> {logoutPending ? 'Logging out…' : 'Log out'}</button></div>}</div></div>
        </header>
        <main className="app-content">{logoutError && <p className="auth-action-error" role="alert">{logoutError}</p>}{isDemoPage && <div className="demo-banner"><span><i /> DEMO DATA</span><p>Illustrative page content and actions are local previews; they are not connected to backend services.</p></div>}<Outlet /></main>
        <footer className="app-footer"><span>VEYRA / WORKSPACE</span><span>OBSIDIAN EMBER · COPPER EDITION</span></footer>
      </div>
      <CommandDialog open={searchOpen} onClose={closeSearch} />
    </div>
  )
}
