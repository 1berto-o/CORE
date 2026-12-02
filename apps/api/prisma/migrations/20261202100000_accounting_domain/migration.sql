-- CreateEnum
CREATE TYPE "AccountingNature" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "AccountingAccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'DEDUCTION', 'COST', 'EXPENSE', 'RESULT');

-- CreateEnum
CREATE TYPE "AccountingPeriodStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "AccountingFiscalYearStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "AccountingEntryStatus" AS ENUM ('DRAFT', 'POSTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "AccountingEntryOrigin" AS ENUM ('MANUAL', 'AUTOMATIC', 'REVERSAL', 'CLOSING', 'OPENING');

-- CreateEnum
CREATE TYPE "AccountingIntegrationStatus" AS ENUM ('PENDING', 'RETRY', 'PROCESSED', 'FAILED', 'IGNORED');

-- CreateTable
CREATE TABLE "accounting_charts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "is_template" BOOLEAN NOT NULL DEFAULT false,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "source_template_id" UUID,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_charts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_accounts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "chart_id" UUID NOT NULL,
    "parent_id" UUID,
    "code" VARCHAR(48) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "account_type" "AccountingAccountType" NOT NULL,
    "nature" "AccountingNature" NOT NULL,
    "is_analytical" BOOLEAN NOT NULL DEFAULT true,
    "level" INTEGER NOT NULL DEFAULT 1,
    "allows_cost_center" BOOLEAN NOT NULL DEFAULT false,
    "allows_project" BOOLEAN NOT NULL DEFAULT false,
    "dre_group" VARCHAR(60),
    "balance_group" VARCHAR(60),
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_fiscal_years" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "AccountingFiscalYearStatus" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_id" UUID,
    "reopened_at" TIMESTAMPTZ(3),
    "reopened_by_id" UUID,
    "reopen_reason" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_fiscal_years_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_periods" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "fiscal_year_id" UUID NOT NULL,
    "period_number" INTEGER NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "AccountingPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_id" UUID,
    "reopened_at" TIMESTAMPTZ(3),
    "reopened_by_id" UUID,
    "reopen_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_period_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "action" VARCHAR(32) NOT NULL,
    "from_status" "AccountingPeriodStatus",
    "to_status" "AccountingPeriodStatus" NOT NULL,
    "reason" TEXT,
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounting_period_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_journals" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(140) NOT NULL,
    "journal_type" VARCHAR(40) NOT NULL,
    "description" TEXT,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "journal_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "fiscal_year_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "entry_origin" "AccountingEntryOrigin" NOT NULL DEFAULT 'MANUAL',
    "status" "AccountingEntryStatus" NOT NULL DEFAULT 'DRAFT',
    "document_date" DATE NOT NULL,
    "competence_date" DATE NOT NULL,
    "posting_date" DATE,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "memo" VARCHAR(500) NOT NULL,
    "total_debit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_credit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "source_module" VARCHAR(40),
    "source_doc_type" VARCHAR(60),
    "source_doc_id" UUID,
    "source_doc_number" VARCHAR(80),
    "external_ref" VARCHAR(120),
    "idempotency_key" VARCHAR(180),
    "version" INTEGER NOT NULL DEFAULT 1,
    "reverses_entry_id" UUID,
    "reversed_by_entry_id" UUID,
    "is_closing_entry" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "posted_by_id" UUID,
    "posted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_entry_lines" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "account_id" UUID NOT NULL,
    "nature" "AccountingNature" NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "memo" VARCHAR(400),
    "cost_center_id" UUID,
    "department_id" UUID,
    "project_id" UUID,
    "contract_id" UUID,
    "partner_id" UUID,
    "branch_id" UUID,
    "source_doc_type" VARCHAR(60),
    "source_doc_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounting_entry_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_entry_reversals" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "original_entry_id" UUID NOT NULL,
    "reversal_entry_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "reversed_by_id" UUID,
    "reversed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounting_entry_reversals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_account_balances" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "opening_debit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "opening_credit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "period_debit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "period_credit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "closing_debit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "closing_credit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_account_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_posting_rules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "chart_id" UUID NOT NULL,
    "journal_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(180) NOT NULL,
    "event_type" VARCHAR(120) NOT NULL,
    "source_doc_type" VARCHAR(60),
    "criteria_json" JSONB NOT NULL DEFAULT '{}',
    "debit_account_id" UUID NOT NULL,
    "credit_account_id" UUID NOT NULL,
    "memo_template" VARCHAR(300) NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "default_cost_center_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_posting_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_posting_rule_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot_json" JSONB NOT NULL,
    "changed_by_id" UUID,
    "reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounting_posting_rule_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_integrations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "event_type" VARCHAR(120) NOT NULL,
    "aggregate_type" VARCHAR(80) NOT NULL,
    "aggregate_id" VARCHAR(64) NOT NULL,
    "source_doc_type" VARCHAR(60),
    "source_doc_id" UUID,
    "idempotency_key" VARCHAR(180) NOT NULL,
    "rule_id" UUID,
    "entry_id" UUID,
    "status" "AccountingIntegrationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "error_code" VARCHAR(80),
    "error_message" TEXT,
    "last_attempt_at" TIMESTAMPTZ(3),
    "processed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_fiscal_year_closings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "fiscal_year_id" UUID NOT NULL,
    "closing_entry_id" UUID NOT NULL,
    "opening_entry_id" UUID,
    "result_account_id" UUID NOT NULL,
    "equity_account_id" UUID NOT NULL,
    "total_revenue" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_deduction" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_cost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_expense" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_result" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "executed_by_id" UUID,
    "executed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounting_fiscal_year_closings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "accounting_charts_organization_id_company_id_status_idx" ON "accounting_charts"("organization_id", "company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_charts_organization_id_code_key" ON "accounting_charts"("organization_id", "code");

-- CreateIndex
CREATE INDEX "accounting_accounts_organization_id_chart_id_status_idx" ON "accounting_accounts"("organization_id", "chart_id", "status");

-- CreateIndex
CREATE INDEX "accounting_accounts_parent_id_idx" ON "accounting_accounts"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_accounts_chart_id_code_key" ON "accounting_accounts"("chart_id", "code");

-- CreateIndex
CREATE INDEX "accounting_fiscal_years_organization_id_company_id_start_da_idx" ON "accounting_fiscal_years"("organization_id", "company_id", "start_date", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_fiscal_years_organization_id_company_id_code_key" ON "accounting_fiscal_years"("organization_id", "company_id", "code");

-- CreateIndex
CREATE INDEX "accounting_periods_organization_id_company_id_start_date_en_idx" ON "accounting_periods"("organization_id", "company_id", "start_date", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_periods_fiscal_year_id_period_number_key" ON "accounting_periods"("fiscal_year_id", "period_number");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_periods_organization_id_company_id_code_key" ON "accounting_periods"("organization_id", "company_id", "code");

-- CreateIndex
CREATE INDEX "accounting_period_history_period_id_created_at_idx" ON "accounting_period_history"("period_id", "created_at");

-- CreateIndex
CREATE INDEX "accounting_journals_organization_id_company_id_status_idx" ON "accounting_journals"("organization_id", "company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_journals_organization_id_company_id_code_key" ON "accounting_journals"("organization_id", "company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_entries_idempotency_key_key" ON "accounting_entries"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_entries_reverses_entry_id_key" ON "accounting_entries"("reverses_entry_id");

-- CreateIndex
CREATE INDEX "accounting_entries_organization_id_company_id_competence_da_idx" ON "accounting_entries"("organization_id", "company_id", "competence_date");

-- CreateIndex
CREATE INDEX "accounting_entries_organization_id_company_id_status_period_idx" ON "accounting_entries"("organization_id", "company_id", "status", "period_id");

-- CreateIndex
CREATE INDEX "accounting_entries_source_doc_type_source_doc_id_idx" ON "accounting_entries"("source_doc_type", "source_doc_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_entries_organization_id_company_id_number_key" ON "accounting_entries"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "accounting_entry_lines_organization_id_company_id_account_i_idx" ON "accounting_entry_lines"("organization_id", "company_id", "account_id");

-- CreateIndex
CREATE INDEX "accounting_entry_lines_cost_center_id_idx" ON "accounting_entry_lines"("cost_center_id");

-- CreateIndex
CREATE INDEX "accounting_entry_lines_project_id_idx" ON "accounting_entry_lines"("project_id");

-- CreateIndex
CREATE INDEX "accounting_entry_lines_contract_id_idx" ON "accounting_entry_lines"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_entry_lines_entry_id_line_number_key" ON "accounting_entry_lines"("entry_id", "line_number");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_entry_reversals_original_entry_id_key" ON "accounting_entry_reversals"("original_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_entry_reversals_reversal_entry_id_key" ON "accounting_entry_reversals"("reversal_entry_id");

-- CreateIndex
CREATE INDEX "accounting_entry_reversals_organization_id_company_id_idx" ON "accounting_entry_reversals"("organization_id", "company_id");

-- CreateIndex
CREATE INDEX "accounting_account_balances_organization_id_company_id_peri_idx" ON "accounting_account_balances"("organization_id", "company_id", "period_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_account_balances_period_id_account_id_key" ON "accounting_account_balances"("period_id", "account_id");

-- CreateIndex
CREATE INDEX "accounting_posting_rules_organization_id_company_id_event_t_idx" ON "accounting_posting_rules"("organization_id", "company_id", "event_type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_posting_rules_organization_id_company_id_code_key" ON "accounting_posting_rules"("organization_id", "company_id", "code");

-- CreateIndex
CREATE INDEX "accounting_posting_rule_history_rule_id_version_idx" ON "accounting_posting_rule_history"("rule_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_integrations_idempotency_key_key" ON "accounting_integrations"("idempotency_key");

-- CreateIndex
CREATE INDEX "accounting_integrations_organization_id_status_created_at_idx" ON "accounting_integrations"("organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "accounting_integrations_event_type_aggregate_id_idx" ON "accounting_integrations"("event_type", "aggregate_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_fiscal_year_closings_fiscal_year_id_key" ON "accounting_fiscal_year_closings"("fiscal_year_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_fiscal_year_closings_closing_entry_id_key" ON "accounting_fiscal_year_closings"("closing_entry_id");

-- CreateIndex
CREATE INDEX "accounting_fiscal_year_closings_organization_id_company_id_idx" ON "accounting_fiscal_year_closings"("organization_id", "company_id");

-- AddForeignKey
ALTER TABLE "accounting_charts" ADD CONSTRAINT "accounting_charts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_charts" ADD CONSTRAINT "accounting_charts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_accounts" ADD CONSTRAINT "accounting_accounts_chart_id_fkey" FOREIGN KEY ("chart_id") REFERENCES "accounting_charts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_accounts" ADD CONSTRAINT "accounting_accounts_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "accounting_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_fiscal_years" ADD CONSTRAINT "accounting_fiscal_years_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_fiscal_years" ADD CONSTRAINT "accounting_fiscal_years_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_fiscal_year_id_fkey" FOREIGN KEY ("fiscal_year_id") REFERENCES "accounting_fiscal_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_period_history" ADD CONSTRAINT "accounting_period_history_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "accounting_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_journals" ADD CONSTRAINT "accounting_journals_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_journals" ADD CONSTRAINT "accounting_journals_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_entries" ADD CONSTRAINT "accounting_entries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_entries" ADD CONSTRAINT "accounting_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_entries" ADD CONSTRAINT "accounting_entries_journal_id_fkey" FOREIGN KEY ("journal_id") REFERENCES "accounting_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_entries" ADD CONSTRAINT "accounting_entries_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "accounting_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_entries" ADD CONSTRAINT "accounting_entries_fiscal_year_id_fkey" FOREIGN KEY ("fiscal_year_id") REFERENCES "accounting_fiscal_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_entry_lines" ADD CONSTRAINT "accounting_entry_lines_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "accounting_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_entry_lines" ADD CONSTRAINT "accounting_entry_lines_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounting_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_entry_reversals" ADD CONSTRAINT "accounting_entry_reversals_original_entry_id_fkey" FOREIGN KEY ("original_entry_id") REFERENCES "accounting_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_entry_reversals" ADD CONSTRAINT "accounting_entry_reversals_reversal_entry_id_fkey" FOREIGN KEY ("reversal_entry_id") REFERENCES "accounting_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_account_balances" ADD CONSTRAINT "accounting_account_balances_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "accounting_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_account_balances" ADD CONSTRAINT "accounting_account_balances_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounting_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_rules" ADD CONSTRAINT "accounting_posting_rules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_rules" ADD CONSTRAINT "accounting_posting_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_rules" ADD CONSTRAINT "accounting_posting_rules_chart_id_fkey" FOREIGN KEY ("chart_id") REFERENCES "accounting_charts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_rules" ADD CONSTRAINT "accounting_posting_rules_journal_id_fkey" FOREIGN KEY ("journal_id") REFERENCES "accounting_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_rules" ADD CONSTRAINT "accounting_posting_rules_debit_account_id_fkey" FOREIGN KEY ("debit_account_id") REFERENCES "accounting_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_rules" ADD CONSTRAINT "accounting_posting_rules_credit_account_id_fkey" FOREIGN KEY ("credit_account_id") REFERENCES "accounting_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_rule_history" ADD CONSTRAINT "accounting_posting_rule_history_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "accounting_posting_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_integrations" ADD CONSTRAINT "accounting_integrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_integrations" ADD CONSTRAINT "accounting_integrations_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "accounting_posting_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_integrations" ADD CONSTRAINT "accounting_integrations_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "accounting_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_fiscal_year_closings" ADD CONSTRAINT "accounting_fiscal_year_closings_fiscal_year_id_fkey" FOREIGN KEY ("fiscal_year_id") REFERENCES "accounting_fiscal_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_fiscal_year_closings" ADD CONSTRAINT "accounting_fiscal_year_closings_closing_entry_id_fkey" FOREIGN KEY ("closing_entry_id") REFERENCES "accounting_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

