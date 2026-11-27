-- CreateEnum
CREATE TYPE "FinanceAccountType" AS ENUM ('BANK', 'CASH', 'WALLET', 'OTHER');

-- CreateEnum
CREATE TYPE "PayableStatus" AS ENUM ('OPEN', 'PARTIAL', 'OVERDUE', 'SETTLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReceivableStatus" AS ENUM ('OPEN', 'PARTIAL', 'OVERDUE', 'SETTLED', 'CANCELLED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "SettlementKind" AS ENUM ('PAYMENT', 'RECEIPT', 'ADVANCE_PAYMENT', 'ADVANCE_RECEIPT', 'REVERSAL');

-- CreateEnum
CREATE TYPE "FinanceMovementType" AS ENUM ('IN', 'OUT', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT', 'REVERSAL');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('OPEN', 'MATCHED', 'IGNORED');

-- CreateTable
CREATE TABLE "finance_accounts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "branch_id" UUID,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "type" "FinanceAccountType" NOT NULL,
    "institution" VARCHAR(160),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "opening_balance" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "current_balance" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "finance_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "finance_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_centers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cost_centers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payables" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "partner_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "installment" INTEGER NOT NULL DEFAULT 1,
    "installment_count" INTEGER NOT NULL DEFAULT 1,
    "status" "PayableStatus" NOT NULL DEFAULT 'OPEN',
    "issue_date" DATE NOT NULL,
    "competence_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "original_amount" DECIMAL(18,4) NOT NULL,
    "open_amount" DECIMAL(18,4) NOT NULL,
    "paid_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "interest_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "fine_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "category_id" UUID,
    "cost_center_id" UUID,
    "source_doc_type" VARCHAR(40) NOT NULL,
    "source_doc_id" UUID NOT NULL,
    "purchase_order_id" UUID,
    "goods_receipt_id" UUID,
    "notes" TEXT,
    "recognition_key" VARCHAR(180) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payable_history" (
    "id" UUID NOT NULL,
    "payable_id" UUID NOT NULL,
    "from_status" "PayableStatus",
    "to_status" "PayableStatus" NOT NULL,
    "reason" VARCHAR(255),
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payable_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receivables" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "partner_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "installment" INTEGER NOT NULL DEFAULT 1,
    "installment_count" INTEGER NOT NULL DEFAULT 1,
    "status" "ReceivableStatus" NOT NULL DEFAULT 'OPEN',
    "issue_date" DATE NOT NULL,
    "competence_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "original_amount" DECIMAL(18,4) NOT NULL,
    "open_amount" DECIMAL(18,4) NOT NULL,
    "received_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "interest_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "fine_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "category_id" UUID,
    "cost_center_id" UUID,
    "source_doc_type" VARCHAR(40) NOT NULL,
    "source_doc_id" UUID NOT NULL,
    "sales_order_id" UUID,
    "shipment_id" UUID,
    "notes" TEXT,
    "recognition_key" VARCHAR(180) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "receivables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receivable_history" (
    "id" UUID NOT NULL,
    "receivable_id" UUID NOT NULL,
    "from_status" "ReceivableStatus",
    "to_status" "ReceivableStatus" NOT NULL,
    "reason" VARCHAR(255),
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receivable_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_settlements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "kind" "SettlementKind" NOT NULL,
    "finance_account_id" UUID NOT NULL,
    "partner_id" UUID,
    "posted_at" TIMESTAMPTZ(3) NOT NULL,
    "total_amount" DECIMAL(18,4) NOT NULL,
    "allocated_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "unallocated_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "interest_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "fine_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "fee_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "reverses_id" UUID,
    "idempotency_key" VARCHAR(180),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlement_allocations" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "payable_id" UUID,
    "receivable_id" UUID,
    "amount" DECIMAL(18,4) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settlement_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_movements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "finance_account_id" UUID NOT NULL,
    "type" "FinanceMovementType" NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "resulting_balance" DECIMAL(18,4) NOT NULL,
    "posted_at" TIMESTAMPTZ(3) NOT NULL,
    "source_doc_type" VARCHAR(40),
    "source_doc_id" UUID,
    "settlement_id" UUID,
    "transfer_id" UUID,
    "description" VARCHAR(255),
    "actor_user_id" UUID,
    "idempotency_key" VARCHAR(180),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_transfers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "from_account_id" UUID NOT NULL,
    "to_account_id" UUID NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "posted_at" TIMESTAMPTZ(3) NOT NULL,
    "notes" TEXT,
    "idempotency_key" VARCHAR(180),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_statement_lines" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "finance_account_id" UUID NOT NULL,
    "posted_at" TIMESTAMPTZ(3) NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "description" VARCHAR(255),
    "external_ref" VARCHAR(120),
    "status" "ReconciliationStatus" NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_statement_matches" (
    "id" UUID NOT NULL,
    "bank_statement_line_id" UUID NOT NULL,
    "finance_movement_id" UUID NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_statement_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "event_type" VARCHAR(120) NOT NULL,
    "aggregate_type" VARCHAR(80) NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "idempotency_key" VARCHAR(180) NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "finance_accounts_organization_id_type_status_idx" ON "finance_accounts"("organization_id", "type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "finance_accounts_organization_id_code_key" ON "finance_accounts"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "finance_categories_organization_id_code_key" ON "finance_categories"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "cost_centers_organization_id_code_key" ON "cost_centers"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "payables_recognition_key_key" ON "payables"("recognition_key");

-- CreateIndex
CREATE INDEX "payables_organization_id_status_due_date_idx" ON "payables"("organization_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "payables_partner_id_idx" ON "payables"("partner_id");

-- CreateIndex
CREATE INDEX "payables_source_doc_type_source_doc_id_idx" ON "payables"("source_doc_type", "source_doc_id");

-- CreateIndex
CREATE UNIQUE INDEX "payables_organization_id_company_id_number_key" ON "payables"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "payable_history_payable_id_created_at_idx" ON "payable_history"("payable_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "receivables_recognition_key_key" ON "receivables"("recognition_key");

-- CreateIndex
CREATE INDEX "receivables_organization_id_status_due_date_idx" ON "receivables"("organization_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "receivables_partner_id_idx" ON "receivables"("partner_id");

-- CreateIndex
CREATE INDEX "receivables_source_doc_type_source_doc_id_idx" ON "receivables"("source_doc_type", "source_doc_id");

-- CreateIndex
CREATE UNIQUE INDEX "receivables_organization_id_company_id_number_key" ON "receivables"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "receivable_history_receivable_id_created_at_idx" ON "receivable_history"("receivable_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "finance_settlements_idempotency_key_key" ON "finance_settlements"("idempotency_key");

-- CreateIndex
CREATE INDEX "finance_settlements_organization_id_kind_posted_at_idx" ON "finance_settlements"("organization_id", "kind", "posted_at");

-- CreateIndex
CREATE UNIQUE INDEX "finance_settlements_organization_id_company_id_number_key" ON "finance_settlements"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "settlement_allocations_settlement_id_idx" ON "settlement_allocations"("settlement_id");

-- CreateIndex
CREATE INDEX "settlement_allocations_payable_id_idx" ON "settlement_allocations"("payable_id");

-- CreateIndex
CREATE INDEX "settlement_allocations_receivable_id_idx" ON "settlement_allocations"("receivable_id");

-- CreateIndex
CREATE UNIQUE INDEX "finance_movements_idempotency_key_key" ON "finance_movements"("idempotency_key");

-- CreateIndex
CREATE INDEX "finance_movements_finance_account_id_posted_at_idx" ON "finance_movements"("finance_account_id", "posted_at");

-- CreateIndex
CREATE INDEX "finance_movements_organization_id_posted_at_idx" ON "finance_movements"("organization_id", "posted_at");

-- CreateIndex
CREATE UNIQUE INDEX "finance_transfers_idempotency_key_key" ON "finance_transfers"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "finance_transfers_organization_id_company_id_number_key" ON "finance_transfers"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "bank_statement_lines_organization_id_status_posted_at_idx" ON "bank_statement_lines"("organization_id", "status", "posted_at");

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_matches_bank_statement_line_id_finance_movem_key" ON "bank_statement_matches"("bank_statement_line_id", "finance_movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "processed_events_idempotency_key_key" ON "processed_events"("idempotency_key");

-- CreateIndex
CREATE INDEX "processed_events_event_type_aggregate_id_idx" ON "processed_events"("event_type", "aggregate_id");

-- AddForeignKey
ALTER TABLE "finance_accounts" ADD CONSTRAINT "finance_accounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_categories" ADD CONSTRAINT "finance_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_centers" ADD CONSTRAINT "cost_centers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payables" ADD CONSTRAINT "payables_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payables" ADD CONSTRAINT "payables_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "business_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payables" ADD CONSTRAINT "payables_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "finance_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payables" ADD CONSTRAINT "payables_cost_center_id_fkey" FOREIGN KEY ("cost_center_id") REFERENCES "cost_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payable_history" ADD CONSTRAINT "payable_history_payable_id_fkey" FOREIGN KEY ("payable_id") REFERENCES "payables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivables" ADD CONSTRAINT "receivables_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivables" ADD CONSTRAINT "receivables_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "business_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivables" ADD CONSTRAINT "receivables_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "finance_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivables" ADD CONSTRAINT "receivables_cost_center_id_fkey" FOREIGN KEY ("cost_center_id") REFERENCES "cost_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivable_history" ADD CONSTRAINT "receivable_history_receivable_id_fkey" FOREIGN KEY ("receivable_id") REFERENCES "receivables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_settlements" ADD CONSTRAINT "finance_settlements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_settlements" ADD CONSTRAINT "finance_settlements_finance_account_id_fkey" FOREIGN KEY ("finance_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_settlements" ADD CONSTRAINT "finance_settlements_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "finance_settlements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_allocations" ADD CONSTRAINT "settlement_allocations_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "finance_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_allocations" ADD CONSTRAINT "settlement_allocations_payable_id_fkey" FOREIGN KEY ("payable_id") REFERENCES "payables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_allocations" ADD CONSTRAINT "settlement_allocations_receivable_id_fkey" FOREIGN KEY ("receivable_id") REFERENCES "receivables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_movements" ADD CONSTRAINT "finance_movements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_movements" ADD CONSTRAINT "finance_movements_finance_account_id_fkey" FOREIGN KEY ("finance_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_movements" ADD CONSTRAINT "finance_movements_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "finance_settlements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_movements" ADD CONSTRAINT "finance_movements_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "finance_transfers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_transfers" ADD CONSTRAINT "finance_transfers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_transfers" ADD CONSTRAINT "finance_transfers_from_account_id_fkey" FOREIGN KEY ("from_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_transfers" ADD CONSTRAINT "finance_transfers_to_account_id_fkey" FOREIGN KEY ("to_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_finance_account_id_fkey" FOREIGN KEY ("finance_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_matches" ADD CONSTRAINT "bank_statement_matches_bank_statement_line_id_fkey" FOREIGN KEY ("bank_statement_line_id") REFERENCES "bank_statement_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_matches" ADD CONSTRAINT "bank_statement_matches_finance_movement_id_fkey" FOREIGN KEY ("finance_movement_id") REFERENCES "finance_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processed_events" ADD CONSTRAINT "processed_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

