-- CreateEnum
CREATE TYPE "FiscalReferenceTableType" AS ENUM ('NCM', 'CEST', 'CFOP', 'CST', 'CSOSN', 'ORIGIN', 'SERVICE_LC116', 'REFORM_CLASS_TRIB');

-- CreateEnum
CREATE TYPE "FiscalTaxRegime" AS ENUM ('SIMPLES_NACIONAL', 'SIMPLES_EXCESSO', 'LUCRO_PRESUMIDO', 'LUCRO_REAL', 'MEI');

-- CreateEnum
CREATE TYPE "FiscalReformPhase" AS ENUM ('LEGACY', 'TRANSITION_COEXISTENCE', 'DUAL_VAT_FULL');

-- CreateEnum
CREATE TYPE "FiscalTaxType" AS ENUM ('ICMS', 'ICMS_ST', 'IPI', 'PIS', 'COFINS', 'ISS', 'IBS', 'CBS', 'IS');

-- CreateEnum
CREATE TYPE "FiscalOperationType" AS ENUM ('SALE', 'PURCHASE', 'RETURN_IN', 'RETURN_OUT', 'TRANSFER', 'IMPORT', 'EXPORT', 'SERVICE', 'OTHER');

-- CreateEnum
CREATE TYPE "FiscalOperationScope" AS ENUM ('INTERNAL', 'INTERSTATE', 'IMPORT', 'EXPORT');

-- CreateEnum
CREATE TYPE "FiscalRuleVersionStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SUPERSEDED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "FiscalDocumentModel" AS ENUM ('NFE', 'NFCE', 'NFSE', 'INTERNAL_ENTRY', 'INTERNAL_EXIT');

-- CreateEnum
CREATE TYPE "FiscalDocumentDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "FiscalDocumentStatus" AS ENUM ('DRAFT', 'VALIDATED', 'PREPARED_UNTRANSMITTED', 'AUTHORIZED_EXTERNAL', 'CANCELLED', 'VOIDED_INUTILIZED', 'REJECTED');

-- CreateEnum
CREATE TYPE "FiscalTransmissionStatus" AS ENUM ('NOT_TRANSMITTED', 'PENDING_PROVIDER', 'TRANSMITTED_EXTERNAL', 'CANCELLED_EXTERNAL');

-- CreateEnum
CREATE TYPE "FiscalPeriodStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "FiscalApurationStatus" AS ENUM ('DRAFT', 'CONSOLIDATED', 'CLOSED');

-- CreateEnum
CREATE TYPE "FiscalAdjustmentKind" AS ENUM ('DEBIT_ADJUST', 'CREDIT_ADJUST', 'CREDIT_CARRYOVER', 'REVERSAL');

