-- CreateEnum
CREATE TYPE "AnalyticsDomain" AS ENUM (
  'COMMERCIAL',
  'CRM',
  'FINANCE',
  'ACCOUNTING',
  'INVENTORY',
  'PURCHASING',
  'PRODUCTION',
  'LOGISTICS',
  'PROJECTS',
  'CONTRACTS',
  'HR',
  'FISCAL'
);

-- CreateEnum
CREATE TYPE "AnalyticsValueType" AS ENUM ('REALIZED', 'FORECAST', 'ESTIMATED');

-- CreateEnum
CREATE TYPE "AnalyticsSyncStatus" AS ENUM ('HEALTHY', 'SYNCING', 'DEGRADED', 'REPROCESSING');

-- CreateEnum
CREATE TYPE "AnalyticsJobType" AS ENUM ('INCREMENTAL_EVENT', 'SCHEDULED_SYNC', 'FULL_REBUILD', 'RECONCILIATION');

-- CreateEnum
CREATE TYPE "AnalyticsJobStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "AnalyticsReconciliationStatus" AS ENUM ('MATCHED', 'VARIANCE_DETECTED', 'AUTO_FIXED');

-- CreateTable
CREATE TABLE "analytics_model_versions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "domain" "AnalyticsDomain" NOT NULL,
  "model_name" VARCHAR(80) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "schema_digest" VARCHAR(64) NOT NULL,
  "description" VARCHAR(300) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "analytics_model_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_sync_states" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "domain" "AnalyticsDomain" NOT NULL,
  "model_version" INTEGER NOT NULL DEFAULT 1,
  "status" "AnalyticsSyncStatus" NOT NULL DEFAULT 'HEALTHY',
  "last_synced_at" TIMESTAMPTZ(3),
  "last_event_at" TIMESTAMPTZ(3),
  "last_job_duration_ms" INTEGER NOT NULL DEFAULT 0,
  "events_processed_total" INTEGER NOT NULL DEFAULT 0,
  "events_deduplicated_total" INTEGER NOT NULL DEFAULT 0,
  "late_events_total" INTEGER NOT NULL DEFAULT 0,
  "failed_events_total" INTEGER NOT NULL DEFAULT 0,
  "pending_events_estimate" INTEGER NOT NULL DEFAULT 0,
  "data_lag_seconds" INTEGER NOT NULL DEFAULT 0,
  "last_reconciled_at" TIMESTAMPTZ(3),
  "reconciliation_status" VARCHAR(40),
  "last_error" TEXT,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "analytics_sync_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_processed_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "domain" "AnalyticsDomain" NOT NULL,
  "projection_key" VARCHAR(120) NOT NULL,
  "source_event_key" VARCHAR(180) NOT NULL,
  "outbox_event_id" UUID,
  "event_type" VARCHAR(120) NOT NULL,
  "occurred_at" TIMESTAMPTZ(3) NOT NULL,
  "is_late_event" BOOLEAN NOT NULL DEFAULT false,
  "payload_hash" VARCHAR(64),
  "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "analytics_processed_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_job_runs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "job_type" "AnalyticsJobType" NOT NULL,
  "domain" "AnalyticsDomain",
  "status" "AnalyticsJobStatus" NOT NULL DEFAULT 'RUNNING',
  "records_read" INTEGER NOT NULL DEFAULT 0,
  "records_written" INTEGER NOT NULL DEFAULT 0,
  "events_deduplicated" INTEGER NOT NULL DEFAULT 0,
  "late_events_handled" INTEGER NOT NULL DEFAULT 0,
  "duration_ms" INTEGER NOT NULL DEFAULT 0,
  "correlation_id" VARCHAR(120),
  "triggered_by_id" UUID,
  "error_message" TEXT,
  "metadata_json" JSONB NOT NULL DEFAULT '{}',
  "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMPTZ(3),

  CONSTRAINT "analytics_job_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_reconciliation_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "domain" "AnalyticsDomain" NOT NULL,
  "period_key" VARCHAR(32) NOT NULL,
  "metric_key" VARCHAR(80) NOT NULL,
  "transactional_value" DECIMAL(18,4) NOT NULL,
  "analytical_value" DECIMAL(18,4) NOT NULL,
  "delta_value" DECIMAL(18,4) NOT NULL,
  "status" "AnalyticsReconciliationStatus" NOT NULL,
  "details_json" JSONB NOT NULL DEFAULT '{}',
  "checked_by_id" UUID,
  "checked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "analytics_reconciliation_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_daily_metrics" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "company_id" UUID,
  "branch_id" UUID,
  "scope_key" VARCHAR(120) NOT NULL,
  "domain" "AnalyticsDomain" NOT NULL,
  "metric_key" VARCHAR(80) NOT NULL,
  "bucket_date" DATE NOT NULL,
  "period_month" VARCHAR(7) NOT NULL,
  "value_type" "AnalyticsValueType" NOT NULL DEFAULT 'REALIZED',
  "numeric_value" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "record_count" INTEGER NOT NULL DEFAULT 0,
  "model_version" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "analytics_daily_metrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_domain_facts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "fact_key" VARCHAR(180) NOT NULL,
  "domain" "AnalyticsDomain" NOT NULL,
  "fact_type" VARCHAR(48) NOT NULL,
  "source_entity_type" VARCHAR(64) NOT NULL,
  "source_entity_id" UUID NOT NULL,
  "source_number" VARCHAR(80),
  "company_id" UUID,
  "branch_id" UUID,
  "partner_id" UUID,
  "partner_label" VARCHAR(180),
  "catalog_item_id" UUID,
  "item_label" VARCHAR(180),
  "category_id" UUID,
  "category_label" VARCHAR(140),
  "cost_center_id" UUID,
  "cost_center_label" VARCHAR(140),
  "department_label" VARCHAR(140),
  "status" VARCHAR(48) NOT NULL,
  "value_type" "AnalyticsValueType" NOT NULL DEFAULT 'REALIZED',
  "bucket_date" DATE NOT NULL,
  "period_month" VARCHAR(7) NOT NULL,
  "amount_primary" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "amount_secondary" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "quantity_primary" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "quantity_secondary" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "attributes_json" JSONB NOT NULL DEFAULT '{}',
  "model_version" INTEGER NOT NULL DEFAULT 1,
  "source_updated_at" TIMESTAMPTZ(3),
  "projected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "analytics_domain_facts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "analytics_model_versions_domain_model_name_version_key" ON "analytics_model_versions"("domain", "model_name", "version");

