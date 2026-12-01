-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'PLANNING', 'APPROVED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProjectPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ProjectWbsNodeType" AS ENUM ('PHASE', 'WORK_PACKAGE', 'DELIVERABLE');

-- CreateEnum
CREATE TYPE "ProjectTaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProjectTaskDependencyType" AS ENUM ('FS', 'SS', 'FF', 'SF');

-- CreateEnum
CREATE TYPE "ProjectTimesheetStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ProjectRiskStatus" AS ENUM ('OPEN', 'MITIGATING', 'CLOSED', 'ACCEPTED');

-- CreateEnum
CREATE TYPE "ProjectIssueStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ProjectChangeStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'IMPLEMENTED');

-- CreateEnum
CREATE TYPE "ContractType" AS ENUM ('CUSTOMER', 'SUPPLIER', 'SERVICE', 'SUPPLY', 'INTERNAL', 'OTHER');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'ACTIVE', 'SUSPENDED', 'EXPIRED', 'TERMINATED', 'CANCELLED', 'RENEWED');

-- CreateEnum
CREATE TYPE "ContractPartyRole" AS ENUM ('CUSTOMER', 'SUPPLIER', 'INTERNAL', 'WITNESS', 'OTHER');

-- CreateEnum
CREATE TYPE "ContractObligationStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'FULFILLED', 'OVERDUE', 'WAIVED', 'BREACHED');

-- CreateEnum
CREATE TYPE "ContractAmendmentStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'APPLIED');

