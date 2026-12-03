# VEYRA

> **Visibility into every system.**

VEYRA is an AI-powered monitoring and incident management platform for websites and HTTP APIs. It runs scheduled checks, records the results, opens and resolves incidents from configurable thresholds, and gives teams a workspace to review history, analytics, and evidence-backed AI investigations.

Monitoring failures can be difficult to localize: an unsuccessful request does not by itself prove that the target is down. VEYRA keeps check evidence and deterministic assessments visible alongside optional AI analysis, so investigation starts from recorded facts rather than an assumed root cause.

This repository contains an MVP with separate frontend, API, and worker applications. It is not a full observability suite and does not provide distributed tracing, infrastructure metrics, or automatic remediation.

## Implemented features

- Account sign-up and sign-in with Argon2 password hashing, database-backed sessions, and workspace membership.
- Workspace-scoped monitor creation and listing, with configurable HTTP check interval, timeout, failure threshold, and recovery threshold.
- Scheduled HTTP and HTTPS checks through a BullMQ worker, with bounded request timeouts, redirect validation, public-address checks, and persisted response status, latency, and failure codes.
- Incident opening and recovery from consecutive check outcomes, with persisted incident events and transactional notification outbox records.
- Email alert channel management and Resend delivery with retry handling and provider idempotency. Email delivery can be disabled while monitoring continues; queued outbox rows remain durable.
- Workspace-scoped monitor history and analytics based on persisted checks and incidents.
- On-demand incident investigation with deterministic assessment, selected persisted evidence, evidence-reference validation, cached results, and OpenAI-compatible or Gemini provider support.
- A React dashboard with live API-backed Monitors, Incidents, Analytics, AI Intelligence, and Alert Channels pages. Overview, Team, and Settings still contain illustrative or local-only content.

## Architecture

```mermaid
flowchart LR
  Browser[Browser]
  Web[React and Vite frontend]
  API[Express REST API]
  DB[(PostgreSQL via Prisma)]
  Redis[(Redis and BullMQ)]
  Worker[Monitoring and notification worker]
  Target[HTTP or HTTPS targets]
  Resend[Resend email API]
  AI[OpenAI-compatible or Gemini API]

  Browser --> Web
  Web -->|Authenticated REST requests| API
  API --> DB
  API -->|Creates and reads evidence| DB
  Worker -->|Reconciles active monitor schedules| DB
  Worker --> Redis
  Redis -->|Scheduled monitor jobs| Worker
  Worker -->|Bounded health check| Target
  Worker -->|Persist check, incident, event, outbox| DB
  Worker -->|Dispatch durable queued email| Redis
  Worker -->|Configured email delivery| Resend
  API -->|Explicit investigation request| DB
  API -->|Evidence-bounded provider request| AI
  API -->|Validated and cached investigation| DB
```

PostgreSQL is the durable source for workspace, monitor, check, incident, notification, and investigation records. Redis/BullMQ coordinates recurring monitor jobs and email delivery. The API and worker are separate processes and use the same database schema.

## Technology stack

- **Runtime:** Node.js 24.20 or newer; npm with a lockfile in each application workspace.
- **Frontend:** React 19, React Router, Vite, Tailwind CSS, and Recharts.
- **API:** Express 5, Zod validation, Helmet, explicit CORS, Pino logging, Argon2, Prisma 7, and PostgreSQL.
- **Worker:** BullMQ, ioredis, Prisma PostgreSQL adapter, and bounded Node.js HTTP/HTTPS checks.
- **Integrations:** Resend for email; OpenAI Responses-compatible and Gemini APIs for incident investigation.

## Repository layout

```text
apps/
  api/       Express API, Prisma schema and migrations, API tests
  web/       React/Vite application, styles, and frontend tests
  worker/    BullMQ monitor and notification workers, worker tests
docs/        Architecture, data model, provider, and roadmap notes
infra/       Reserved infrastructure directories
packages/
  shared/    Reserved; no shared package is currently implemented
```

The Prisma client under `apps/api/src/generated/prisma` is generated locally and ignored by Git. Generate it before starting the API or worker.

## Windows setup

### Prerequisites

- Windows PowerShell.
- Node.js 24.20 or newer and npm.
- PostgreSQL and Redis reachable from the machine running VEYRA.
- A Resend account and configured sender only if you want email delivery. The worker can run monitor scheduling without Resend.
- An AI provider credential only if you want to run incident investigations.

Each application is an independent npm workspace with its own `package-lock.json`; install dependencies from that application's directory.

### Configure local environments