-- CreateIndex
CREATE UNIQUE INDEX "analytics_sync_states_organization_id_domain_key" ON "analytics_sync_states"("organization_id", "domain");

-- CreateIndex
CREATE INDEX "analytics_sync_states_organization_id_status_idx" ON "analytics_sync_states"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "analytics_processed_events_organization_id_projection_key_so_key" ON "analytics_processed_events"("organization_id", "projection_key", "source_event_key");

-- CreateIndex
CREATE INDEX "analytics_processed_events_organization_id_domain_processed__idx" ON "analytics_processed_events"("organization_id", "domain", "processed_at");

-- CreateIndex
CREATE INDEX "analytics_job_runs_organization_id_started_at_idx" ON "analytics_job_runs"("organization_id", "started_at");

-- CreateIndex
CREATE INDEX "analytics_job_runs_organization_id_job_type_status_idx" ON "analytics_job_runs"("organization_id", "job_type", "status");

-- CreateIndex
CREATE INDEX "analytics_reconciliation_logs_organization_id_domain_checked_idx" ON "analytics_reconciliation_logs"("organization_id", "domain", "checked_at");

-- CreateIndex
CREATE UNIQUE INDEX "analytics_daily_metrics_organization_id_scope_key_domain_met_key" ON "analytics_daily_metrics"("organization_id", "scope_key", "domain", "metric_key", "bucket_date", "value_type");

-- CreateIndex
CREATE INDEX "analytics_daily_metrics_organization_id_domain_bucket_date_idx" ON "analytics_daily_metrics"("organization_id", "domain", "bucket_date");

-- CreateIndex
CREATE INDEX "analytics_daily_metrics_organization_id_period_month_domain_idx" ON "analytics_daily_metrics"("organization_id", "period_month", "domain");

-- CreateIndex
CREATE INDEX "analytics_daily_metrics_organization_id_company_id_branch_id_idx" ON "analytics_daily_metrics"("organization_id", "company_id", "branch_id", "bucket_date");

-- CreateIndex
CREATE UNIQUE INDEX "analytics_domain_facts_organization_id_fact_key_key" ON "analytics_domain_facts"("organization_id", "fact_key");

-- CreateIndex
CREATE INDEX "analytics_domain_facts_organization_id_domain_fact_type_buck_idx" ON "analytics_domain_facts"("organization_id", "domain", "fact_type", "bucket_date");

-- CreateIndex
CREATE INDEX "analytics_domain_facts_organization_id_company_id_branch_id__idx" ON "analytics_domain_facts"("organization_id", "company_id", "branch_id", "domain");

-- CreateIndex
CREATE INDEX "analytics_domain_facts_organization_id_period_month_domain_idx" ON "analytics_domain_facts"("organization_id", "period_month", "domain");

-- CreateIndex
CREATE INDEX "analytics_domain_facts_source_entity_type_source_entity_id_idx" ON "analytics_domain_facts"("source_entity_type", "source_entity_id");

-- AddForeignKey
ALTER TABLE "analytics_sync_states" ADD CONSTRAINT "analytics_sync_states_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_processed_events" ADD CONSTRAINT "analytics_processed_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_job_runs" ADD CONSTRAINT "analytics_job_runs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_reconciliation_logs" ADD CONSTRAINT "analytics_reconciliation_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_daily_metrics" ADD CONSTRAINT "analytics_daily_metrics_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_domain_facts" ADD CONSTRAINT "analytics_domain_facts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