-- CreateEnum
CREATE TYPE "FiscalObligationStatus" AS ENUM ('OPEN', 'SENT_TO_FINANCE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FiscalDivergenceStatus" AS ENUM ('OPEN', 'RESOLVED', 'IGNORED');

-- CreateEnum
CREATE TYPE "FiscalIntegrationStatus" AS ENUM ('PENDING', 'RETRY', 'PROCESSED', 'FAILED', 'IGNORED');

-- CreateEnum
CREATE TYPE "FiscalAccessoryType" AS ENUM ('SPED_FISCAL', 'EFD_CONTRIBUICOES', 'ECD', 'ECF');

-- CreateTable
CREATE TABLE "fiscal_reference_tables" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "table_type" "FiscalReferenceTableType" NOT NULL,
    "version" VARCHAR(40) NOT NULL,
    "source" VARCHAR(180) NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "imported_by_id" UUID,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fiscal_reference_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_reference_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "table_id" UUID NOT NULL,
    "table_type" "FiscalReferenceTableType" NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "description" VARCHAR(400) NOT NULL,
    "parent_code" VARCHAR(24),
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_reference_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_fiscal_profiles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "tax_regime" "FiscalTaxRegime" NOT NULL,
    "crt" INTEGER NOT NULL DEFAULT 3,
    "cnae_code" VARCHAR(16),
    "state_registration" VARCHAR(40),
    "municipal_registration" VARCHAR(40),
    "uf" VARCHAR(2) NOT NULL,
    "municipality_code" VARCHAR(7),
    "municipality_name" VARCHAR(120),
    "nfe_series" VARCHAR(8) NOT NULL DEFAULT '1',
    "nfce_series" VARCHAR(8) NOT NULL DEFAULT '1',
    "nfse_series" VARCHAR(8) NOT NULL DEFAULT '1',
    "environment" VARCHAR(20) NOT NULL DEFAULT 'HOMOLOGATION',
    "tax_reform_mode" "FiscalReformPhase" NOT NULL DEFAULT 'TRANSITION_COEXISTENCE',
    "certificate_configured" BOOLEAN NOT NULL DEFAULT false,
    "tax_authority_partner_id" UUID,
    "default_payable_category_id" UUID,
    "notes" TEXT,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "company_fiscal_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_item_fiscal_profiles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "catalog_item_id" UUID NOT NULL,
    "ncm" VARCHAR(8),
    "cest" VARCHAR(7),
    "ex_tipi" VARCHAR(3),
    "origin_code" VARCHAR(1) NOT NULL DEFAULT '0',
    "default_cfop_internal" VARCHAR(4),
    "default_cfop_interstate" VARCHAR(4),
    "cst_icms" VARCHAR(3),
    "csosn" VARCHAR(4),
    "cst_ipi" VARCHAR(2),
    "cst_pis" VARCHAR(2),
    "cst_cofins" VARCHAR(2),
    "service_code" VARCHAR(16),
    "tax_classification_code" VARCHAR(16),
    "benefit_code" VARCHAR(20),
    "is_subject_to_st" BOOLEAN NOT NULL DEFAULT false,
    "is_subject_to_is" BOOLEAN NOT NULL DEFAULT false,
    "is_exempt" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "catalog_item_fiscal_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_rules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(180) NOT NULL,
    "tax_type" "FiscalTaxType" NOT NULL,
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tax_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_rule_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "FiscalRuleVersionStatus" NOT NULL DEFAULT 'ACTIVE',
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "tax_regime" "FiscalTaxRegime",
    "operation_type" "FiscalOperationType",
    "scope" "FiscalOperationScope",
    "origin_uf" VARCHAR(2),
    "dest_uf" VARCHAR(2),
    "municipality_code" VARCHAR(7),
    "ncm_prefix" VARCHAR(8),
    "cest_code" VARCHAR(7),
    "cfop_code" VARCHAR(4),
    "service_code" VARCHAR(16),
    "tax_classification_code" VARCHAR(16),
    "origin_code" VARCHAR(1),
    "cst_or_csosn" VARCHAR(4),
    "base_reduction_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "base_addition_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "rate_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "credit_rate_percent" DECIMAL(8,4),
    "st_mva_percent" DECIMAL(8,4),
    "st_rate_percent" DECIMAL(8,4),
    "is_exempt" BOOLEAN NOT NULL DEFAULT false,
    "generates_credit" BOOLEAN NOT NULL DEFAULT false,
    "benefit_code" VARCHAR(20),
    "rounding_mode" VARCHAR(20) NOT NULL DEFAULT 'HALF_UP',
    "priority" INTEGER NOT NULL DEFAULT 100,
    "legal_basis" VARCHAR(300) NOT NULL,
    "rule_origin" VARCHAR(120) NOT NULL,
    "accounting_account_id" UUID,
    "change_reason" VARCHAR(300),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_rule_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_tax_calculations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "reference_date" DATE NOT NULL,
    "operation_type" "FiscalOperationType" NOT NULL,
    "scope" "FiscalOperationScope" NOT NULL,
    "origin_uf" VARCHAR(2) NOT NULL,
    "dest_uf" VARCHAR(2) NOT NULL,
    "tax_regime" "FiscalTaxRegime" NOT NULL,
    "total_gross_amount" DECIMAL(18,4) NOT NULL,
    "total_taxable_base" DECIMAL(18,4) NOT NULL,
    "total_tax_amount" DECIMAL(18,4) NOT NULL,
    "total_credit_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "context_json" JSONB NOT NULL,
    "applied_rules_snapshot_json" JSONB NOT NULL,
    "source_doc_type" VARCHAR(60),
    "source_doc_id" UUID,
    "idempotency_key" VARCHAR(180),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_tax_calculations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_periods" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "FiscalPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_id" UUID,
    "reopened_at" TIMESTAMPTZ(3),
    "reopened_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fiscal_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_period_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "action" VARCHAR(32) NOT NULL,
    "from_status" "FiscalPeriodStatus",
    "to_status" "FiscalPeriodStatus" NOT NULL,
    "reason" VARCHAR(400),
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_period_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "partner_id" UUID,
    "period_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "model" "FiscalDocumentModel" NOT NULL,
    "series" VARCHAR(8) NOT NULL DEFAULT '1',
    "fiscal_number" VARCHAR(20),
    "direction" "FiscalDocumentDirection" NOT NULL,
    "operation_type" "FiscalOperationType" NOT NULL,
    "scope" "FiscalOperationScope" NOT NULL,
    "status" "FiscalDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "transmission_status" "FiscalTransmissionStatus" NOT NULL DEFAULT 'NOT_TRANSMITTED',
    "access_key" VARCHAR(44),
    "protocol_number" VARCHAR(60),
    "issue_date" TIMESTAMPTZ(3) NOT NULL,
    "competence_date" DATE NOT NULL,
    "origin_uf" VARCHAR(2) NOT NULL,
    "dest_uf" VARCHAR(2) NOT NULL,
    "dest_municipality_code" VARCHAR(7),
    "tax_regime_snapshot" "FiscalTaxRegime" NOT NULL,
    "total_products" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_services" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_freight" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_discounts" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_tax_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_icms" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_icms_st" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_ipi" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_pis" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_cofins" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_iss" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_ibs" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_cbs" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_is" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_taxes" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_credit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_document" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "source_module" VARCHAR(40),
    "source_doc_type" VARCHAR(60),
    "source_doc_id" UUID,
    "source_doc_number" VARCHAR(80),
    "returned_document_id" UUID,
    "xml_content" TEXT,
    "xml_storage_key" VARCHAR(255),
    "tax_snapshot_json" JSONB NOT NULL DEFAULT '{}',
    "notes" TEXT,
    "cancellation_reason" VARCHAR(300),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" UUID,
    "void_reason" VARCHAR(300),
    "voided_at" TIMESTAMPTZ(3),
    "idempotency_key" VARCHAR(180),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fiscal_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_document_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "catalog_item_id" UUID,
    "item_code" VARCHAR(64) NOT NULL,
    "item_name" VARCHAR(255) NOT NULL,
    "item_type" "CatalogItemType" NOT NULL DEFAULT 'PRODUCT',
    "ncm" VARCHAR(8),
    "cest" VARCHAR(7),
    "cfop" VARCHAR(4) NOT NULL,
    "origin_code" VARCHAR(1) NOT NULL DEFAULT '0',
    "cst_or_csosn" VARCHAR(4),
    "service_code" VARCHAR(16),
    "tax_classification_code" VARCHAR(16),
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_price" DECIMAL(18,4) NOT NULL,
    "discount_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "freight_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "gross_total" DECIMAL(18,4) NOT NULL,
    "net_total" DECIMAL(18,4) NOT NULL,
    "total_taxes" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_credit" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "fiscal_document_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_document_item_taxes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_item_id" UUID NOT NULL,
    "tax_type" "FiscalTaxType" NOT NULL,
    "rule_id" UUID,
    "rule_version_id" UUID,
    "rule_code_snapshot" VARCHAR(64),
    "rule_version_number" INTEGER,
    "legal_basis" VARCHAR(300),
    "rule_origin" VARCHAR(120),
    "cst_or_csosn" VARCHAR(4),
    "base_amount" DECIMAL(18,4) NOT NULL,
    "reduction_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "addition_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "taxable_base" DECIMAL(18,4) NOT NULL,
    "rate_percent" DECIMAL(8,4) NOT NULL,
    "tax_amount" DECIMAL(18,4) NOT NULL,
    "credit_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "st_base_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "st_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "is_exempt" BOOLEAN NOT NULL DEFAULT false,
    "benefit_code" VARCHAR(20),
    "accounting_account_id" UUID,

    CONSTRAINT "fiscal_document_item_taxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_document_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "event_type" VARCHAR(64) NOT NULL,
    "protocol" VARCHAR(60),
    "reason" VARCHAR(300),
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_document_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_apurations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "FiscalApurationStatus" NOT NULL DEFAULT 'CONSOLIDATED',
    "document_count" INTEGER NOT NULL DEFAULT 0,
    "total_outbound" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_inbound" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_debits" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_credits" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_net_payable" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "snapshot_json" JSONB NOT NULL DEFAULT '{}',
    "notes" TEXT,
    "executed_by_id" UUID,
    "executed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_apurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_apuration_lines" (
    "id" UUID NOT NULL,
    "apuration_id" UUID NOT NULL,
    "tax_type" "FiscalTaxType" NOT NULL,
    "taxable_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "debit_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "credit_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "adjustments_debit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "adjustments_credit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_payable_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "carried_credit_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "due_date" DATE,

    CONSTRAINT "fiscal_apuration_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_apuration_adjustments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "apuration_id" UUID NOT NULL,
    "tax_type" "FiscalTaxType" NOT NULL,
    "kind" "FiscalAdjustmentKind" NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "legal_basis" VARCHAR(200),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_apuration_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_tax_obligations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "apuration_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "tax_type" "FiscalTaxType" NOT NULL,
    "revenue_code" VARCHAR(32),
    "due_date" DATE NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "status" "FiscalObligationStatus" NOT NULL DEFAULT 'OPEN',
    "payable_id" UUID,
    "idempotency_key" VARCHAR(180) NOT NULL,
    "notes" VARCHAR(300),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fiscal_tax_obligations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_divergences" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "period_id" UUID,
    "code" VARCHAR(64) NOT NULL,
    "source_doc_type" VARCHAR(60) NOT NULL,
    "source_doc_id" UUID NOT NULL,
    "source_doc_num" VARCHAR(80),
    "severity" VARCHAR(20) NOT NULL DEFAULT 'WARNING',
    "description" VARCHAR(400) NOT NULL,
    "expected_value" DECIMAL(18,4),
    "actual_value" DECIMAL(18,4),
    "status" "FiscalDivergenceStatus" NOT NULL DEFAULT 'OPEN',
    "resolution_note" VARCHAR(300),
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_divergences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_integrations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "event_type" VARCHAR(120) NOT NULL,
    "aggregate_type" VARCHAR(80) NOT NULL,
    "aggregate_id" VARCHAR(64) NOT NULL,
    "source_doc_type" VARCHAR(60),
    "source_doc_id" UUID,
    "idempotency_key" VARCHAR(180) NOT NULL,
    "document_id" UUID,
    "status" "FiscalIntegrationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "error_code" VARCHAR(80),
    "error_message" TEXT,
    "last_attempt_at" TIMESTAMPTZ(3),
    "processed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fiscal_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_obligation_reports" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "obligation_type" "FiscalAccessoryType" NOT NULL,
    "layout_version" VARCHAR(40) NOT NULL,
    "readiness" VARCHAR(40) NOT NULL,
    "issues_count" INTEGER NOT NULL DEFAULT 0,
    "summary_json" JSONB NOT NULL DEFAULT '{}',
    "issues_json" JSONB NOT NULL DEFAULT '[]',
    "preview_text" TEXT,
    "generated_by_id" UUID,
    "generated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_obligation_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fiscal_reference_tables_organization_id_table_type_status_idx" ON "fiscal_reference_tables"("organization_id", "table_type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_reference_tables_organization_id_table_type_version_key" ON "fiscal_reference_tables"("organization_id", "table_type", "version");

-- CreateIndex
CREATE INDEX "fiscal_reference_items_organization_id_table_type_code_idx" ON "fiscal_reference_items"("organization_id", "table_type", "code");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_reference_items_table_id_code_key" ON "fiscal_reference_items"("table_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "company_fiscal_profiles_company_id_key" ON "company_fiscal_profiles"("company_id");

-- CreateIndex
CREATE INDEX "company_fiscal_profiles_organization_id_uf_idx" ON "company_fiscal_profiles"("organization_id", "uf");

-- CreateIndex
CREATE UNIQUE INDEX "catalog_item_fiscal_profiles_catalog_item_id_key" ON "catalog_item_fiscal_profiles"("catalog_item_id");

-- CreateIndex
CREATE INDEX "catalog_item_fiscal_profiles_organization_id_ncm_idx" ON "catalog_item_fiscal_profiles"("organization_id", "ncm");

-- CreateIndex
CREATE INDEX "catalog_item_fiscal_profiles_organization_id_service_code_idx" ON "catalog_item_fiscal_profiles"("organization_id", "service_code");

-- CreateIndex
CREATE INDEX "tax_rules_organization_id_company_id_tax_type_status_idx" ON "tax_rules"("organization_id", "company_id", "tax_type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "tax_rules_organization_id_code_key" ON "tax_rules"("organization_id", "code");

-- CreateIndex
CREATE INDEX "tax_rule_versions_organization_id_status_valid_from_valid_t_idx" ON "tax_rule_versions"("organization_id", "status", "valid_from", "valid_to");

-- CreateIndex
CREATE INDEX "tax_rule_versions_operation_type_scope_origin_uf_dest_uf_idx" ON "tax_rule_versions"("operation_type", "scope", "origin_uf", "dest_uf");

-- CreateIndex
CREATE UNIQUE INDEX "tax_rule_versions_rule_id_version_key" ON "tax_rule_versions"("rule_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_tax_calculations_idempotency_key_key" ON "fiscal_tax_calculations"("idempotency_key");

-- CreateIndex
CREATE INDEX "fiscal_tax_calculations_organization_id_company_id_referenc_idx" ON "fiscal_tax_calculations"("organization_id", "company_id", "reference_date");

-- CreateIndex
CREATE INDEX "fiscal_tax_calculations_source_doc_type_source_doc_id_idx" ON "fiscal_tax_calculations"("source_doc_type", "source_doc_id");

-- CreateIndex
CREATE INDEX "fiscal_periods_organization_id_company_id_status_idx" ON "fiscal_periods"("organization_id", "company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_periods_organization_id_company_id_year_month_key" ON "fiscal_periods"("organization_id", "company_id", "year", "month");

-- CreateIndex
CREATE INDEX "fiscal_period_history_period_id_created_at_idx" ON "fiscal_period_history"("period_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_documents_idempotency_key_key" ON "fiscal_documents"("idempotency_key");

-- CreateIndex
CREATE INDEX "fiscal_documents_organization_id_company_id_status_competen_idx" ON "fiscal_documents"("organization_id", "company_id", "status", "competence_date");

-- CreateIndex
CREATE INDEX "fiscal_documents_source_doc_type_source_doc_id_idx" ON "fiscal_documents"("source_doc_type", "source_doc_id");

-- CreateIndex
CREATE INDEX "fiscal_documents_access_key_idx" ON "fiscal_documents"("access_key");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_documents_organization_id_company_id_number_key" ON "fiscal_documents"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "fiscal_document_items_organization_id_catalog_item_id_idx" ON "fiscal_document_items"("organization_id", "catalog_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_document_items_document_id_line_number_key" ON "fiscal_document_items"("document_id", "line_number");

-- CreateIndex
CREATE INDEX "fiscal_document_item_taxes_document_item_id_tax_type_idx" ON "fiscal_document_item_taxes"("document_item_id", "tax_type");

-- CreateIndex
CREATE INDEX "fiscal_document_item_taxes_organization_id_tax_type_idx" ON "fiscal_document_item_taxes"("organization_id", "tax_type");

-- CreateIndex
CREATE INDEX "fiscal_document_events_document_id_created_at_idx" ON "fiscal_document_events"("document_id", "created_at");

-- CreateIndex
CREATE INDEX "fiscal_apurations_organization_id_company_id_period_id_idx" ON "fiscal_apurations"("organization_id", "company_id", "period_id");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_apurations_period_id_version_key" ON "fiscal_apurations"("period_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_apuration_lines_apuration_id_tax_type_key" ON "fiscal_apuration_lines"("apuration_id", "tax_type");

-- CreateIndex
CREATE INDEX "fiscal_apuration_adjustments_apuration_id_tax_type_idx" ON "fiscal_apuration_adjustments"("apuration_id", "tax_type");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_tax_obligations_idempotency_key_key" ON "fiscal_tax_obligations"("idempotency_key");

-- CreateIndex
CREATE INDEX "fiscal_tax_obligations_organization_id_company_id_period_id_idx" ON "fiscal_tax_obligations"("organization_id", "company_id", "period_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_tax_obligations_organization_id_company_id_number_key" ON "fiscal_tax_obligations"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "fiscal_divergences_organization_id_company_id_status_idx" ON "fiscal_divergences"("organization_id", "company_id", "status");

-- CreateIndex
CREATE INDEX "fiscal_divergences_source_doc_type_source_doc_id_idx" ON "fiscal_divergences"("source_doc_type", "source_doc_id");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_integrations_idempotency_key_key" ON "fiscal_integrations"("idempotency_key");

-- CreateIndex
CREATE INDEX "fiscal_integrations_organization_id_status_created_at_idx" ON "fiscal_integrations"("organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "fiscal_integrations_event_type_aggregate_id_idx" ON "fiscal_integrations"("event_type", "aggregate_id");

-- CreateIndex
CREATE INDEX "fiscal_obligation_reports_organization_id_company_id_period_idx" ON "fiscal_obligation_reports"("organization_id", "company_id", "period_id", "obligation_type");

-- AddForeignKey
ALTER TABLE "fiscal_reference_tables" ADD CONSTRAINT "fiscal_reference_tables_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_reference_items" ADD CONSTRAINT "fiscal_reference_items_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "fiscal_reference_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_fiscal_profiles" ADD CONSTRAINT "company_fiscal_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_fiscal_profiles" ADD CONSTRAINT "company_fiscal_profiles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_fiscal_profiles" ADD CONSTRAINT "company_fiscal_profiles_tax_authority_partner_id_fkey" FOREIGN KEY ("tax_authority_partner_id") REFERENCES "business_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog_item_fiscal_profiles" ADD CONSTRAINT "catalog_item_fiscal_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog_item_fiscal_profiles" ADD CONSTRAINT "catalog_item_fiscal_profiles_catalog_item_id_fkey" FOREIGN KEY ("catalog_item_id") REFERENCES "catalog_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rules" ADD CONSTRAINT "tax_rules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rules" ADD CONSTRAINT "tax_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rule_versions" ADD CONSTRAINT "tax_rule_versions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "tax_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_tax_calculations" ADD CONSTRAINT "fiscal_tax_calculations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_periods" ADD CONSTRAINT "fiscal_periods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_periods" ADD CONSTRAINT "fiscal_periods_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_period_history" ADD CONSTRAINT "fiscal_period_history_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "fiscal_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "business_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "fiscal_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_returned_document_id_fkey" FOREIGN KEY ("returned_document_id") REFERENCES "fiscal_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_document_items" ADD CONSTRAINT "fiscal_document_items_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "fiscal_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_document_items" ADD CONSTRAINT "fiscal_document_items_catalog_item_id_fkey" FOREIGN KEY ("catalog_item_id") REFERENCES "catalog_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_document_item_taxes" ADD CONSTRAINT "fiscal_document_item_taxes_document_item_id_fkey" FOREIGN KEY ("document_item_id") REFERENCES "fiscal_document_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_document_events" ADD CONSTRAINT "fiscal_document_events_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "fiscal_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_apurations" ADD CONSTRAINT "fiscal_apurations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_apurations" ADD CONSTRAINT "fiscal_apurations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_apurations" ADD CONSTRAINT "fiscal_apurations_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "fiscal_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_apuration_lines" ADD CONSTRAINT "fiscal_apuration_lines_apuration_id_fkey" FOREIGN KEY ("apuration_id") REFERENCES "fiscal_apurations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_apuration_adjustments" ADD CONSTRAINT "fiscal_apuration_adjustments_apuration_id_fkey" FOREIGN KEY ("apuration_id") REFERENCES "fiscal_apurations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_tax_obligations" ADD CONSTRAINT "fiscal_tax_obligations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_tax_obligations" ADD CONSTRAINT "fiscal_tax_obligations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_tax_obligations" ADD CONSTRAINT "fiscal_tax_obligations_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "fiscal_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_tax_obligations" ADD CONSTRAINT "fiscal_tax_obligations_apuration_id_fkey" FOREIGN KEY ("apuration_id") REFERENCES "fiscal_apurations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_divergences" ADD CONSTRAINT "fiscal_divergences_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_divergences" ADD CONSTRAINT "fiscal_divergences_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_divergences" ADD CONSTRAINT "fiscal_divergences_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "fiscal_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_integrations" ADD CONSTRAINT "fiscal_integrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_integrations" ADD CONSTRAINT "fiscal_integrations_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "fiscal_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_obligation_reports" ADD CONSTRAINT "fiscal_obligation_reports_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_obligation_reports" ADD CONSTRAINT "fiscal_obligation_reports_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_obligation_reports" ADD CONSTRAINT "fiscal_obligation_reports_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "fiscal_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