Copy the example files, then fill in the local configuration in each `.env` file. Never commit those local files or place secrets in frontend variables.

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env
Copy-Item apps/worker/.env.example apps/worker/.env
```

The current API `.env.example` contains AI settings but omits its required database settings. Add the API database names listed below to `apps/api/.env` before running Prisma commands. `DIRECT_URL` is used by Prisma migrations; the API runtime uses `DATABASE_URL`. The worker independently requires its own `DATABASE_URL` and `REDIS_URL` settings. For hosted Redis, use a TLS-enabled endpoint.

**API variable names:** `DATABASE_URL`, `DIRECT_URL`, `PORT`, `NODE_ENV`, `FRONTEND_URL`, `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`.

**Frontend variable names:** `VITE_API_BASE_URL`.

**Worker variable names:** `DATABASE_URL`, `REDIS_URL`, `NODE_ENV`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_BASE_URL`, `WORKER_RECONCILE_INTERVAL_MS`, `NOTIFICATION_DISPATCH_INTERVAL_MS`, `WORKER_CONCURRENCY`, `NOTIFICATION_DELIVERY_CONCURRENCY`, `WORKER_SHUTDOWN_TIMEOUT_MS`.

AI provider credentials are server-side API settings. Do not put them in `VITE_*` variables or browser code. Resend settings are optional; without complete Resend configuration, email delivery is disabled and queued notification records are left queued.

### Install, generate Prisma, and apply migrations

From the repository root, prepare the API and generated Prisma client first. The worker imports that generated client.

```powershell
Set-Location apps/api
npm ci
npm run prisma:generate
npx prisma migrate deploy
```

`prisma migrate deploy` applies committed migrations that are pending on the configured database. Review the target database and pending migration list before running it in any shared or production environment. Do not use `prisma migrate dev` against production databases.

### Run the services

Start each service in its own PowerShell window after PostgreSQL, Redis, local environments, and Prisma generation are ready.

**API:**

```powershell
Set-Location C:\path\to\Veyra\apps\api
npm run dev
```

**Frontend:**

```powershell
Set-Location C:\path\to\Veyra\apps\web
npm ci
npm run dev
```

**Worker:**

```powershell
Set-Location C:\path\to\Veyra\apps\worker
npm ci
npm start
```

The API defaults to port `4000`, and Vite defaults to port `5173`. The API exposes liveness at `/api/v1/health` and PostgreSQL readiness at `/api/v1/health/ready`. The frontend's default API base points to the local API. Configure the API's allowed frontend origin to match the browser origin.

To run the worker in watch mode during development, use `npm run dev` from `apps/worker`.

## Automated tests

Verified during this release-preparation pass:

| Workspace | Command | Result |
|---|---|---:|
| API | `npm test` in `apps/api` | 154 passed, 0 failed |
| Frontend | `npm test` in `apps/web` | 47 passed, 0 failed |
| Worker | `npm test` in `apps/worker` | 83 passed, 0 failed |

The tests cover application logic and use test doubles for external services where appropriate. Passing automated tests do not establish connectivity to a user's PostgreSQL, Redis, Resend, or AI provider accounts.

## Security and reliability decisions

- API inputs and runtime configuration are validated with Zod. Database-backed API operations are authenticated and workspace-scoped.
- Sessions are stored in PostgreSQL and use HTTP-only, same-site cookies; production cookies use the secure flag. Passwords are hashed with Argon2.
- Monitor checks accept HTTP/HTTPS targets only, reject embedded URL credentials and non-public resolved addresses, pin requests to a vetted address, revalidate redirects, and enforce timeouts.
- BullMQ retries use a stable monitor/job execution identity. `MonitorCheck.executionId` is required and unique in PostgreSQL, so retrying a persisted check reuses its result and can replay incident/outbox reconciliation without issuing another request.
- Incident state changes, timeline events, and notification outbox writes use database transactions and idempotency constraints. Email retries use a stable provider idempotency key; delivery is not claimed to be exactly-once beyond provider guarantees.
- AI investigations use bounded workspace-scoped evidence, a deterministic assessment, evidence-reference validation, output validation, and persisted caching. AI advice does not automatically resolve an incident or run remediation.
- Logs and error responses are designed to avoid exposing credentials and provider payloads. Local `.env` files, generated output, build output, dependencies, and logs are excluded by ignore rules.

## Known limitations and future improvements

- Overview, Team, and Settings pages still use illustrative or local-only data. The notification popover does not retrieve notification records or show delivery status.
- The available alert channel flow is email-based; webhook delivery is not implemented. Email requires valid Resend configuration, a provider-accepted sender, and enabled recipients.
- AI investigations require a configured supported provider. Worker health, queue-delay, and execution-log telemetry is not currently included as collected investigation evidence.
- The dashboard does not provide push-based real-time updates, and the worker does not expose an operational metrics dashboard.
- Rate limiting, workspace quotas, deployment-specific network egress controls, retention/deletion workflows, and production backup/recovery procedures need deployment-level planning.
- The architecture, database, provider, and roadmap documents and the worker README are maintained as implementation notes; check them against source when behavior changes.
- No `LICENSE` file is present. Choose and add a license before presenting this repository as open source; a public GitHub repository alone does not grant reuse rights.

## Project status

VEYRA has an automated-test-covered MVP across API, frontend, and worker. Automated tests are not a substitute for validating deployment configuration, TLS, access controls, provider terms, backups, and recovery procedures in the intended hosting environment.
