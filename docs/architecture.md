# VEYRA architecture

VEYRA is split into a React/Vite web application, an Express API, and a BullMQ worker. PostgreSQL stores durable product state; Redis coordinates recurring monitor checks and email delivery jobs.

```mermaid
flowchart LR
  Browser[Browser] --> Web[React and Vite]
  Web -->|Authenticated REST| API[Express API]
  API --> DB[(PostgreSQL / Prisma)]
  Worker[Worker process] --> DB
  Worker --> Redis[(Redis / BullMQ)]
  Redis --> Worker
  Worker -->|HTTP or HTTPS checks| Target[Configured targets]
  Worker -->|Configured email| Resend[Resend]
  API -->|On-demand investigation| AI[OpenAI-compatible or Gemini]
```

## Web application

`apps/web` contains public, authentication, and workspace routes. The Monitors, Incidents, Analytics, AI Intelligence, and Alert Channels pages fetch authenticated workspace data from the API. Overview, Team, and Settings still use illustrative or browser-local content. The notification popover does not retrieve notification records or delivery status. The application currently uses REST requests rather than push-based socket updates.

## API

`apps/api/src/server.js` starts the Express API. The API configures Helmet, explicit CORS, bounded JSON parsing, Pino request logging, validation middleware, and JSON error handling. Prisma connects to PostgreSQL through the PostgreSQL driver adapter.

Available route groups include health/readiness, sign-up/login/logout/session restoration, monitors and check history, incidents and lifecycle actions, analytics, email alert channels, and explicit incident investigations. Authenticated product routes authorize workspace membership and scope their database operations accordingly. The health endpoint is liveness-only; readiness performs a database query.

## Monitor scheduling and check processing

The worker starts a recurring-schedule reconciler. It reads active monitors from PostgreSQL and uses BullMQ job schedulers to create or update recurring `monitor.check` jobs. It removes its own schedules for monitors that are no longer active. Scheduled jobs use retry attempts and exponential backoff.

The monitor processor validates the job and reloads the monitor from PostgreSQL. The HTTP checker accepts HTTP and HTTPS, rejects embedded URL credentials and non-public DNS results, pins the request to a vetted address, checks each redirect destination, blocks HTTPS downgrade redirects, and enforces a request deadline. It persists status, response status when available, latency, and a normalized failure code.

Each job's execution identity is derived from the monitor ID and BullMQ job ID. The database enforces uniqueness on `MonitorCheck.executionId`. A retry can reuse the persisted result and reconcile incident effects without another target request. Incident opening/recovery, timeline events, and the notification outbox are handled with transactional and idempotent protections.

## Incident notification delivery

Incident lifecycle transactions create durable queued outbox rows for enabled email channels. The worker dispatcher adds queued notifications to a dedicated BullMQ queue; the delivery consumer reloads authoritative notification, incident, and channel records before calling Resend. Delivery retries are bounded and use a stable provider idempotency key. The provider is constructed only when both Resend configuration fields are present. Without complete configuration, monitor scheduling continues, the delivery consumer is not started, and queued notifications remain queued.

The UI does not currently fetch outbox records or show delivery status. The implemented channel and delivery path is email; the schema enum's `WEBHOOK` option does not mean webhook delivery is implemented.

## Incident investigation

Investigation is requested through the API for a specific incident; it is not a BullMQ worker task. The API loads bounded workspace-scoped persisted evidence, builds a deterministic assessment, calls the configured OpenAI-compatible or Gemini provider, validates structured output and evidence references, and persists/caches the result. When monitoring-path evidence does not locate the source, the deterministic assessment and provider instructions preserve uncertainty across the target, DNS, network path, worker, and other dependencies. Worker-health and queue-delay telemetry is not currently collected for the investigation.

AI results are advisory. They do not resolve incidents or perform remediation.

## Data and security boundaries

- PostgreSQL is the source of record for users, workspaces, memberships, monitors, checks, incidents, events, outbox records, and investigation results.
- Redis/BullMQ coordinates jobs and locks; it is not the durable history store.
- API and worker configuration is loaded server-side. Do not place API, database, Redis, or provider credentials in browser variables or source control.
- Application-level workspace checks are required in addition to workspace-aware foreign keys. The schema does not configure PostgreSQL row-level security.
- The code contains application-level SSRF defenses. Deployments should still apply network egress controls and operational safeguards suitable for their environment.

See [database-design.md](database-design.md), [ai-investigation-provider.md](ai-investigation-provider.md), and the root [README](../README.md) for the current schema, provider settings, and local setup.
