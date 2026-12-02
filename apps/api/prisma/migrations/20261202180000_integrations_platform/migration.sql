-- CreateEnum
CREATE TYPE "IntegrationAppStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "IntegrationCredentialStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "IntegrationClientType" AS ENUM ('SERVER_TO_SERVER', 'PARTNER_CONNECTOR', 'INTERNAL_EXTENSION');

-- CreateEnum
CREATE TYPE "IntegrationWebhookStatus" AS ENUM ('ACTIVE', 'PAUSED', 'SUSPENDED', 'DISABLED');

-- CreateEnum
CREATE TYPE "IntegrationDeliveryStatus" AS ENUM ('PENDING', 'DELIVERING', 'SUCCEEDED', 'RETRY_SCHEDULED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "IntegrationInboundStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'DUPLICATE', 'REJECTED');

-- CreateEnum
CREATE TYPE "IntegrationConnectorType" AS ENUM ('ERP', 'CRM', 'ECOMMERCE', 'PAYMENT_GATEWAY', 'LOGISTICS', 'FISCAL', 'HR', 'BI');

-- CreateEnum
CREATE TYPE "IntegrationConnectorStatus" AS ENUM ('CONFIGURED', 'ACTIVE', 'PAUSED', 'ERROR');

-- CreateTable
CREATE TABLE "integration_apps" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "client_type" "IntegrationClientType" NOT NULL DEFAULT 'SERVER_TO_SERVER',
    "status" "IntegrationAppStatus" NOT NULL DEFAULT 'ACTIVE',
    "rate_limit_per_minute" INTEGER NOT NULL DEFAULT 120,
    "allowed_scopes" TEXT[],
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "last_used_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_apps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_credentials" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "app_id" UUID NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "client_id" VARCHAR(80) NOT NULL,
    "secret_hash" VARCHAR(128) NOT NULL,
    "secret_prefix" VARCHAR(24) NOT NULL,
    "scopes" TEXT[],
    "status" "IntegrationCredentialStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "rotated_from_id" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_reason" VARCHAR(255),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_webhook_endpoints" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "app_id" UUID,
    "name" VARCHAR(160) NOT NULL,
    "url" VARCHAR(500) NOT NULL,
    "secret_ciphertext" TEXT NOT NULL,
    "secret_prefix" VARCHAR(24) NOT NULL,
    "subscribed_events" TEXT[],
    "timeout_ms" INTEGER NOT NULL DEFAULT 5000,
    "max_retries" INTEGER NOT NULL DEFAULT 5,
    "failure_threshold" INTEGER NOT NULL DEFAULT 5,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "status" "IntegrationWebhookStatus" NOT NULL DEFAULT 'ACTIVE',
    "custom_headers_json" JSONB NOT NULL DEFAULT '{}',
    "last_success_at" TIMESTAMPTZ(3),
    "last_failure_at" TIMESTAMPTZ(3),
    "last_failure_message" VARCHAR(500),
    "suspended_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_webhook_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_webhook_deliveries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "endpoint_id" UUID NOT NULL,
    "outbox_event_id" UUID,
    "event_id" VARCHAR(120) NOT NULL,
    "event_type" VARCHAR(160) NOT NULL,
    "event_version" VARCHAR(16) NOT NULL DEFAULT 'v1',
    "correlation_id" VARCHAR(120),
    "payload_json" JSONB NOT NULL,
    "status" "IntegrationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "max_retries" INTEGER NOT NULL DEFAULT 5,
    "next_attempt_at" TIMESTAMPTZ(3),
    "delivered_at" TIMESTAMPTZ(3),
    "dlq_moved_at" TIMESTAMPTZ(3),
    "last_http_status" INTEGER,
    "last_latency_ms" INTEGER,
    "last_error_message" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_webhook_attempts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "endpoint_id" UUID NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "request_headers_json" JSONB NOT NULL DEFAULT '{}',
    "http_status" INTEGER,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "response_body_snippet" VARCHAR(1000),
    "error_code" VARCHAR(80),
    "error_message" VARCHAR(500),
    "succeeded" BOOLEAN NOT NULL DEFAULT false,
    "attempted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_webhook_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_inbound_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "app_id" UUID,
    "source_system" VARCHAR(100) NOT NULL,
    "external_event_id" VARCHAR(160) NOT NULL,
    "event_type" VARCHAR(160) NOT NULL,
    "correlation_id" VARCHAR(120),
    "signature_verified" BOOLEAN NOT NULL DEFAULT false,
    "timestamp_header" TIMESTAMPTZ(3),
    "payload_json" JSONB NOT NULL,
    "status" "IntegrationInboundStatus" NOT NULL DEFAULT 'RECEIVED',
    "result_json" JSONB,
    "error_message" VARCHAR(500),
    "processed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_inbound_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_api_request_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "app_id" UUID,
    "credential_id" UUID,
    "correlation_id" VARCHAR(120) NOT NULL,
    "method" VARCHAR(12) NOT NULL,
    "path" VARCHAR(300) NOT NULL,
    "status_code" INTEGER NOT NULL,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "scopes_evaluated" TEXT[],
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(255),
    "error_code" VARCHAR(80),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_api_request_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_connectors" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "app_id" UUID,
    "name" VARCHAR(160) NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "connector_type" "IntegrationConnectorType" NOT NULL,
    "provider_code" VARCHAR(80) NOT NULL,
    "direction" VARCHAR(32) NOT NULL DEFAULT 'BIDIRECTIONAL',
    "status" "IntegrationConnectorStatus" NOT NULL DEFAULT 'CONFIGURED',
    "is_demonstrable" BOOLEAN NOT NULL DEFAULT false,
    "capabilities_json" JSONB NOT NULL DEFAULT '[]',
    "config_json" JSONB NOT NULL DEFAULT '{}',
    "last_synced_at" TIMESTAMPTZ(3),
    "last_run_status" VARCHAR(40),
    "last_run_summary_json" JSONB,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_connectors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "integration_apps_organization_id_status_idx" ON "integration_apps"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "integration_apps_organization_id_slug_key" ON "integration_apps"("organization_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "integration_credentials_client_id_key" ON "integration_credentials"("client_id");

-- CreateIndex
CREATE INDEX "integration_credentials_organization_id_app_id_status_idx" ON "integration_credentials"("organization_id", "app_id", "status");

-- CreateIndex
CREATE INDEX "integration_webhook_endpoints_organization_id_status_idx" ON "integration_webhook_endpoints"("organization_id", "status");

-- CreateIndex
CREATE INDEX "integration_webhook_deliveries_organization_id_status_next__idx" ON "integration_webhook_deliveries"("organization_id", "status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "integration_webhook_deliveries_organization_id_event_type_c_idx" ON "integration_webhook_deliveries"("organization_id", "event_type", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "integration_webhook_deliveries_endpoint_id_event_id_key" ON "integration_webhook_deliveries"("endpoint_id", "event_id");

-- CreateIndex
CREATE INDEX "integration_webhook_attempts_organization_id_delivery_id_at_idx" ON "integration_webhook_attempts"("organization_id", "delivery_id", "attempt_number");

-- CreateIndex
CREATE INDEX "integration_webhook_attempts_endpoint_id_attempted_at_idx" ON "integration_webhook_attempts"("endpoint_id", "attempted_at");

-- CreateIndex
CREATE INDEX "integration_inbound_events_organization_id_status_created_a_idx" ON "integration_inbound_events"("organization_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "integration_inbound_events_organization_id_source_system_ex_key" ON "integration_inbound_events"("organization_id", "source_system", "external_event_id");

-- CreateIndex
CREATE INDEX "integration_api_request_logs_organization_id_created_at_idx" ON "integration_api_request_logs"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "integration_api_request_logs_app_id_created_at_idx" ON "integration_api_request_logs"("app_id", "created_at");

-- CreateIndex
CREATE INDEX "integration_connectors_organization_id_connector_type_statu_idx" ON "integration_connectors"("organization_id", "connector_type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "integration_connectors_organization_id_code_key" ON "integration_connectors"("organization_id", "code");

-- AddForeignKey
ALTER TABLE "integration_apps" ADD CONSTRAINT "integration_apps_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_credentials" ADD CONSTRAINT "integration_credentials_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_credentials" ADD CONSTRAINT "integration_credentials_app_id_fkey" FOREIGN KEY ("app_id") REFERENCES "integration_apps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_webhook_endpoints" ADD CONSTRAINT "integration_webhook_endpoints_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_webhook_endpoints" ADD CONSTRAINT "integration_webhook_endpoints_app_id_fkey" FOREIGN KEY ("app_id") REFERENCES "integration_apps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_webhook_deliveries" ADD CONSTRAINT "integration_webhook_deliveries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_webhook_deliveries" ADD CONSTRAINT "integration_webhook_deliveries_endpoint_id_fkey" FOREIGN KEY ("endpoint_id") REFERENCES "integration_webhook_endpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_webhook_attempts" ADD CONSTRAINT "integration_webhook_attempts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_webhook_attempts" ADD CONSTRAINT "integration_webhook_attempts_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "integration_webhook_deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_webhook_attempts" ADD CONSTRAINT "integration_webhook_attempts_endpoint_id_fkey" FOREIGN KEY ("endpoint_id") REFERENCES "integration_webhook_endpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_inbound_events" ADD CONSTRAINT "integration_inbound_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_inbound_events" ADD CONSTRAINT "integration_inbound_events_app_id_fkey" FOREIGN KEY ("app_id") REFERENCES "integration_apps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_api_request_logs" ADD CONSTRAINT "integration_api_request_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_api_request_logs" ADD CONSTRAINT "integration_api_request_logs_app_id_fkey" FOREIGN KEY ("app_id") REFERENCES "integration_apps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_api_request_logs" ADD CONSTRAINT "integration_api_request_logs_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "integration_credentials"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_connectors" ADD CONSTRAINT "integration_connectors_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_connectors" ADD CONSTRAINT "integration_connectors_app_id_fkey" FOREIGN KEY ("app_id") REFERENCES "integration_apps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

