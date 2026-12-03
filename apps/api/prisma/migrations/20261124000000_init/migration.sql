-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "WorkspaceRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "MonitorStatus" AS ENUM ('ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "CheckStatus" AS ENUM ('SUCCEEDED', 'FAILED', 'TIMED_OUT');

-- CreateEnum
CREATE TYPE "IncidentSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "IncidentEventType" AS ENUM ('OPENED', 'CHECK_FAILED', 'ACKNOWLEDGED', 'RESOLVED', 'COMMENT', 'NOTIFICATION_QUEUED');

-- CreateEnum
CREATE TYPE "NotificationEventType" AS ENUM ('INCIDENT_OPENED', 'INCIDENT_ACKNOWLEDGED', 'INCIDENT_RESOLVED');

-- CreateEnum
CREATE TYPE "AlertChannelType" AS ENUM ('EMAIL', 'WEBHOOK');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "AIAnalysisStatus" AS ENUM ('QUEUED', 'PROCESSING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "name" VARCHAR(160),
    "password_hash" VARCHAR(255),
    "email_verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspaces" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_members" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "WorkspaceRole" NOT NULL DEFAULT 'MEMBER',
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workspace_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monitors" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "target_url" VARCHAR(2048) NOT NULL,
    "status" "MonitorStatus" NOT NULL DEFAULT 'ACTIVE',
    "check_interval_seconds" INTEGER NOT NULL DEFAULT 60,
    "timeout_seconds" INTEGER NOT NULL DEFAULT 10,
    "failure_threshold" INTEGER NOT NULL DEFAULT 3,
    "recovery_threshold" INTEGER NOT NULL DEFAULT 2,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "monitors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monitor_checks" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "monitor_id" UUID NOT NULL,
    "status" "CheckStatus" NOT NULL,
    "checked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "latency_ms" INTEGER,
    "response_status_code" INTEGER,
    "failure_code" VARCHAR(80),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "monitor_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidents" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "monitor_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "severity" "IncidentSeverity" NOT NULL,
    "status" "IncidentStatus" NOT NULL DEFAULT 'OPEN',
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_at" TIMESTAMPTZ(3),
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident_events" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "type" "IncidentEventType" NOT NULL,
    "message" VARCHAR(1000),
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_channels" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "AlertChannelType" NOT NULL,
    "configuration" JSONB NOT NULL,
    "secret_ref" VARCHAR(512),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "alert_channels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "alert_channel_id" UUID NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'QUEUED',
    "event_type" "NotificationEventType" NOT NULL,
    "idempotency_key" VARCHAR(160),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMPTZ(3),
    "failure_code" VARCHAR(80),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_incident_analyses" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "status" "AIAnalysisStatus" NOT NULL DEFAULT 'QUEUED',
    "provider" VARCHAR(80),
    "model" VARCHAR(120),
    "summary" TEXT,
    "evidence" JSONB,
    "hypotheses" JSONB,
    "recommendations" JSONB,
    "failure_code" VARCHAR(80),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_incident_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "workspaces_slug_key" ON "workspaces"("slug");

-- CreateIndex
CREATE INDEX "workspace_members_user_id_role_idx" ON "workspace_members"("user_id", "role");

-- CreateIndex
CREATE INDEX "workspace_members_workspace_id_role_idx" ON "workspace_members"("workspace_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_members_workspace_id_user_id_key" ON "workspace_members"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "monitors_workspace_id_status_idx" ON "monitors"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "monitors_workspace_id_created_at_idx" ON "monitors"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "monitors_id_workspace_id_key" ON "monitors"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "monitors_workspace_id_name_key" ON "monitors"("workspace_id", "name");

-- CreateIndex
CREATE INDEX "monitor_checks_workspace_id_checked_at_idx" ON "monitor_checks"("workspace_id", "checked_at");

-- CreateIndex
CREATE INDEX "monitor_checks_monitor_id_checked_at_idx" ON "monitor_checks"("monitor_id", "checked_at");

-- CreateIndex
CREATE INDEX "monitor_checks_workspace_id_status_checked_at_idx" ON "monitor_checks"("workspace_id", "status", "checked_at");

-- CreateIndex
CREATE INDEX "incidents_workspace_id_status_opened_at_idx" ON "incidents"("workspace_id", "status", "opened_at");

-- CreateIndex
CREATE INDEX "incidents_workspace_id_severity_opened_at_idx" ON "incidents"("workspace_id", "severity", "opened_at");

-- CreateIndex
CREATE INDEX "incidents_monitor_id_opened_at_idx" ON "incidents"("monitor_id", "opened_at");

-- CreateIndex
CREATE UNIQUE INDEX "incidents_id_workspace_id_key" ON "incidents"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "incidents_one_active_per_monitor_workspace" ON "incidents"("workspace_id", "monitor_id") WHERE ("monitor_id" IS NOT NULL AND "status" IN ('OPEN', 'ACKNOWLEDGED'));

-- CreateIndex
CREATE INDEX "incident_events_workspace_id_incident_id_created_at_idx" ON "incident_events"("workspace_id", "incident_id", "created_at");

-- CreateIndex
CREATE INDEX "alert_channels_workspace_id_enabled_type_idx" ON "alert_channels"("workspace_id", "enabled", "type");

-- CreateIndex
CREATE UNIQUE INDEX "alert_channels_id_workspace_id_key" ON "alert_channels"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "alert_channels_workspace_id_name_key" ON "alert_channels"("workspace_id", "name");

-- CreateIndex
CREATE INDEX "notifications_workspace_id_status_created_at_idx" ON "notifications"("workspace_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "notifications_incident_id_created_at_idx" ON "notifications"("incident_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_alert_channel_id_status_idx" ON "notifications"("alert_channel_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_workspace_id_idempotency_key_key" ON "notifications"("workspace_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "ai_incident_analyses_workspace_id_status_created_at_idx" ON "ai_incident_analyses"("workspace_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "ai_incident_analyses_incident_id_created_at_idx" ON "ai_incident_analyses"("incident_id", "created_at");

-- AddForeignKey
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitors" ADD CONSTRAINT "monitors_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitor_checks" ADD CONSTRAINT "monitor_checks_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitor_checks" ADD CONSTRAINT "monitor_checks_monitor_id_workspace_id_fkey" FOREIGN KEY ("monitor_id", "workspace_id") REFERENCES "monitors"("id", "workspace_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_monitor_id_workspace_id_fkey" FOREIGN KEY ("monitor_id", "workspace_id") REFERENCES "monitors"("id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_incident_id_workspace_id_fkey" FOREIGN KEY ("incident_id", "workspace_id") REFERENCES "incidents"("id", "workspace_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_channels" ADD CONSTRAINT "alert_channels_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_incident_id_workspace_id_fkey" FOREIGN KEY ("incident_id", "workspace_id") REFERENCES "incidents"("id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_alert_channel_id_workspace_id_fkey" FOREIGN KEY ("alert_channel_id", "workspace_id") REFERENCES "alert_channels"("id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_incident_analyses" ADD CONSTRAINT "ai_incident_analyses_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_incident_analyses" ADD CONSTRAINT "ai_incident_analyses_incident_id_workspace_id_fkey" FOREIGN KEY ("incident_id", "workspace_id") REFERENCES "incidents"("id", "workspace_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CHECK constraints from initial-integrity-constraints.sql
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
