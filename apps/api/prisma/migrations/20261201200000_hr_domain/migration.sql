-- CreateEnum
CREATE TYPE "HrEmploymentStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "HrEmploymentType" AS ENUM ('CLT', 'CONTRACTOR', 'INTERN', 'TEMPORARY', 'OTHER');

-- CreateEnum
CREATE TYPE "HrMovementType" AS ENUM ('ADMISSION', 'ROLE_CHANGE', 'DEPARTMENT_TRANSFER', 'MANAGER_CHANGE', 'BRANCH_CHANGE', 'COMPENSATION_CHANGE', 'SCHEDULE_CHANGE', 'LEAVE_START', 'LEAVE_RETURN', 'TERMINATION', 'OTHER');

-- CreateEnum
CREATE TYPE "HrLeaveType" AS ENUM ('VACATION', 'SICK', 'PERSONAL', 'MATERNITY', 'PATERNITY', 'UNPAID', 'OTHER');

-- CreateEnum
CREATE TYPE "HrLeaveStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "HrRequisitionStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'OPEN', 'FILLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HrCandidateStatus" AS ENUM ('NEW', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "HrPositionStatus" AS ENUM ('OPEN', 'FILLED', 'FROZEN', 'CLOSED');

-- CreateTable
CREATE TABLE "hr_departments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "branch_id" UUID,
    "parent_id" UUID,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "manager_employee_id" UUID,
    "cost_center_id" UUID,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "hr_departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_job_roles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "department_id" UUID,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "level" INTEGER NOT NULL DEFAULT 1,
    "salary_min" DECIMAL(18,4),
    "salary_max" DECIMAL(18,4),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "hr_job_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_positions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "department_id" UUID,
    "job_role_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "status" "HrPositionStatus" NOT NULL DEFAULT 'OPEN',
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "occupied_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_work_schedules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "weekly_hours" DECIMAL(8,2) NOT NULL DEFAULT 40,
    "work_days" JSONB NOT NULL DEFAULT '[]',
    "start_time" VARCHAR(8),
    "end_time" VARCHAR(8),
    "break_minutes" INTEGER NOT NULL DEFAULT 60,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_work_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_employees" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "full_name" VARCHAR(255) NOT NULL,
    "preferred_name" VARCHAR(120),
    "email" VARCHAR(255),
    "phone" VARCHAR(40),
    "mobile" VARCHAR(40),
    "birth_date" DATE,
    "document_cpf" VARCHAR(32),
    "address_json" JSONB,
    "user_id" UUID,
    "department_id" UUID,
    "job_role_id" UUID,
    "position_id" UUID,
    "manager_id" UUID,
    "cost_center_id" UUID,
    "work_schedule_id" UUID,
    "employment_type" "HrEmploymentType" NOT NULL DEFAULT 'CLT',
    "employment_status" "HrEmploymentStatus" NOT NULL DEFAULT 'DRAFT',
    "hired_at" DATE,
    "terminated_at" DATE,
    "base_salary" DECIMAL(18,4),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "notes" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "hr_employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_employee_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "stored_file_id" UUID NOT NULL,
    "doc_type" VARCHAR(80) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "notes" TEXT,
    "uploaded_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hr_employee_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_employee_movements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "movement_type" "HrMovementType" NOT NULL,
    "effective_date" DATE NOT NULL,
    "reason" TEXT,
    "before_json" JSONB NOT NULL DEFAULT '{}',
    "after_json" JSONB NOT NULL DEFAULT '{}',
    "performed_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hr_employee_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_leave_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type" "HrLeaveType" NOT NULL,
    "status" "HrLeaveStatus" NOT NULL DEFAULT 'DRAFT',
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "reason" TEXT,
    "approver_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_notes" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_competencies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "category" VARCHAR(120),
    "description" TEXT,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_job_role_competencies" (
    "id" UUID NOT NULL,
    "job_role_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "required_level" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "hr_job_role_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_employee_competencies" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "notes" TEXT,
    "assessed_at" TIMESTAMPTZ(3),

    CONSTRAINT "hr_employee_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_competency_assessments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "notes" TEXT,
    "assessed_by_id" UUID,
    "assessed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hr_competency_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_development_plans" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "goals" TEXT,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "due_date" DATE,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_development_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_job_requisitions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "job_role_id" UUID,
    "department_id" UUID,
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "justification" TEXT,
    "status" "HrRequisitionStatus" NOT NULL DEFAULT 'DRAFT',
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_job_requisitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_job_openings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "requisition_id" UUID NOT NULL,
    "position_id" UUID,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "is_open" BOOLEAN NOT NULL DEFAULT true,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(3),

    CONSTRAINT "hr_job_openings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_candidates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "opening_id" UUID,
    "full_name" VARCHAR(255) NOT NULL,
    "email" VARCHAR(255),
    "phone" VARCHAR(40),
    "document_cpf" VARCHAR(32),
    "status" "HrCandidateStatus" NOT NULL DEFAULT 'NEW',
    "notes" TEXT,
    "converted_employee_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_interviews" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "candidate_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL,
    "interviewer_user_id" UUID,
    "score" INTEGER,
    "feedback" TEXT,
    "outcome" VARCHAR(40),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hr_interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_employee_project_allocations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "role_name" VARCHAR(120),
    "allocation_pct" DECIMAL(8,4) NOT NULL DEFAULT 100,
    "planned_hours" DECIMAL(12,2),
    "start_date" DATE,
    "end_date" DATE,
    "notes" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_employee_project_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hr_departments_organization_id_status_idx" ON "hr_departments"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "hr_departments_organization_id_code_key" ON "hr_departments"("organization_id", "code");

