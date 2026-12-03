const LIVE_DATA_PATHS = new Set([
  '/app/monitors',
  '/app/incidents',
  '/app/ai-intelligence',
  '/app/analytics',
  '/app/alert-channels',
])

export function getPageDataSource(pathname) {
  return LIVE_DATA_PATHS.has(pathname) ? 'live' : 'demo'
}

export function isDemoDataPage(pathname) {
  return getPageDataSource(pathname) === 'demo'
}
