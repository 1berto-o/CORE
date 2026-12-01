-- CreateEnum
CREATE TYPE "WorkflowVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "WorkflowNodeType" AS ENUM ('START', 'END', 'USER_TASK', 'APPROVAL', 'EXCLUSIVE_GATEWAY', 'PARALLEL_GATEWAY', 'TIMER', 'SERVICE_TASK', 'NOTIFICATION');

-- CreateEnum
CREATE TYPE "WorkflowInstanceStatus" AS ENUM ('RUNNING', 'WAITING', 'COMPLETED', 'CANCELLED', 'FAILED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "WorkflowTokenStatus" AS ENUM ('ACTIVE', 'WAITING', 'COMPLETED', 'CANCELLED', 'FAILED');

-- CreateEnum
CREATE TYPE "WorkflowTaskStatus" AS ENUM ('PENDING', 'CLAIMED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "WorkflowApprovalDecision" AS ENUM ('APPROVED', 'REJECTED', 'CHANGES_REQUESTED');

-- CreateEnum
CREATE TYPE "WorkflowTimerStatus" AS ENUM ('PENDING', 'FIRED', 'CANCELLED', 'FAILED');

-- CreateTable
CREATE TABLE "workflow_definitions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "code" VARCHAR(60) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "category" VARCHAR(80),
    "business_module" VARCHAR(60),
    "owner_user_id" UUID,
    "latest_version" INTEGER NOT NULL DEFAULT 1,
    "published_version_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workflow_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "definition_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "WorkflowVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "graph_json" JSONB NOT NULL DEFAULT '{}',
    "prevent_self_approval" BOOLEAN NOT NULL DEFAULT true,
    "default_sla_minutes" INTEGER,
    "escalation_role_code" VARCHAR(80),
    "published_at" TIMESTAMPTZ(3),
    "published_by_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workflow_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_nodes" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "node_key" VARCHAR(80) NOT NULL,
    "node_type" "WorkflowNodeType" NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "pos_x" INTEGER NOT NULL DEFAULT 100,
    "pos_y" INTEGER NOT NULL DEFAULT 100,
    "config_json" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "workflow_nodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_transitions" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "edge_key" VARCHAR(80) NOT NULL,
    "from_node_id" UUID NOT NULL,
    "to_node_id" UUID NOT NULL,
    "label" VARCHAR(160),
    "condition_expr" JSONB,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "workflow_transitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_instances" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "definition_id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "business_module" VARCHAR(60),
    "business_entity_type" VARCHAR(80),
    "business_entity_id" UUID,
    "status" "WorkflowInstanceStatus" NOT NULL DEFAULT 'RUNNING',
    "initiator_user_id" UUID,
    "current_node_keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "context_json" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "version_lock" INTEGER NOT NULL DEFAULT 0,
    "idempotency_key" VARCHAR(160),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workflow_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_tokens" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "instance_id" UUID NOT NULL,
    "node_key" VARCHAR(80) NOT NULL,
    "status" "WorkflowTokenStatus" NOT NULL DEFAULT 'ACTIVE',
    "branch_group_key" VARCHAR(80),
    "arrived_from_edge" VARCHAR(80),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "workflow_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_tasks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "instance_id" UUID NOT NULL,
    "token_id" UUID,
    "node_key" VARCHAR(80) NOT NULL,
    "task_type" "WorkflowNodeType" NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "assignee_user_id" UUID,
    "assignee_role_code" VARCHAR(80),
    "claimed_by_user_id" UUID,
    "claimed_at" TIMESTAMPTZ(3),
    "priority" VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    "status" "WorkflowTaskStatus" NOT NULL DEFAULT 'PENDING',
    "due_at" TIMESTAMPTZ(3),
    "sla_minutes" INTEGER,
    "escalation_at" TIMESTAMPTZ(3),
    "escalated_at" TIMESTAMPTZ(3),
    "escalated_to_user_id" UUID,
    "completed_by_user_id" UUID,
    "completed_at" TIMESTAMPTZ(3),
    "outcome" VARCHAR(60),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workflow_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_approvals" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "instance_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "decided_by_user_id" UUID NOT NULL,
    "decision" "WorkflowApprovalDecision" NOT NULL,
    "justification" TEXT,
    "task_version" INTEGER NOT NULL,
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_task_comments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "author_user_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_task_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_timers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "instance_id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "node_key" VARCHAR(80) NOT NULL,
    "status" "WorkflowTimerStatus" NOT NULL DEFAULT 'PENDING',
    "fire_at" TIMESTAMPTZ(3) NOT NULL,
    "fired_at" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "idempotency_key" VARCHAR(180) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_timers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_execution_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "instance_id" UUID NOT NULL,
    "node_key" VARCHAR(80),
    "task_id" UUID,
    "event_type" VARCHAR(80) NOT NULL,
    "actor_user_id" UUID,
    "message" VARCHAR(500) NOT NULL,
    "data_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_execution_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_execution_errors" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "instance_id" UUID NOT NULL,
    "node_key" VARCHAR(80),
    "task_id" UUID,
    "error_code" VARCHAR(80) NOT NULL,
    "message" TEXT NOT NULL,
    "details_json" JSONB NOT NULL DEFAULT '{}',
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_execution_errors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_notifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "instance_id" UUID,
    "task_id" UUID,
    "kind" VARCHAR(60) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "message" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workflow_definitions_organization_id_is_active_idx" ON "workflow_definitions"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_definitions_organization_id_code_key" ON "workflow_definitions"("organization_id", "code");

-- CreateIndex
CREATE INDEX "workflow_versions_organization_id_status_idx" ON "workflow_versions"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_versions_definition_id_version_key" ON "workflow_versions"("definition_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_nodes_version_id_node_key_key" ON "workflow_nodes"("version_id", "node_key");

-- CreateIndex
CREATE INDEX "workflow_transitions_version_id_from_node_id_idx" ON "workflow_transitions"("version_id", "from_node_id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_transitions_version_id_edge_key_key" ON "workflow_transitions"("version_id", "edge_key");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_instances_idempotency_key_key" ON "workflow_instances"("idempotency_key");

-- CreateIndex
CREATE INDEX "workflow_instances_organization_id_status_idx" ON "workflow_instances"("organization_id", "status");

-- CreateIndex
CREATE INDEX "workflow_instances_business_module_business_entity_id_idx" ON "workflow_instances"("business_module", "business_entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_instances_organization_id_company_id_number_key" ON "workflow_instances"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "workflow_tokens_instance_id_status_idx" ON "workflow_tokens"("instance_id", "status");

-- CreateIndex
CREATE INDEX "workflow_tokens_instance_id_node_key_status_idx" ON "workflow_tokens"("instance_id", "node_key", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_organization_id_status_assignee_user_id_idx" ON "workflow_tasks"("organization_id", "status", "assignee_user_id");

-- CreateIndex
CREATE INDEX "workflow_tasks_organization_id_status_assignee_role_code_idx" ON "workflow_tasks"("organization_id", "status", "assignee_role_code");

-- CreateIndex
CREATE INDEX "workflow_tasks_due_at_idx" ON "workflow_tasks"("due_at");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_tasks_organization_id_company_id_number_key" ON "workflow_tasks"("organization_id", "company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_approvals_task_id_key" ON "workflow_approvals"("task_id");

-- CreateIndex
CREATE INDEX "workflow_approvals_instance_id_decided_at_idx" ON "workflow_approvals"("instance_id", "decided_at");

-- CreateIndex
CREATE INDEX "workflow_task_comments_task_id_created_at_idx" ON "workflow_task_comments"("task_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_timers_idempotency_key_key" ON "workflow_timers"("idempotency_key");

-- CreateIndex
CREATE INDEX "workflow_timers_status_fire_at_idx" ON "workflow_timers"("status", "fire_at");

-- CreateIndex
CREATE INDEX "workflow_execution_logs_instance_id_created_at_idx" ON "workflow_execution_logs"("instance_id", "created_at");

-- CreateIndex
CREATE INDEX "workflow_execution_errors_instance_id_created_at_idx" ON "workflow_execution_errors"("instance_id", "created_at");

-- CreateIndex
CREATE INDEX "workflow_notifications_organization_id_user_id_is_read_crea_idx" ON "workflow_notifications"("organization_id", "user_id", "is_read", "created_at");

-- AddForeignKey
ALTER TABLE "workflow_definitions" ADD CONSTRAINT "workflow_definitions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_versions" ADD CONSTRAINT "workflow_versions_definition_id_fkey" FOREIGN KEY ("definition_id") REFERENCES "workflow_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_nodes" ADD CONSTRAINT "workflow_nodes_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "workflow_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_transitions" ADD CONSTRAINT "workflow_transitions_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "workflow_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_transitions" ADD CONSTRAINT "workflow_transitions_from_node_id_fkey" FOREIGN KEY ("from_node_id") REFERENCES "workflow_nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_transitions" ADD CONSTRAINT "workflow_transitions_to_node_id_fkey" FOREIGN KEY ("to_node_id") REFERENCES "workflow_nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_instances" ADD CONSTRAINT "workflow_instances_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_instances" ADD CONSTRAINT "workflow_instances_definition_id_fkey" FOREIGN KEY ("definition_id") REFERENCES "workflow_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_instances" ADD CONSTRAINT "workflow_instances_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "workflow_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_tokens" ADD CONSTRAINT "workflow_tokens_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_approvals" ADD CONSTRAINT "workflow_approvals_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_approvals" ADD CONSTRAINT "workflow_approvals_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "workflow_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_task_comments" ADD CONSTRAINT "workflow_task_comments_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "workflow_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_timers" ADD CONSTRAINT "workflow_timers_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_execution_logs" ADD CONSTRAINT "workflow_execution_logs_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_execution_errors" ADD CONSTRAINT "workflow_execution_errors_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_notifications" ADD CONSTRAINT "workflow_notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

