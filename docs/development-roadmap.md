# Development roadmap

This roadmap reflects the current source tree and its automated tests. A completed implementation area does not imply that every third-party integration or deployment environment has been live-tested.

## Implemented MVP

- **Product and web foundation:** public site, sign-up/sign-in, protected workspace shell, and Obsidian Ember interface. Monitors, Incidents, Analytics, AI Intelligence, and Alert Channels use the API. Overview, Team, and Settings still include illustrative or browser-local data.
- **API and workspace access:** Express REST API, Zod validation, health/readiness, Argon2 password hashing, database-backed sessions, signup-created workspace ownership, and workspace-scoped product routes.
- **Monitoring:** active-monitor schedule reconciliation through BullMQ; bounded HTTP(S) checks; safe target resolution and redirect handling; persisted check results; and retry-stable execution IDs with a database uniqueness constraint.
- **Incidents and email:** configurable failure/recovery thresholds, incident events and lifecycle actions, transactional notification outbox, email-channel API, optional Resend delivery, and bounded retries/idempotency.
- **Analytics and investigation:** workspace-scoped check history and analytics; explicit incident investigation with deterministic assessment, bounded evidence, OpenAI-compatible/Gemini providers, response/evidence validation, and persisted caching.
- **Database:** Prisma schema and three checked-in migrations. Review migration state separately for each target database before applying migrations.

Automated test suites currently contain 154 API tests, 47 frontend tests, and 83 worker tests. These tests include mocked provider/queue/database interactions and do not replace live integration verification.

## Remaining product work

- Replace illustrative Overview, Team, and Settings sections with clearly scoped product behavior, or keep them visibly marked as demos.
- Add workspace/team administration endpoints and UI if invitations, member management, or role changes are part of the intended product. Current ownership service functions are not a full team-management API.
- Add an authenticated view of notification records and delivery status if users need to see email outcomes in the dashboard.
- Decide whether webhook delivery, push updates, or other alert channels are required; they are not implemented by the current email delivery flow.
- Continue reviewing AI evidence scope, provider data handling, investigation limits, and telemetry availability as the product's data sensitivity and deployment model are defined.

## Deployment and operations work

- Provide deployment-specific infrastructure and CI workflows; the current `infra` directories are reserved and do not constitute a deployment setup.
- Use TLS for hosted Redis and database connections, managed secrets, network egress controls, least-privilege service access, and environment-specific CORS.
- Define rate limits, per-workspace quotas, monitor capacity, queue operations, logging/metrics/alerting, backups, restore drills, migration rollout, and incident response procedures.
- Decide retention and deletion behavior for users, checks, incident history, notification records, and AI analyses.
- Run staging verification against the intended PostgreSQL, Redis, Resend, and AI provider configurations. Unit tests alone do not verify these live dependencies.
- Keep architecture and roadmap documentation aligned with source changes so planning notes remain distinct from implemented behavior.
