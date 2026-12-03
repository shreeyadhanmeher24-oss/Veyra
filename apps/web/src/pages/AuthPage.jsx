import { useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, ShieldCheck } from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import VeyraLogo from '../components/ui/VeyraLogo.jsx'
import { useAuth } from '../components/auth/AuthProvider.jsx'
import { getAuthErrorFeedback } from '../components/auth/authFeedback.js'

export default function AuthPage() {
  const location = useLocation()
  const { pathname } = location
  const navigate = useNavigate()
  const { user, loading, error: restoreError, login, signup, restoreSession } = useAuth()
  const formRef = useRef(null)
  const submissionInFlight = useRef(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [retryableError, setRetryableError] = useState(false)
  const [retryMode, setRetryMode] = useState(null)
  const isSignup = pathname === '/signup'
  const restoreFeedback = restoreError ? getAuthErrorFeedback(restoreError, { isSessionRestore: true }) : null
  const visibleError = formError || restoreFeedback?.message
  const visibleRetryable = retryableError || (!formError && restoreFeedback?.retryable)
  const visibleRetryMode = retryMode || (!formError && restoreFeedback?.retryMode)

  if (!loading && user) return <Navigate to="/app" replace />

  async function handleSubmit(event) {
    event.preventDefault()
    if (submissionInFlight.current || visibleRetryMode === 'restore-session') return
    submissionInFlight.current = true
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') || '').trim()
    const password = String(form.get('password') || '')
    setFormError('')
    setRetryableError(false)
    setRetryMode(null)
    setIsSubmitting(true)

    try {
      if (isSignup) {
        const name = String(form.get('name') || '').trim()
        await signup({ name, email, password })
      } else {
        await login({ email, password })
      }
      navigate(location.state?.from || '/app', { replace: true })
    } catch (error) {
      const feedback = getAuthErrorFeedback(error, { isSignup })
      setFormError(feedback.message)
      setRetryableError(feedback.retryable)
      setRetryMode(feedback.retryMode)
    } finally {
      submissionInFlight.current = false
      setIsSubmitting(false)
    }
  }

  async function retrySessionRestoration() {
    if (submissionInFlight.current) return
    submissionInFlight.current = true
    setIsSubmitting(true)
    setFormError('')
    setRetryableError(false)
    setRetryMode(null)
    try {
      await restoreSession()
    } catch (error) {
      error.authSessionCreated = true
      const feedback = getAuthErrorFeedback(error, { isSignup })
      setFormError(feedback.message)
      setRetryableError(feedback.retryable)
      setRetryMode(feedback.retryMode)
    } finally {
      submissionInFlight.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <main className="login-page">
      <div className="login-page__grid" aria-hidden="true" />
      <header className="login-header">
        <Link to="/" aria-label="Return to VEYRA home"><VeyraLogo /></Link>
        <span>{isSignup ? 'CREATE ACCOUNT' : 'WORKSPACE ACCESS'}</span>
      </header>
      <section className="login-card" aria-labelledby="auth-title">
        <Link className="login-back" to="/"><ArrowLeft size={13} /> Back to VEYRA</Link>
        <div className="login-icon"><ShieldCheck size={19} /></div>
        <p className="app-eyebrow">{isSignup ? 'START WITH VEYRA' : 'WORKSPACE SIGN IN'}</p>
        <h1 id="auth-title">{isSignup ? 'Create your account.' : 'Welcome back.'}</h1>
        <p className="login-card__copy">{isSignup ? 'Set up your VEYRA account to bring your service signals into one place.' : 'Sign in to continue to your VEYRA workspace.'}</p>
      <form ref={formRef} onSubmit={handleSubmit}>
          {isSignup && <label>Full name<input type="text" name="name" autoComplete="name" placeholder="Your name" maxLength={100} required /></label>}
          <label>Email address<input type="email" name="email" autoComplete="email" placeholder="you@company.com" maxLength={320} required /></label>
          <label>Password<input type="password" name="password" autoComplete={isSignup ? 'new-password' : 'current-password'} placeholder={isSignup ? 'Create a password' : 'Enter your password'} minLength={isSignup ? 12 : undefined} maxLength={256} required />{isSignup && <small className="auth-password-hint">Use 12–256 characters.</small>}</label>
          <button className="app-primary-button login-submit" type="submit" disabled={isSubmitting || loading || visibleRetryMode === 'restore-session'}>{isSubmitting ? 'Please wait…' : visibleRetryMode === 'restore-session' ? 'Session pending…' : isSignup ? 'Create account' : 'Sign in'} {!isSubmitting && visibleRetryMode !== 'restore-session' && <ArrowUpRight size={14} />}</button>
        </form>
        {visibleError && <div className="login-message" role="alert"><p>{visibleError}</p>{visibleRetryable && <button className="login-retry" type="button" disabled={isSubmitting || loading} onClick={visibleRetryMode === 'restore-session' ? retrySessionRestoration : () => formRef.current?.requestSubmit()}>{isSubmitting ? 'Retrying…' : visibleRetryMode === 'restore-session' ? 'Retry session restoration' : 'Retry sign in'}</button>}</div>}
        <p className="auth-switch">{isSignup ? 'Already have an account?' : 'New to VEYRA?'} <Link to={isSignup ? '/login' : '/signup'}>{isSignup ? 'Sign in' : 'Create an account'}</Link></p>
        <div className="login-demo"><i /> SECURE SESSION · HTTPONLY COOKIE</div>
      </section>
      <footer className="login-footer"><span>Visibility into every system.</span><span>OBSIDIAN EMBER / COPPER EDITION</span></footer>
    </main>
  )
}
