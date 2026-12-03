import { useEffect, useRef, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import AppShell from './components/app/AppShell.jsx'
import { useAuth } from './components/auth/AuthProvider.jsx'
import { getProtectedRouteState } from './components/auth/protectedRouteState.js'
import AuthPage from './pages/AuthPage.jsx'
import DesignSystemPage from './pages/DesignSystemPage.jsx'
import HomePage from './pages/HomePage.jsx'
import {
  AIIntelligencePage,
  AnalyticsPage,
  MonitorsPage,
  OverviewPage,
  SettingsPage,
  TeamPage,
} from './pages/app/index.jsx'
import { IncidentsPage } from './pages/app/IncidentsPage.jsx'
import AlertChannelsPage from './pages/app/AlertChannelsPage.jsx'
import './styles/app.css'

function ProtectedApplication() {
  const location = useLocation()
  const { user, loading, error, restoreSession } = useAuth()
  const state = getProtectedRouteState({ user, loading, error })

  if (state === 'restoring') return <SessionRestoration />
  if (state === 'unavailable') return <SessionRestorationUnavailable onRetry={restoreSession} />
  if (state === 'unauthenticated') return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <AppShell />
}

function AuthenticationPageRoute() {
  const { user, loading } = useAuth()

  if (loading) return <SessionRestoration />
  return user ? <Navigate to="/app" replace /> : <AuthPage />
}

function SessionRestoration() {
  return (
    <main className="auth-restore" role="status" aria-live="polite" aria-busy="true">
      <span className="auth-restore__spinner" aria-hidden="true" />
      <p>Restoring secure session…</p>
    </main>
  )
}

function SessionRestorationUnavailable({ onRetry }) {
  const [retrying, setRetrying] = useState(false)
  const retryInFlight = useRef(false)

  async function retry() {
    if (retryInFlight.current) return
    retryInFlight.current = true
    setRetrying(true)
    try {
      await onRetry()
    } catch {
      // AuthProvider retains the unavailable state and exposes a retry option.
    } finally {
      retryInFlight.current = false
      setRetrying(false)
    }
  }

  return (
    <main className="auth-restore" role="alert" aria-live="polite">
      <p>VEYRA could not verify your session because the service is temporarily unavailable.</p>
      <p>Your existing session has not been treated as invalid.</p>
      <button className="login-retry" type="button" disabled={retrying} onClick={retry}>
        {retrying ? 'Retrying session restoration…' : 'Retry session restoration'}
      </button>
    </main>
  )
}

export default function App() {
  const { pathname } = useLocation()

  useEffect(() => {
    const isDesignSystem = pathname === '/design-system'
    const isAuth = pathname === '/login' || pathname === '/signup'
    const isApplication = pathname.startsWith('/app') || isAuth
    document.title = isDesignSystem
      ? 'VEYRA — Design System'
      : isApplication
        ? `VEYRA — ${pathname === '/signup' ? 'Sign up' : pathname === '/login' ? 'Sign in' : 'Workspace'}`
        : 'VEYRA — Visibility into every system.'

    const description = document.querySelector('meta[name="description"]')
    description?.setAttribute(
      'content',
      isDesignSystem
        ? 'VEYRA design system — Obsidian Ember / Copper Edition.'
        : pathname === '/app/incidents'
          ? 'Authenticated VEYRA workspace incidents, lifecycle actions, and event history.'
          : pathname === '/app/analytics'
            ? 'Authenticated VEYRA workspace monitor and incident analytics.'
          : pathname === '/app/monitors'
            ? 'Authenticated VEYRA workspace monitors and live health check results.'
          : isApplication
            ? 'Frontend application preview for VEYRA. Workspace, monitoring, and incident data shown here is illustrative.'
            : 'Visibility into every system. VEYRA monitors websites and APIs, detects incidents, and helps engineering teams investigate with evidence-backed AI intelligence.',
    )
  }, [pathname])

  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/design-system" element={<DesignSystemPage />} />
      <Route path="/login" element={<AuthenticationPageRoute />} />
      <Route path="/signup" element={<AuthenticationPageRoute />} />
      <Route path="/app" element={<ProtectedApplication />}>
        <Route index element={<OverviewPage />} />
        <Route path="overview" element={<OverviewPage />} />
        <Route path="monitors" element={<MonitorsPage />} />
        <Route path="incidents" element={<IncidentsPage />} />
        <Route path="ai-intelligence" element={<AIIntelligencePage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="alert-channels" element={<AlertChannelsPage />} />
        <Route path="team" element={<TeamPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
