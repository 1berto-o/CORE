-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "BomStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'OBSOLETE', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "ProductionOrderStatus" AS ENUM ('DRAFT', 'PLANNED', 'RELEASED', 'IN_PROGRESS', 'PAUSED', 'COMPLETED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "MrpSuggestionKind" AS ENUM ('PRODUCE', 'PURCHASE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "MrpSuggestionStatus" AS ENUM ('OPEN', 'APPROVED', 'REJECTED', 'CONVERTED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum (Postgres enum type is "StockMovementType")
ALTER TYPE "StockMovementType" ADD VALUE IF NOT EXISTS 'ISSUE';
ALTER TYPE "StockMovementType" ADD VALUE IF NOT EXISTS 'PRODUCTION';
ALTER TYPE "StockMovementType" ADD VALUE IF NOT EXISTS 'SCRAP';

-- CreateTable
CREATE TABLE IF NOT EXISTS "work_centers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "capacity_per_hour" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "cost_per_hour" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "calendar_json" JSONB NOT NULL DEFAULT '{}',
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "work_centers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "work_center_downtimes" (
    "id" UUID NOT NULL,
    "work_center_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" VARCHAR(255),
    "kind" VARCHAR(40) NOT NULL DEFAULT 'MAINTENANCE',

    CONSTRAINT "work_center_downtimes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "production_resources" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "work_center_id" UUID,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "kind" VARCHAR(40) NOT NULL DEFAULT 'MACHINE',
    "cost_per_hour" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "production_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "bom_headers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "catalog_item_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "revision" VARCHAR(16) NOT NULL DEFAULT 'A',
    "status" "BomStatus" NOT NULL DEFAULT 'DRAFT',
    "valid_from" DATE,
    "valid_to" DATE,
    "scrap_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bom_headers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "bom_items" (
    "id" UUID NOT NULL,
    "bom_header_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "component_item_id" UUID NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "unit_code" VARCHAR(16) NOT NULL,
    "scrap_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "is_phantom" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(255),

    CONSTRAINT "bom_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "bom_history" (
    "id" UUID NOT NULL,
    "bom_header_id" UUID NOT NULL,
    "from_status" "BomStatus",
    "to_status" "BomStatus" NOT NULL,
    "reason" VARCHAR(255),
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bom_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "routing_headers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "catalog_item_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routing_headers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "routing_operations" (
    "id" UUID NOT NULL,
    "routing_header_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "work_center_id" UUID,
    "setup_minutes" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "run_minutes_per_unit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "wait_minutes" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "instructions" TEXT,

    CONSTRAINT "routing_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "production_orders" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "catalog_item_id" UUID NOT NULL,
    "warehouse_id" UUID,
    "location_id" UUID,
    "bom_header_id" UUID,
    "routing_header_id" UUID,
    "status" "ProductionOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "priority" VARCHAR(16) NOT NULL DEFAULT 'NORMAL',
    "qty_planned" DECIMAL(18,4) NOT NULL,
    "qty_produced" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_rejected" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "unit_code" VARCHAR(16) NOT NULL,
    "planned_start" TIMESTAMPTZ(3),
    "planned_end" TIMESTAMPTZ(3),
    "actual_start" TIMESTAMPTZ(3),
    "actual_end" TIMESTAMPTZ(3),
    "demand_source_type" VARCHAR(40),
    "demand_source_id" UUID,
    "sales_order_id" UUID,
    "bom_snapshot" JSONB NOT NULL DEFAULT '{}',
    "routing_snapshot" JSONB NOT NULL DEFAULT '{}',
    "planned_cost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "actual_cost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "idempotency_key" VARCHAR(180),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "production_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "production_order_history" (
    "id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "from_status" "ProductionOrderStatus",
    "to_status" "ProductionOrderStatus" NOT NULL,
    "reason" VARCHAR(255),
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_order_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "production_order_operations" (
    "id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "work_center_id" UUID,
    "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "setup_minutes" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "run_minutes_per_unit" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_completed" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "production_order_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "production_reports" (
    "id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "operation_id" UUID,
    "reported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "qty_good" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_rejected" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "setup_minutes" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "run_minutes" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "operator_name" VARCHAR(120),
    "resource_code" VARCHAR(64),
    "scrap_reason" VARCHAR(255),
    "notes" TEXT,
    "actor_user_id" UUID,
    "reversed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "production_material_issues" (
    "id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "catalog_item_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_cost" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "kind" VARCHAR(24) NOT NULL DEFAULT 'ISSUE',
    "stock_movement_id" UUID,
    "notes" VARCHAR(255),
    "actor_user_id" UUID,
    "idempotency_key" VARCHAR(180),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_material_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "mrp_runs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "warehouse_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "horizon_start" DATE NOT NULL,
    "horizon_end" DATE NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
    "stale" BOOLEAN NOT NULL DEFAULT false,
    "parameters" JSONB NOT NULL DEFAULT '{}',
    "summary" JSONB NOT NULL DEFAULT '{}',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mrp_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "mrp_requirements" (
    "id" UUID NOT NULL,
    "mrp_run_id" UUID NOT NULL,
    "catalog_item_id" UUID NOT NULL,
    "item_code" VARCHAR(64) NOT NULL,
    "item_name" VARCHAR(255) NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 0,
    "qty_gross" DECIMAL(18,4) NOT NULL,
    "qty_on_hand" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_reserved" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_on_order" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_in_production" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_net" DECIMAL(18,4) NOT NULL,
    "qty_suggested" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "required_date" DATE NOT NULL,
    "demand_source" VARCHAR(255),

    CONSTRAINT "mrp_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "mrp_suggestions" (
    "id" UUID NOT NULL,
    "mrp_run_id" UUID NOT NULL,
    "kind" "MrpSuggestionKind" NOT NULL,
    "status" "MrpSuggestionStatus" NOT NULL DEFAULT 'OPEN',
    "catalog_item_id" UUID NOT NULL,
    "item_code" VARCHAR(64) NOT NULL,
    "item_name" VARCHAR(255) NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "required_date" DATE NOT NULL,
    "lead_time_days" INTEGER NOT NULL DEFAULT 0,
    "converted_doc_type" VARCHAR(40),
    "converted_doc_id" UUID,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mrp_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "work_centers_organization_id_code_key" ON "work_centers"("organization_id", "code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "work_center_downtimes_work_center_id_starts_at_idx" ON "work_center_downtimes"("work_center_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "production_resources_organization_id_code_key" ON "production_resources"("organization_id", "code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "bom_headers_organization_id_catalog_item_id_status_idx" ON "bom_headers"("organization_id", "catalog_item_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "bom_headers_organization_id_company_id_code_version_key" ON "bom_headers"("organization_id", "company_id", "code", "version");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "bom_items_component_item_id_idx" ON "bom_items"("component_item_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "bom_items_bom_header_id_line_number_key" ON "bom_items"("bom_header_id", "line_number");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "bom_history_bom_header_id_created_at_idx" ON "bom_history"("bom_header_id", "created_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "routing_headers_organization_id_catalog_item_id_idx" ON "routing_headers"("organization_id", "catalog_item_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "routing_headers_organization_id_company_id_code_version_key" ON "routing_headers"("organization_id", "company_id", "code", "version");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "routing_operations_routing_header_id_sequence_key" ON "routing_operations"("routing_header_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "production_orders_idempotency_key_key" ON "production_orders"("idempotency_key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "production_orders_organization_id_status_idx" ON "production_orders"("organization_id", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "production_orders_catalog_item_id_idx" ON "production_orders"("catalog_item_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "production_orders_organization_id_company_id_number_key" ON "production_orders"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "production_order_history_production_order_id_created_at_idx" ON "production_order_history"("production_order_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "production_order_operations_production_order_id_sequence_key" ON "production_order_operations"("production_order_id", "sequence");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "production_reports_production_order_id_reported_at_idx" ON "production_reports"("production_order_id", "reported_at");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "production_material_issues_idempotency_key_key" ON "production_material_issues"("idempotency_key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "production_material_issues_production_order_id_idx" ON "production_material_issues"("production_order_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "mrp_runs_organization_id_created_at_idx" ON "mrp_runs"("organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "mrp_runs_organization_id_company_id_number_key" ON "mrp_runs"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "mrp_requirements_mrp_run_id_catalog_item_id_idx" ON "mrp_requirements"("mrp_run_id", "catalog_item_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "mrp_suggestions_mrp_run_id_status_idx" ON "mrp_suggestions"("mrp_run_id", "status");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "work_centers" ADD CONSTRAINT "work_centers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "work_center_downtimes" ADD CONSTRAINT "work_center_downtimes_work_center_id_fkey" FOREIGN KEY ("work_center_id") REFERENCES "work_centers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_resources" ADD CONSTRAINT "production_resources_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_resources" ADD CONSTRAINT "production_resources_work_center_id_fkey" FOREIGN KEY ("work_center_id") REFERENCES "work_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "bom_headers" ADD CONSTRAINT "bom_headers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "bom_items" ADD CONSTRAINT "bom_items_bom_header_id_fkey" FOREIGN KEY ("bom_header_id") REFERENCES "bom_headers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "bom_history" ADD CONSTRAINT "bom_history_bom_header_id_fkey" FOREIGN KEY ("bom_header_id") REFERENCES "bom_headers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "routing_headers" ADD CONSTRAINT "routing_headers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_routing_header_id_fkey" FOREIGN KEY ("routing_header_id") REFERENCES "routing_headers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_work_center_id_fkey" FOREIGN KEY ("work_center_id") REFERENCES "work_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_bom_header_id_fkey" FOREIGN KEY ("bom_header_id") REFERENCES "bom_headers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_routing_header_id_fkey" FOREIGN KEY ("routing_header_id") REFERENCES "routing_headers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_order_history" ADD CONSTRAINT "production_order_history_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_order_operations" ADD CONSTRAINT "production_order_operations_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_reports" ADD CONSTRAINT "production_reports_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_reports" ADD CONSTRAINT "production_reports_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "production_order_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "production_material_issues" ADD CONSTRAINT "production_material_issues_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "mrp_runs" ADD CONSTRAINT "mrp_runs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "mrp_requirements" ADD CONSTRAINT "mrp_requirements_mrp_run_id_fkey" FOREIGN KEY ("mrp_run_id") REFERENCES "mrp_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "mrp_suggestions" ADD CONSTRAINT "mrp_suggestions_mrp_run_id_fkey" FOREIGN KEY ("mrp_run_id") REFERENCES "mrp_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