-- CreateTable
CREATE TABLE "project_portfolios" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "owner_user_id" UUID,
    "sponsor_user_id" UUID,
    "priority" "ProjectPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "budget_amount" DECIMAL(18,4),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "project_portfolios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_programs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "portfolio_id" UUID,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "owner_user_id" UUID,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "project_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "objectives" TEXT,
    "portfolio_id" UUID,
    "program_id" UUID,
    "partner_id" UUID,
    "owner_user_id" UUID,
    "sponsor_user_id" UUID,
    "priority" "ProjectPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
    "planned_start_date" DATE,
    "planned_end_date" DATE,
    "actual_start_date" DATE,
    "actual_end_date" DATE,
    "percent_complete" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "budget_amount" DECIMAL(18,4),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "cost_center_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_status_history" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "from_status" "ProjectStatus",
    "to_status" "ProjectStatus" NOT NULL,
    "reason" TEXT,
    "changed_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_wbs_nodes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "parent_id" UUID,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "node_type" "ProjectWbsNodeType" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "owner_user_id" UUID,
    "planned_start_date" DATE,
    "planned_end_date" DATE,
    "effort_hours" DECIMAL(12,2),
    "completion_criteria" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_wbs_nodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_tasks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "wbs_node_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "assignee_user_id" UUID,
    "priority" "ProjectPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "ProjectTaskStatus" NOT NULL DEFAULT 'TODO',
    "planned_start_date" DATE,
    "planned_end_date" DATE,
    "actual_start_date" DATE,
    "actual_end_date" DATE,
    "estimate_hours" DECIMAL(12,2),
    "actual_hours" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "percent_complete" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_task_dependencies" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "predecessor_id" UUID NOT NULL,
    "successor_id" UUID NOT NULL,
    "dependency_type" "ProjectTaskDependencyType" NOT NULL DEFAULT 'FS',
    "lag_days" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_task_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_milestones" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "owner_user_id" UUID,
    "planned_date" DATE NOT NULL,
    "actual_date" DATE,
    "reached" BOOLEAN NOT NULL DEFAULT false,
    "acceptance_criteria" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_deliverables" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "wbs_node_id" UUID,
    "name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "owner_user_id" UUID,
    "due_date" DATE,
    "completed_at" TIMESTAMPTZ(3),
    "acceptance_criteria" TEXT,
    "status" VARCHAR(40) NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_deliverables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_resource_allocations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_name" VARCHAR(120),
    "planned_hours" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "allocated_hours" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "start_date" DATE,
    "end_date" DATE,
    "hourly_cost" DECIMAL(18,4),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_resource_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_timesheets" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_id" UUID,
    "user_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "hours" DECIMAL(8,2) NOT NULL,
    "description" TEXT,
    "activity_type" VARCHAR(80),
    "status" "ProjectTimesheetStatus" NOT NULL DEFAULT 'DRAFT',
    "submitted_at" TIMESTAMPTZ(3),
    "approved_at" TIMESTAMPTZ(3),
    "approved_by_id" UUID,
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_timesheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_budgets" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" VARCHAR(120) NOT NULL,
    "total_planned" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_budget_lines" (
    "id" UUID NOT NULL,
    "budget_id" UUID NOT NULL,
    "category" VARCHAR(120) NOT NULL,
    "cost_center_id" UUID,
    "planned_amount" DECIMAL(18,4) NOT NULL,
    "actual_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "notes" TEXT,

    CONSTRAINT "project_budget_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_budget_revisions" (
    "id" UUID NOT NULL,
    "budget_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "previous_total" DECIMAL(18,4) NOT NULL,
    "new_total" DECIMAL(18,4) NOT NULL,
    "revised_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_budget_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_risks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "probability" INTEGER NOT NULL DEFAULT 1,
    "impact" INTEGER NOT NULL DEFAULT 1,
    "severity" INTEGER NOT NULL DEFAULT 1,
    "mitigation" TEXT,
    "owner_user_id" UUID,
    "status" "ProjectRiskStatus" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_risks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_issues" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "owner_user_id" UUID,
    "status" "ProjectIssueStatus" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_change_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "justification" TEXT NOT NULL,
    "impact_scope" TEXT,
    "impact_schedule" TEXT,
    "impact_budget" DECIMAL(18,4),
    "status" "ProjectChangeStatus" NOT NULL DEFAULT 'DRAFT',
    "requested_by_id" UUID,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contracts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "contract_type" "ContractType" NOT NULL,
    "status" "ContractStatus" NOT NULL DEFAULT 'DRAFT',
    "owner_user_id" UUID,
    "primary_partner_id" UUID,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "total_value" DECIMAL(18,4),
    "payment_term_id" UUID,
    "cost_center_id" UUID,
    "start_date" DATE,
    "end_date" DATE,
    "notice_days" INTEGER NOT NULL DEFAULT 30,
    "auto_renew" BOOLEAN NOT NULL DEFAULT false,
    "renewal_period_months" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "conditions" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_status_history" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "from_status" "ContractStatus",
    "to_status" "ContractStatus" NOT NULL,
    "reason" TEXT,
    "changed_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_parties" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "role" "ContractPartyRole" NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_parties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_obligations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "responsible_party_role" "ContractPartyRole",
    "internal_owner_user_id" UUID,
    "due_date" DATE,
    "frequency" VARCHAR(40),
    "acceptance_criteria" TEXT,
    "evidence_notes" TEXT,
    "status" "ContractObligationStatus" NOT NULL DEFAULT 'PENDING',
    "project_deliverable_id" UUID,
    "fulfilled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_obligations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "stored_file_id" UUID NOT NULL,
    "doc_type" VARCHAR(80) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "uploaded_by_id" UUID,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_amendments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "amendment_type" VARCHAR(80) NOT NULL,
    "justification" TEXT NOT NULL,
    "value_delta" DECIMAL(18,4),
    "new_end_date" DATE,
    "scope_changes" TEXT,
    "status" "ContractAmendmentStatus" NOT NULL DEFAULT 'DRAFT',
    "document_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_amendments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_milestones" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "due_date" DATE,
    "amount" DECIMAL(18,4),
    "reached" BOOLEAN NOT NULL DEFAULT false,
    "project_milestone_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_payment_schedules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "description" VARCHAR(255),
    "due_date" DATE,
    "amount" DECIMAL(18,4) NOT NULL,
    "direction" VARCHAR(20) NOT NULL DEFAULT 'RECEIVABLE',
    "status" VARCHAR(40) NOT NULL DEFAULT 'PLANNED',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_payment_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_renewals" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "previous_end_date" DATE NOT NULL,
    "new_end_date" DATE NOT NULL,
    "renewed_by_id" UUID,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_renewals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_contract_links" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "linkType" VARCHAR(40) NOT NULL DEFAULT 'RELATED',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_contract_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_portfolios_organization_id_status_idx" ON "project_portfolios"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_portfolios_organization_id_code_key" ON "project_portfolios"("organization_id", "code");

-- CreateIndex
CREATE INDEX "project_programs_organization_id_status_idx" ON "project_programs"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_programs_organization_id_code_key" ON "project_programs"("organization_id", "code");

-- CreateIndex
CREATE INDEX "projects_organization_id_status_idx" ON "projects"("organization_id", "status");

-- CreateIndex
CREATE INDEX "projects_organization_id_owner_user_id_idx" ON "projects"("organization_id", "owner_user_id");

-- CreateIndex
CREATE INDEX "projects_planned_end_date_idx" ON "projects"("planned_end_date");

-- CreateIndex
CREATE UNIQUE INDEX "projects_organization_id_company_id_number_key" ON "projects"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "project_status_history_project_id_created_at_idx" ON "project_status_history"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "project_wbs_nodes_project_id_parent_id_idx" ON "project_wbs_nodes"("project_id", "parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_wbs_nodes_project_id_code_key" ON "project_wbs_nodes"("project_id", "code");

-- CreateIndex
CREATE INDEX "project_tasks_project_id_status_idx" ON "project_tasks"("project_id", "status");

-- CreateIndex
CREATE INDEX "project_tasks_assignee_user_id_idx" ON "project_tasks"("assignee_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_tasks_organization_id_company_id_number_key" ON "project_tasks"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "project_task_dependencies_project_id_idx" ON "project_task_dependencies"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_task_dependencies_predecessor_id_successor_id_key" ON "project_task_dependencies"("predecessor_id", "successor_id");

-- CreateIndex
CREATE INDEX "project_milestones_project_id_planned_date_idx" ON "project_milestones"("project_id", "planned_date");

-- CreateIndex
CREATE INDEX "project_deliverables_project_id_status_idx" ON "project_deliverables"("project_id", "status");

-- CreateIndex
CREATE INDEX "project_resource_allocations_organization_id_user_id_idx" ON "project_resource_allocations"("organization_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_resource_allocations_project_id_user_id_role_name_key" ON "project_resource_allocations"("project_id", "user_id", "role_name");

-- CreateIndex
CREATE INDEX "project_timesheets_organization_id_user_id_work_date_idx" ON "project_timesheets"("organization_id", "user_id", "work_date");

-- CreateIndex
CREATE INDEX "project_timesheets_project_id_status_idx" ON "project_timesheets"("project_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_budgets_project_id_version_key" ON "project_budgets"("project_id", "version");

-- CreateIndex
CREATE INDEX "project_budget_lines_budget_id_idx" ON "project_budget_lines"("budget_id");

-- CreateIndex
CREATE INDEX "project_budget_revisions_budget_id_created_at_idx" ON "project_budget_revisions"("budget_id", "created_at");

-- CreateIndex
CREATE INDEX "project_risks_project_id_status_idx" ON "project_risks"("project_id", "status");

-- CreateIndex
CREATE INDEX "project_issues_project_id_status_idx" ON "project_issues"("project_id", "status");

-- CreateIndex
CREATE INDEX "project_change_requests_project_id_status_idx" ON "project_change_requests"("project_id", "status");

-- CreateIndex
CREATE INDEX "contracts_organization_id_status_idx" ON "contracts"("organization_id", "status");

-- CreateIndex
CREATE INDEX "contracts_end_date_idx" ON "contracts"("end_date");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_organization_id_company_id_number_key" ON "contracts"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "contract_status_history_contract_id_created_at_idx" ON "contract_status_history"("contract_id", "created_at");

-- CreateIndex
CREATE INDEX "contract_parties_organization_id_partner_id_idx" ON "contract_parties"("organization_id", "partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_parties_contract_id_partner_id_role_key" ON "contract_parties"("contract_id", "partner_id", "role");

-- CreateIndex
CREATE INDEX "contract_obligations_contract_id_status_idx" ON "contract_obligations"("contract_id", "status");

-- CreateIndex
CREATE INDEX "contract_obligations_due_date_idx" ON "contract_obligations"("due_date");

-- CreateIndex
CREATE INDEX "contract_documents_contract_id_doc_type_idx" ON "contract_documents"("contract_id", "doc_type");

-- CreateIndex
CREATE INDEX "contract_amendments_contract_id_status_idx" ON "contract_amendments"("contract_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "contract_amendments_contract_id_number_key" ON "contract_amendments"("contract_id", "number");

-- CreateIndex
CREATE INDEX "contract_milestones_contract_id_idx" ON "contract_milestones"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_payment_schedules_contract_id_sequence_key" ON "contract_payment_schedules"("contract_id", "sequence");

-- CreateIndex
CREATE INDEX "contract_renewals_contract_id_created_at_idx" ON "contract_renewals"("contract_id", "created_at");

-- CreateIndex
CREATE INDEX "project_contract_links_organization_id_idx" ON "project_contract_links"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_contract_links_project_id_contract_id_key" ON "project_contract_links"("project_id", "contract_id");

-- AddForeignKey
ALTER TABLE "project_portfolios" ADD CONSTRAINT "project_portfolios_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_programs" ADD CONSTRAINT "project_programs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_programs" ADD CONSTRAINT "project_programs_portfolio_id_fkey" FOREIGN KEY ("portfolio_id") REFERENCES "project_portfolios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_portfolio_id_fkey" FOREIGN KEY ("portfolio_id") REFERENCES "project_portfolios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "project_programs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_status_history" ADD CONSTRAINT "project_status_history_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_wbs_nodes" ADD CONSTRAINT "project_wbs_nodes_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_wbs_nodes" ADD CONSTRAINT "project_wbs_nodes_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "project_wbs_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_wbs_node_id_fkey" FOREIGN KEY ("wbs_node_id") REFERENCES "project_wbs_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_task_dependencies" ADD CONSTRAINT "project_task_dependencies_predecessor_id_fkey" FOREIGN KEY ("predecessor_id") REFERENCES "project_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_task_dependencies" ADD CONSTRAINT "project_task_dependencies_successor_id_fkey" FOREIGN KEY ("successor_id") REFERENCES "project_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_deliverables" ADD CONSTRAINT "project_deliverables_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_deliverables" ADD CONSTRAINT "project_deliverables_wbs_node_id_fkey" FOREIGN KEY ("wbs_node_id") REFERENCES "project_wbs_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_resource_allocations" ADD CONSTRAINT "project_resource_allocations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_timesheets" ADD CONSTRAINT "project_timesheets_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_timesheets" ADD CONSTRAINT "project_timesheets_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_timesheets" ADD CONSTRAINT "project_timesheets_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "project_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_budgets" ADD CONSTRAINT "project_budgets_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_budget_lines" ADD CONSTRAINT "project_budget_lines_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "project_budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_budget_revisions" ADD CONSTRAINT "project_budget_revisions_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "project_budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_risks" ADD CONSTRAINT "project_risks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_issues" ADD CONSTRAINT "project_issues_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_change_requests" ADD CONSTRAINT "project_change_requests_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_status_history" ADD CONSTRAINT "contract_status_history_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_parties" ADD CONSTRAINT "contract_parties_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_parties" ADD CONSTRAINT "contract_parties_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "business_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_obligations" ADD CONSTRAINT "contract_obligations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_obligations" ADD CONSTRAINT "contract_obligations_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_obligations" ADD CONSTRAINT "contract_obligations_project_deliverable_id_fkey" FOREIGN KEY ("project_deliverable_id") REFERENCES "project_deliverables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_documents" ADD CONSTRAINT "contract_documents_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_amendments" ADD CONSTRAINT "contract_amendments_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_milestones" ADD CONSTRAINT "contract_milestones_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_payment_schedules" ADD CONSTRAINT "contract_payment_schedules_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_renewals" ADD CONSTRAINT "contract_renewals_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_contract_links" ADD CONSTRAINT "project_contract_links_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_contract_links" ADD CONSTRAINT "project_contract_links_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

