-- Migration fragment only. Do not execute this file directly.
-- After generating the initial Prisma migration with --create-only, append these
-- statements after the CREATE TABLE statements and before applying that migration.

ALTER TABLE "users"
  ADD CONSTRAINT "users_email_lowercase_check"
  CHECK ("email" = lower("email"));

ALTER TABLE "monitors"
  ADD CONSTRAINT "monitors_check_interval_seconds_positive"
  CHECK ("check_interval_seconds" > 0),
  ADD CONSTRAINT "monitors_timeout_seconds_positive"
  CHECK ("timeout_seconds" > 0),
  ADD CONSTRAINT "monitors_failure_threshold_positive"
  CHECK ("failure_threshold" > 0),
  ADD CONSTRAINT "monitors_recovery_threshold_positive"
  CHECK ("recovery_threshold" > 0);

ALTER TABLE "monitor_checks"
  ADD CONSTRAINT "monitor_checks_latency_ms_nonnegative"
  CHECK ("latency_ms" IS NULL OR "latency_ms" >= 0),
  ADD CONSTRAINT "monitor_checks_response_status_code_http_range"
  CHECK ("response_status_code" IS NULL OR "response_status_code" BETWEEN 100 AND 599);
