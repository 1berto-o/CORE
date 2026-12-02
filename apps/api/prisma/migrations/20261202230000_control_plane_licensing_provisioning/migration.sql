-- CreateEnum
CREATE TYPE "PlatformModuleCategory" AS ENUM ('CORE', 'COMMERCIAL', 'OPERATIONS', 'FINANCE_ACCOUNTING', 'PEOPLE', 'GOVERNANCE', 'INTEGRATION_BI');

-- CreateEnum
CREATE TYPE "PlatformModuleStatus" AS ENUM ('ACTIVE', 'DEPRECATED', 'DISABLED');

-- CreateEnum
CREATE TYPE "PlatformPlanStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('DRAFT', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DeploymentMode" AS ENUM ('SAAS', 'ENTERPRISE_DEDICATED');

-- CreateEnum
CREATE TYPE "InstallationStatus" AS ENUM ('PENDING', 'VALIDATING', 'CONFIGURING', 'PROVISIONED', 'DEGRADED', 'SUSPENDED', 'DECOMMISSIONED');

-- CreateEnum
CREATE TYPE "InstallationHealthStatus" AS ENUM ('HEALTHY', 'DEGRADED', 'OFFLINE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "LicenseTokenStatus" AS ENUM ('ACTIVE', 'GRACE_PERIOD', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "LicenseValidationOutcome" AS ENUM ('VALID', 'GRACE_PERIOD', 'EXPIRED', 'REVOKED', 'TAMPERED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "is_platform_admin" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "platform_modules" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "category" "PlatformModuleCategory" NOT NULL,
    "status" "PlatformModuleStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_core" BOOLEAN NOT NULL DEFAULT false,
    "min_core_version" VARCHAR(32) NOT NULL DEFAULT '1.0.0',
    "default_enabled" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 100,
    "features_json" JSONB NOT NULL DEFAULT '[]',
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_module_dependencies" (
    "id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "depends_on_module_id" UUID NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_module_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_module_history" (
    "id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "action" VARCHAR(48) NOT NULL,
    "previous_json" JSONB,
    "next_json" JSONB NOT NULL,
    "reason" VARCHAR(400),
    "changed_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_module_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_plans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "status" "PlatformPlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "deployment_mode" "DeploymentMode" NOT NULL DEFAULT 'SAAS',
    "trial_days" INTEGER NOT NULL DEFAULT 14,
    "limits_json" JSONB NOT NULL DEFAULT '{}',
    "sort_order" INTEGER NOT NULL DEFAULT 100,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_plan_modules" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "included" BOOLEAN NOT NULL DEFAULT true,
    "limits_override_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_plan_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_subscriptions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'DRAFT',
    "deployment_mode" "DeploymentMode" NOT NULL DEFAULT 'SAAS',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3),
    "trial_ends_at" TIMESTAMPTZ(3),
    "auto_renew" BOOLEAN NOT NULL DEFAULT true,
    "billing_adapter" VARCHAR(64) NOT NULL DEFAULT 'MANUAL_CONTRACT',
    "billing_external_ref" VARCHAR(120),
    "limits_override_json" JSONB NOT NULL DEFAULT '{}',
    "notes" VARCHAR(500),
    "suspended_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tenant_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_subscription_modules" (
    "id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "source" VARCHAR(32) NOT NULL DEFAULT 'PLAN',
    "limits_override_json" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tenant_subscription_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_subscription_history" (
    "id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "action" VARCHAR(48) NOT NULL,
    "from_status" "SubscriptionStatus",
    "to_status" "SubscriptionStatus",
    "reason" VARCHAR(400),
    "snapshot_json" JSONB NOT NULL DEFAULT '{}',
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_subscription_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_installations" (
    "id" UUID NOT NULL,
    "installation_key" VARCHAR(120) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "deployment_mode" "DeploymentMode" NOT NULL,
    "organization_id" UUID,
    "core_version" VARCHAR(32) NOT NULL,
    "status" "InstallationStatus" NOT NULL DEFAULT 'PENDING',
    "health_status" "InstallationHealthStatus" NOT NULL DEFAULT 'UNKNOWN',
    "environment_label" VARCHAR(64) NOT NULL DEFAULT 'production',
    "grace_period_hours" INTEGER NOT NULL DEFAULT 72,
    "capabilities_json" JSONB NOT NULL DEFAULT '{}',
    "config_json" JSONB NOT NULL DEFAULT '{}',
    "last_heartbeat_at" TIMESTAMPTZ(3),
    "last_sync_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_installation_modules" (
    "id" UUID NOT NULL,
    "installation_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "installed" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "configured_version" VARCHAR(32) NOT NULL DEFAULT '1.0.0',
    "config_json" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_installation_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_installation_events" (
    "id" UUID NOT NULL,
    "installation_id" UUID NOT NULL,
    "idempotency_key" VARCHAR(120),
    "event_type" VARCHAR(64) NOT NULL,
    "from_status" "InstallationStatus",
    "to_status" "InstallationStatus",
    "message" VARCHAR(400) NOT NULL,
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_installation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_license_tokens" (
    "id" UUID NOT NULL,
    "license_number" VARCHAR(64) NOT NULL,
    "organization_id" UUID NOT NULL,
    "installation_id" UUID,
    "subscription_id" UUID,
    "deployment_mode" "DeploymentMode" NOT NULL,
    "status" "LicenseTokenStatus" NOT NULL DEFAULT 'ACTIVE',
    "key_id" VARCHAR(64) NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "grace_period_hours" INTEGER NOT NULL DEFAULT 72,
    "payload_json" JSONB NOT NULL,
    "payload_hash" VARCHAR(64) NOT NULL,
    "signature" VARCHAR(128) NOT NULL,
    "last_validated_at" TIMESTAMPTZ(3),
    "last_outcome" "LicenseValidationOutcome",
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_reason" VARCHAR(300),
    "issued_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_license_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_license_validation_logs" (
    "id" UUID NOT NULL,
    "license_token_id" UUID,
    "organization_id" UUID NOT NULL,
    "installation_id" UUID,
    "outcome" "LicenseValidationOutcome" NOT NULL,
    "offline_mode" BOOLEAN NOT NULL DEFAULT false,
    "details_json" JSONB NOT NULL DEFAULT '{}',
    "validated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_license_validation_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_modules_code_key" ON "platform_modules"("code");

-- CreateIndex
CREATE INDEX "platform_modules_status_sort_order_idx" ON "platform_modules"("status", "sort_order");

-- CreateIndex
CREATE INDEX "platform_module_dependencies_depends_on_module_id_idx" ON "platform_module_dependencies"("depends_on_module_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_module_dependencies_module_id_depends_on_module_id_key" ON "platform_module_dependencies"("module_id", "depends_on_module_id");

-- CreateIndex
CREATE INDEX "platform_module_history_module_id_created_at_idx" ON "platform_module_history"("module_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_plans_code_key" ON "platform_plans"("code");

-- CreateIndex
CREATE INDEX "platform_plans_status_deployment_mode_idx" ON "platform_plans"("status", "deployment_mode");

-- CreateIndex
CREATE INDEX "platform_plan_modules_module_id_idx" ON "platform_plan_modules"("module_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_plan_modules_plan_id_module_id_key" ON "platform_plan_modules"("plan_id", "module_id");

-- CreateIndex
CREATE INDEX "tenant_subscriptions_organization_id_status_idx" ON "tenant_subscriptions"("organization_id", "status");

-- CreateIndex
CREATE INDEX "tenant_subscriptions_status_ends_at_idx" ON "tenant_subscriptions"("status", "ends_at");

-- CreateIndex
CREATE INDEX "tenant_subscription_modules_module_id_idx" ON "tenant_subscription_modules"("module_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_subscription_modules_subscription_id_module_id_key" ON "tenant_subscription_modules"("subscription_id", "module_id");

-- CreateIndex
CREATE INDEX "tenant_subscription_history_subscription_id_created_at_idx" ON "tenant_subscription_history"("subscription_id", "created_at");

-- CreateIndex
CREATE INDEX "tenant_subscription_history_organization_id_created_at_idx" ON "tenant_subscription_history"("organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_installations_installation_key_key" ON "platform_installations"("installation_key");

-- CreateIndex
CREATE INDEX "platform_installations_deployment_mode_status_idx" ON "platform_installations"("deployment_mode", "status");

-- CreateIndex
CREATE INDEX "platform_installations_organization_id_idx" ON "platform_installations"("organization_id");

-- CreateIndex
CREATE INDEX "platform_installation_modules_module_id_idx" ON "platform_installation_modules"("module_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_installation_modules_installation_id_module_id_key" ON "platform_installation_modules"("installation_id", "module_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_installation_events_idempotency_key_key" ON "platform_installation_events"("idempotency_key");

-- CreateIndex
CREATE INDEX "platform_installation_events_installation_id_created_at_idx" ON "platform_installation_events"("installation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_license_tokens_license_number_key" ON "platform_license_tokens"("license_number");

-- CreateIndex
CREATE INDEX "platform_license_tokens_organization_id_status_idx" ON "platform_license_tokens"("organization_id", "status");

-- CreateIndex
CREATE INDEX "platform_license_tokens_installation_id_status_idx" ON "platform_license_tokens"("installation_id", "status");

-- CreateIndex
CREATE INDEX "platform_license_tokens_expires_at_idx" ON "platform_license_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "platform_license_validation_logs_organization_id_validated__idx" ON "platform_license_validation_logs"("organization_id", "validated_at");

-- CreateIndex
CREATE INDEX "platform_license_validation_logs_installation_id_validated__idx" ON "platform_license_validation_logs"("installation_id", "validated_at");

-- CreateIndex
CREATE INDEX "platform_license_validation_logs_outcome_validated_at_idx" ON "platform_license_validation_logs"("outcome", "validated_at");

-- CreateIndex
CREATE INDEX "users_is_platform_admin_idx" ON "users"("is_platform_admin");

-- AddForeignKey
ALTER TABLE "platform_module_dependencies" ADD CONSTRAINT "platform_module_dependencies_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "platform_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_module_dependencies" ADD CONSTRAINT "platform_module_dependencies_depends_on_module_id_fkey" FOREIGN KEY ("depends_on_module_id") REFERENCES "platform_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_module_history" ADD CONSTRAINT "platform_module_history_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "platform_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_module_history" ADD CONSTRAINT "platform_module_history_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_plan_modules" ADD CONSTRAINT "platform_plan_modules_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "platform_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_plan_modules" ADD CONSTRAINT "platform_plan_modules_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "platform_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "platform_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_subscription_modules" ADD CONSTRAINT "tenant_subscription_modules_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "tenant_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_subscription_modules" ADD CONSTRAINT "tenant_subscription_modules_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "platform_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_subscription_history" ADD CONSTRAINT "tenant_subscription_history_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "tenant_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_subscription_history" ADD CONSTRAINT "tenant_subscription_history_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_subscription_history" ADD CONSTRAINT "tenant_subscription_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_installations" ADD CONSTRAINT "platform_installations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_installation_modules" ADD CONSTRAINT "platform_installation_modules_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "platform_installations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_installation_modules" ADD CONSTRAINT "platform_installation_modules_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "platform_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_installation_events" ADD CONSTRAINT "platform_installation_events_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "platform_installations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_installation_events" ADD CONSTRAINT "platform_installation_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_license_tokens" ADD CONSTRAINT "platform_license_tokens_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_license_tokens" ADD CONSTRAINT "platform_license_tokens_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "platform_installations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_license_tokens" ADD CONSTRAINT "platform_license_tokens_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "tenant_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_license_tokens" ADD CONSTRAINT "platform_license_tokens_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_license_validation_logs" ADD CONSTRAINT "platform_license_validation_logs_license_token_id_fkey" FOREIGN KEY ("license_token_id") REFERENCES "platform_license_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_license_validation_logs" ADD CONSTRAINT "platform_license_validation_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_license_validation_logs" ADD CONSTRAINT "platform_license_validation_logs_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "platform_installations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "analytics_daily_metrics_organization_id_company_id_branch_id_id" RENAME TO "analytics_daily_metrics_organization_id_company_id_branch_i_idx";

-- RenameIndex
ALTER INDEX "analytics_daily_metrics_organization_id_scope_key_domain_met_ke" RENAME TO "analytics_daily_metrics_organization_id_scope_key_domain_me_key";

-- RenameIndex
ALTER INDEX "analytics_domain_facts_organization_id_company_id_branch_id__id" RENAME TO "analytics_domain_facts_organization_id_company_id_branch_id_idx";

-- RenameIndex
ALTER INDEX "analytics_domain_facts_organization_id_domain_fact_type_buck_id" RENAME TO "analytics_domain_facts_organization_id_domain_fact_type_buc_idx";

-- RenameIndex
ALTER INDEX "analytics_processed_events_organization_id_domain_processed__id" RENAME TO "analytics_processed_events_organization_id_domain_processed_idx";

-- RenameIndex
ALTER INDEX "analytics_processed_events_organization_id_projection_key_so_ke" RENAME TO "analytics_processed_events_organization_id_projection_key_s_key";

-- RenameIndex
ALTER INDEX "analytics_reconciliation_logs_organization_id_domain_checked_id" RENAME TO "analytics_reconciliation_logs_organization_id_domain_checke_idx";
