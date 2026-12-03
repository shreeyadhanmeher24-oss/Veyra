export function getProtectedRouteState({ loading, user, error }) {
  if (loading) return 'restoring'
  if (user) return 'authenticated'
  if (error) return 'unavailable'
  return 'unauthenticated'
}
