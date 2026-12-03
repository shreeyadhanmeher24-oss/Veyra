import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { apiRequest } from '../../lib/apiClient.js'
import { createSingleFlightRequest, loginAndRestoreSession } from './sessionRequests.js'
import { chooseWorkspaceId, normalizeWorkspaces, readSelectedWorkspaceId, storeSelectedWorkspaceId } from './workspaceState.js'

const AuthContext = createContext(null)

function toAuthState(identity) {
  return {
    user: identity.user,
    session: identity.session,
    workspaces: normalizeWorkspaces(identity.workspaces),
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [session, setSession] = useState(null)
  const [workspaces, setWorkspaces] = useState([])
  const [selectedWorkspaceId, setSelectedWorkspaceIdState] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const authMeRequest = useRef(null)
  if (!authMeRequest.current) {
    authMeRequest.current = createSingleFlightRequest(() => apiRequest('auth/me', { cache: 'no-store' }))
  }

  useEffect(() => {
    let active = true
    async function restore() {
      try {
        const identity = await authMeRequest.current()
        if (!active) return
        const authState = toAuthState(identity)
        setUser(authState.user)
        setSession(authState.session)
        setWorkspaces(authState.workspaces)
        setSelectedWorkspaceIdState(chooseWorkspaceId(authState.workspaces, readSelectedWorkspaceId()))
        setError(null)
      } catch (restoreError) {
        if (!active) return
        if (restoreError?.status === 401) {
          setUser(null)
          setSession(null)
          setWorkspaces([])
          setSelectedWorkspaceIdState(null)
          setError(null)
        } else {
          // A failed database/network check cannot prove that the cookie is invalid.
          setError(restoreError)
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    restore()
    return () => { active = false }
  }, [])

  const restoreSession = useCallback(async () => {
    try {
      const identity = await authMeRequest.current()
      const authState = toAuthState(identity)
      setUser(authState.user)
      setSession(authState.session)
      setWorkspaces(authState.workspaces)
      setSelectedWorkspaceIdState(chooseWorkspaceId(authState.workspaces, readSelectedWorkspaceId()))
      setError(null)
      return identity
    } catch (restoreError) {
      if (restoreError?.status === 401) {
        setUser(null)
        setSession(null)
        setWorkspaces([])
        setSelectedWorkspaceIdState(null)
        setError(null)
      } else {
        setError(restoreError)
      }
      throw restoreError
    }
  }, [])

  const login = useCallback(async ({ email, password }) => {
    setError(null)
    return loginAndRestoreSession(apiRequest, restoreSession, { email, password })
  }, [restoreSession])

  const signup = useCallback(async (credentials) => {
    setError(null)
    await apiRequest('auth/signup', { method: 'POST', body: credentials })
    return login(credentials)
  }, [login])

  const logout = useCallback(async () => {
    setError(null)
    await apiRequest('auth/logout', { method: 'POST' })
    setUser(null)
    setSession(null)
    setWorkspaces([])
    setSelectedWorkspaceIdState(null)
    storeSelectedWorkspaceId(null)
  }, [])

  const setSelectedWorkspaceId = useCallback((workspaceId) => {
    if (!workspaces.some(({ id }) => id === workspaceId)) return
    setSelectedWorkspaceIdState(workspaceId)
    storeSelectedWorkspaceId(workspaceId)
  }, [workspaces])

  const value = useMemo(() => ({
    user,
    session,
    workspaces,
    selectedWorkspaceId,
    setSelectedWorkspaceId,
    restoreSession,
    loading,
    error,
    login,
    signup,
    logout,
  }), [user, session, workspaces, selectedWorkspaceId, setSelectedWorkspaceId, restoreSession, loading, error, login, signup, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within an AuthProvider.')
  return context
}
