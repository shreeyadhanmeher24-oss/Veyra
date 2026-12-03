ALTER TABLE "monitor_checks" ADD COLUMN "execution_id" VARCHAR(64);

UPDATE "monitor_checks"
SET "execution_id" = "id"::text;

ALTER TABLE "monitor_checks" ALTER COLUMN "execution_id" SET NOT NULL;

CREATE UNIQUE INDEX "monitor_checks_execution_id_key" ON "monitor_checks"("execution_id");