-- CreateIndex
CREATE INDEX "hr_job_roles_organization_id_status_idx" ON "hr_job_roles"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "hr_job_roles_organization_id_code_key" ON "hr_job_roles"("organization_id", "code");

-- CreateIndex
CREATE INDEX "hr_positions_organization_id_status_idx" ON "hr_positions"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "hr_positions_organization_id_company_id_code_key" ON "hr_positions"("organization_id", "company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "hr_work_schedules_organization_id_code_key" ON "hr_work_schedules"("organization_id", "code");

-- CreateIndex
CREATE INDEX "hr_employees_organization_id_employment_status_idx" ON "hr_employees"("organization_id", "employment_status");

-- CreateIndex
CREATE INDEX "hr_employees_department_id_idx" ON "hr_employees"("department_id");

-- CreateIndex
CREATE INDEX "hr_employees_manager_id_idx" ON "hr_employees"("manager_id");

-- CreateIndex
CREATE UNIQUE INDEX "hr_employees_organization_id_company_id_number_key" ON "hr_employees"("organization_id", "company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "hr_employees_organization_id_document_cpf_key" ON "hr_employees"("organization_id", "document_cpf");

-- CreateIndex
CREATE INDEX "hr_employee_documents_employee_id_doc_type_idx" ON "hr_employee_documents"("employee_id", "doc_type");

-- CreateIndex
CREATE INDEX "hr_employee_movements_employee_id_effective_date_idx" ON "hr_employee_movements"("employee_id", "effective_date");

-- CreateIndex
CREATE INDEX "hr_leave_requests_employee_id_status_idx" ON "hr_leave_requests"("employee_id", "status");

-- CreateIndex
CREATE INDEX "hr_leave_requests_start_date_end_date_idx" ON "hr_leave_requests"("start_date", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "hr_leave_requests_organization_id_company_id_number_key" ON "hr_leave_requests"("organization_id", "company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "hr_competencies_organization_id_code_key" ON "hr_competencies"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "hr_job_role_competencies_job_role_id_competency_id_key" ON "hr_job_role_competencies"("job_role_id", "competency_id");

-- CreateIndex
CREATE UNIQUE INDEX "hr_employee_competencies_employee_id_competency_id_key" ON "hr_employee_competencies"("employee_id", "competency_id");

-- CreateIndex
CREATE INDEX "hr_competency_assessments_employee_id_assessed_at_idx" ON "hr_competency_assessments"("employee_id", "assessed_at");

-- CreateIndex
CREATE INDEX "hr_development_plans_employee_id_status_idx" ON "hr_development_plans"("employee_id", "status");

-- CreateIndex
CREATE INDEX "hr_job_requisitions_organization_id_status_idx" ON "hr_job_requisitions"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "hr_job_requisitions_organization_id_company_id_number_key" ON "hr_job_requisitions"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "hr_job_openings_organization_id_is_open_idx" ON "hr_job_openings"("organization_id", "is_open");

-- CreateIndex
CREATE INDEX "hr_candidates_organization_id_status_idx" ON "hr_candidates"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "hr_candidates_organization_id_company_id_number_key" ON "hr_candidates"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "hr_interviews_candidate_id_scheduled_at_idx" ON "hr_interviews"("candidate_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "hr_employee_project_allocations_employee_id_start_date_end__idx" ON "hr_employee_project_allocations"("employee_id", "start_date", "end_date");

-- CreateIndex
CREATE INDEX "hr_employee_project_allocations_project_id_idx" ON "hr_employee_project_allocations"("project_id");

-- CreateIndex
CREATE INDEX "hr_employee_project_allocations_organization_id_idx" ON "hr_employee_project_allocations"("organization_id");

-- AddForeignKey
ALTER TABLE "hr_departments" ADD CONSTRAINT "hr_departments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_departments" ADD CONSTRAINT "hr_departments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "hr_departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_job_roles" ADD CONSTRAINT "hr_job_roles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_job_roles" ADD CONSTRAINT "hr_job_roles_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "hr_departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_positions" ADD CONSTRAINT "hr_positions_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "hr_departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_positions" ADD CONSTRAINT "hr_positions_job_role_id_fkey" FOREIGN KEY ("job_role_id") REFERENCES "hr_job_roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_work_schedules" ADD CONSTRAINT "hr_work_schedules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employees" ADD CONSTRAINT "hr_employees_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employees" ADD CONSTRAINT "hr_employees_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "hr_departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employees" ADD CONSTRAINT "hr_employees_job_role_id_fkey" FOREIGN KEY ("job_role_id") REFERENCES "hr_job_roles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employees" ADD CONSTRAINT "hr_employees_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "hr_positions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employees" ADD CONSTRAINT "hr_employees_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "hr_employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employees" ADD CONSTRAINT "hr_employees_work_schedule_id_fkey" FOREIGN KEY ("work_schedule_id") REFERENCES "hr_work_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employee_documents" ADD CONSTRAINT "hr_employee_documents_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "hr_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employee_movements" ADD CONSTRAINT "hr_employee_movements_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "hr_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "hr_employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_competencies" ADD CONSTRAINT "hr_competencies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_job_role_competencies" ADD CONSTRAINT "hr_job_role_competencies_job_role_id_fkey" FOREIGN KEY ("job_role_id") REFERENCES "hr_job_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_job_role_competencies" ADD CONSTRAINT "hr_job_role_competencies_competency_id_fkey" FOREIGN KEY ("competency_id") REFERENCES "hr_competencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employee_competencies" ADD CONSTRAINT "hr_employee_competencies_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "hr_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employee_competencies" ADD CONSTRAINT "hr_employee_competencies_competency_id_fkey" FOREIGN KEY ("competency_id") REFERENCES "hr_competencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_competency_assessments" ADD CONSTRAINT "hr_competency_assessments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "hr_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_competency_assessments" ADD CONSTRAINT "hr_competency_assessments_competency_id_fkey" FOREIGN KEY ("competency_id") REFERENCES "hr_competencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_development_plans" ADD CONSTRAINT "hr_development_plans_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "hr_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_job_requisitions" ADD CONSTRAINT "hr_job_requisitions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_job_requisitions" ADD CONSTRAINT "hr_job_requisitions_job_role_id_fkey" FOREIGN KEY ("job_role_id") REFERENCES "hr_job_roles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_job_openings" ADD CONSTRAINT "hr_job_openings_requisition_id_fkey" FOREIGN KEY ("requisition_id") REFERENCES "hr_job_requisitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_job_openings" ADD CONSTRAINT "hr_job_openings_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "hr_positions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_candidates" ADD CONSTRAINT "hr_candidates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_candidates" ADD CONSTRAINT "hr_candidates_opening_id_fkey" FOREIGN KEY ("opening_id") REFERENCES "hr_job_openings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_candidates" ADD CONSTRAINT "hr_candidates_converted_employee_id_fkey" FOREIGN KEY ("converted_employee_id") REFERENCES "hr_employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_interviews" ADD CONSTRAINT "hr_interviews_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "hr_candidates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_employee_project_allocations" ADD CONSTRAINT "hr_employee_project_allocations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "hr_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

