# Database schema and migrations

The current Prisma schema is `apps/api/prisma/schema.prisma`; PostgreSQL is the database provider. This document describes the checked-in schema and migration SQL. It does not assert the migration state of any particular database.

## Models

| Model | Purpose |
| --- | --- |
| `User` | Account identity, normalized email, optional Argon2 password hash, and account timestamps. An email-verification timestamp exists in the schema; a verification workflow is not implemented. |
| `Workspace` | Tenant boundary and display identity. |
| `WorkspaceMember` | User membership and `OWNER`, `ADMIN`, or `MEMBER` role. |
| `Session` | Hashed session token, expiry, last-seen time, and revocation state. |
| `Monitor` | Workspace-owned HTTP(S) target and check interval, timeout, failure threshold, and recovery threshold. |
| `MonitorCheck` | Persisted check status, scheduled execution identity, timestamps, latency, optional HTTP status, and normalized failure code. |
| `Incident` | Workspace-owned lifecycle state and optional affected monitor. |
| `IncidentEvent` | Incident timeline events and structured metadata. |
| `AlertChannel` | Workspace notification channel and non-secret configuration. The implemented API supports email channels. |
| `Notification` | Durable email outbox/delivery state, attempt count, failure code, and idempotency key. |
| `AIIncidentAnalysis` | Persisted investigation status, provider/model metadata, evidence, hypotheses, recommendations, and failure code. |

## Tenant integrity

Tenant-owned records carry a `workspaceId`. Composite foreign keys require monitor checks, incident events, notifications, and analyses to reference their parent records in the same workspace. User-facing API operations must still authenticate the user, verify workspace membership, and scope reads and writes; foreign keys do not provide authorization or read isolation. PostgreSQL row-level security is not configured.

Workspace creation and ownership changes are supported by transaction-backed service functions that preserve an owner for each workspace. These service functions do not amount to a complete workspace/team administration API or UI.

The schema includes a partial unique index allowing at most one `OPEN` or `ACKNOWLEDGED` incident for a non-null monitor within a workspace. A resolved incident does not block a later incident for that monitor. Notification idempotency keys are unique per workspace when present.

## Monitor execution identity

`MonitorCheck.executionId` is a required, unique `VARCHAR(64)`. The worker derives it from the monitor ID and BullMQ job ID, so retries of the same scheduled job use the same identity while later ticks use a different job ID. The processor reuses an existing check and can replay incident/outbox reconciliation after partial failure.

Migration `20261203000000_add_monitor_check_execution_id` adds the column, backfills existing rows from their check IDs, makes it non-null, and creates the unique index. This is additive to the existing table and preserves one identity per pre-migration row.

## Migration history

The repository contains these migrations, in order:

1. `20261124000000_init` — initial tables, indexes, relations, and integrity constraints.
2. `20261128000000_add_sessions` — persistent authentication sessions.
3. `20261203000000_add_monitor_check_execution_id` — monitor-check retry identity.

The API's Prisma configuration uses `DIRECT_URL` for migration operations; the API runtime connects through `DATABASE_URL`. Apply checked-in migrations with `npx prisma migrate deploy` from `apps/api` after reviewing the intended database. See the root README for setup. Do not run development migrations against a production database.

## Operational notes

- Checks store outcome metadata, not target response bodies or request headers.
- `AlertChannel.configuration` is application data, not a credential store. Provider credentials belong in server-side secret configuration; never include them in channel JSON or logs.
- Incident events do not have a dedicated actor column. The current schema cannot distinguish a user-authored event from a system-authored event by an actor relation.
- Retention, deletion, backup, and recovery policies remain deployment/product work. Database constraints do not define those policies.
- Migration files are committed SQL. A successful automated test or schema validation is not proof that a particular PostgreSQL database has applied them.
