export const monitors = [
  { id: 'mon-01', name: 'Public API', host: 'api.northstar-demo.invalid', path: '/v1/health', status: 'operational', latency: 142, checked: 'Just now', method: 'GET' },
  { id: 'mon-02', name: 'Customer Portal', host: 'portal.northstar-demo.invalid', path: '/', status: 'degraded', latency: 812, checked: '34 sec ago', method: 'GET' },
  { id: 'mon-03', name: 'Events Gateway', host: 'events.northstar-demo.invalid', path: '/ready', status: 'critical', latency: null, checked: '1 min ago', method: 'GET' },
  { id: 'mon-04', name: 'Documentation', host: 'docs.northstar-demo.invalid', path: '/status', status: 'operational', latency: 206, checked: 'Just now', method: 'GET' },
  { id: 'mon-05', name: 'Billing Service', host: 'billing.northstar-demo.invalid', path: '/healthz', status: 'operational', latency: 188, checked: 'Just now', method: 'GET' },
]

export const incidents = [
  { id: 'INC-2048', title: 'Elevated response time', monitor: 'Customer Portal', severity: 'major', state: 'Investigating', started: 'Today, 09:42', duration: '18 min' },
  { id: 'INC-2047', title: 'Health check timed out', monitor: 'Events Gateway', severity: 'critical', state: 'Investigating', started: 'Today, 09:31', duration: '29 min' },
  { id: 'INC-2042', title: 'Intermittent 502 responses', monitor: 'Public API', severity: 'minor', state: 'Resolved', started: 'Yesterday, 16:18', duration: '7 min' },
]

export const latency24h = [
  { time: '00:00', api: 142, portal: 228, gateway: 183 },
  { time: '02:00', api: 138, portal: 236, gateway: 179 },
  { time: '04:00', api: 146, portal: 219, gateway: 191 },
  { time: '06:00', api: 151, portal: 251, gateway: 185 },
  { time: '08:00', api: 148, portal: 286, gateway: 201 },
  { time: '10:00', api: 157, portal: 812, gateway: 420 },
  { time: '12:00', api: 143, portal: 514, gateway: 390 },
  { time: '14:00', api: 139, portal: 327, gateway: 205 },
  { time: '16:00', api: 145, portal: 248, gateway: 187 },
  { time: '18:00', api: 142, portal: 232, gateway: 182 },
  { time: '20:00', api: 149, portal: 241, gateway: 179 },
  { time: '22:00', api: 144, portal: 228, gateway: 185 },
]

export const activity = [
  { time: '09:42:18', title: 'Incident opened', detail: 'Customer Portal · Elevated response time', kind: 'critical' },
  { time: '09:41:52', title: 'Latency threshold exceeded', detail: 'Customer Portal · 812 ms response', kind: 'degraded' },
  { time: '09:31:04', title: 'Health check timed out', detail: 'Events Gateway · 10 s timeout', kind: 'critical' },
  { time: '09:30:57', title: 'Monitor check completed', detail: 'Public API · 200 OK · 142 ms', kind: 'operational' },
]

export const navItems = [
  { label: 'Overview', path: '/app', icon: 'PanelsTopLeft' },
  { label: 'Monitors', path: '/app/monitors', icon: 'Radio' },
  { label: 'Incidents', path: '/app/incidents', icon: 'ShieldAlert' },
  { label: 'AI Intelligence', path: '/app/ai-intelligence', icon: 'Sparkles' },
  { label: 'Analytics', path: '/app/analytics', icon: 'ChartNoAxesCombined' },
  { label: 'Alert Channels', path: '/app/alert-channels', icon: 'BellRing' },
]

export const workspaceItems = [
  { label: 'Northstar Demo', monogram: 'ND' },
  { label: 'Platform Sandbox', monogram: 'PS' },
]
