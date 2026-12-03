# VEYRA worker

The worker is a separate Node.js process for recurring monitor checks and optional email delivery. It uses PostgreSQL through the API's generated Prisma client and uses Redis/BullMQ for scheduling and delivery jobs.

## Startup behavior

The worker requires `DATABASE_URL` and `REDIS_URL`. It connects to Redis and PostgreSQL, checks database connectivity, reconciles active monitor schedules, then starts monitor-check processing. Reconciliation also runs periodically. `REDIS_URL` may use a Redis TLS endpoint; use TLS when connecting to hosted Redis.

Email delivery is optional:

- When both `RESEND_API_KEY` and `EMAIL_FROM` are present, the worker constructs the Resend provider, starts notification dispatch and delivery, and uses the configured delivery concurrency.
- When either field is missing or blank, it does not construct Resend or start notification queue delivery. It logs a non-sensitive warning. Monitor scheduling and checks still run, while durable notification outbox rows remain `QUEUED`; the worker does not mark them `SENT` or `FAILED` due to missing provider configuration.

The worker does not send a test message at startup. Real delivery requires provider-accepted sender configuration and valid recipients on enabled email alert channels.

## Monitor check lifecycle

The scheduler uses active monitor IDs as stable scheduler identities and upserts each monitor's recurring BullMQ schedule. Paused or deleted monitors' schedules are removed during reconciliation. Scheduled check jobs retry with exponential backoff.

The processor acquires a Redis lock, reloads the monitor from PostgreSQL, runs the bounded HTTP(S) checker, and persists the result. URL checks reject embedded credentials and non-public resolved addresses, pin requests to a vetted destination, validate every redirect, block HTTPS downgrade redirects, enforce timeouts, and store normalized failure codes rather than raw network error messages.

The check execution ID is a SHA-256 identity derived from the monitor ID and BullMQ job ID. A required unique database constraint prevents duplicate check rows for a retried job. If a check row was persisted before a later transaction failed, retry processing reuses that check and safely replays incident/recovery and outbox handling. Separate scheduled jobs have distinct identities.

## Incident and notification delivery

Failure and recovery streaks are evaluated from persisted checks. Incident transitions, timeline events, and outbox records are written with transactional and idempotent protections. The dispatcher selects durable `QUEUED` notification rows and queues jobs using the notification ID. The delivery processor reloads the authoritative records and validates workspace, event, channel, and recipient configuration before sending.

Provider acceptance is required before a notification is marked `SENT`. Permanent failures are recorded as `FAILED` with a normalized failure code. Transient network/provider errors and concurrent idempotency conflicts retry with bounded exponential backoff. Resend receives the stable outbox idempotency key. This reduces duplicate sends after a partial failure but does not promise exactly-once delivery beyond provider guarantees and its idempotency window.

## Local development and verification

See the root README for Windows setup, environment variable names, migration instructions, and separate API/frontend/worker terminal commands. From `apps/worker`, use:

```powershell
npm ci
npm test
npm run check
npm start
```

Use `npm run dev` for watch mode. Automated worker tests use test doubles for Redis, PostgreSQL/Prisma, and email provider behavior; they do not establish live connectivity or send real email. Incident investigation is handled by the API and is not a worker job in the current implementation.
