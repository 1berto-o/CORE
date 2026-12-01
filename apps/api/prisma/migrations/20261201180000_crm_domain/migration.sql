-- CreateEnum
CREATE TYPE "CrmLeadStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFYING', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CrmLeadQualificationResult" AS ENUM ('QUALIFIED', 'UNQUALIFIED');

-- CreateEnum
CREATE TYPE "CrmOpportunityStatus" AS ENUM ('OPEN', 'WON', 'LOST', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CrmActivityStatus" AS ENUM ('OPEN', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CrmActivityType" AS ENUM ('TASK', 'CALL', 'MEETING', 'EMAIL', 'VISIT', 'FOLLOW_UP');

-- CreateEnum
CREATE TYPE "CrmCloseReasonType" AS ENUM ('WIN', 'LOSS');

-- CreateEnum
CREATE TYPE "CrmTeamMemberRole" AS ENUM ('LEADER', 'MEMBER');

-- CreateEnum
CREATE TYPE "CrmTimelineEntityType" AS ENUM ('LEAD', 'OPPORTUNITY', 'PARTNER');

-- CreateTable
CREATE TABLE "crm_tags" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "color" VARCHAR(16),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crm_tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_leads" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "person_type" "PersonType" NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "company_name" VARCHAR(255),
    "document" VARCHAR(32),
    "email" VARCHAR(255),
    "phone" VARCHAR(40),
    "source" VARCHAR(80),
    "campaign" VARCHAR(120),
    "segment" VARCHAR(80),
    "priority" VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    "status" "CrmLeadStatus" NOT NULL DEFAULT 'NEW',
    "owner_user_id" UUID,
    "partner_id" UUID,
    "converted_at" TIMESTAMPTZ(3),
    "notes" TEXT,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crm_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_lead_tags" (
    "lead_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,

    CONSTRAINT "crm_lead_tags_pkey" PRIMARY KEY ("lead_id","tag_id")
);

-- CreateTable
CREATE TABLE "crm_lead_qualifications" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "interest" VARCHAR(255),
    "need" TEXT,
    "timeline" VARCHAR(120),
    "budget_amount" DECIMAL(18,4),
    "score" INTEGER,
    "result" "CrmLeadQualificationResult" NOT NULL,
    "justification" TEXT,
    "evaluated_by_id" UUID,
    "evaluated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_lead_qualifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_sales_pipelines" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crm_sales_pipelines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_pipeline_stages" (
    "id" UUID NOT NULL,
    "pipeline_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "sequence" INTEGER NOT NULL,
    "win_probability" DECIMAL(8,4) NOT NULL,
    "is_initial" BOOLEAN NOT NULL DEFAULT false,
    "is_won" BOOLEAN NOT NULL DEFAULT false,
    "is_lost" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crm_pipeline_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_close_reasons" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "type" "CrmCloseReasonType" NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crm_close_reasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_teams" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crm_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_team_members" (
    "id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "CrmTeamMemberRole" NOT NULL DEFAULT 'MEMBER',

    CONSTRAINT "crm_team_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_opportunities" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "lead_id" UUID,
    "partner_id" UUID,
    "pipeline_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "status" "CrmOpportunityStatus" NOT NULL DEFAULT 'OPEN',
    "title" VARCHAR(255) NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "team_id" UUID,
    "amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "probability" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "expected_close_date" TIMESTAMPTZ(3),
    "source" VARCHAR(80),
    "competitor" VARCHAR(120),
    "win_reason_id" UUID,
    "loss_reason_id" UUID,
    "loss_notes" TEXT,
    "quotation_id" UUID,
    "converted_at" TIMESTAMPTZ(3),
    "idempotency_key" VARCHAR(180),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crm_opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_opportunity_items" (
    "id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "catalog_item_id" UUID NOT NULL,
    "item_code" VARCHAR(64) NOT NULL,
    "item_name" VARCHAR(255) NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_price" DECIMAL(18,4) NOT NULL,
    "line_total" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "crm_opportunity_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_opportunity_stage_history" (
    "id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "from_stage_id" UUID,
    "to_stage_id" UUID NOT NULL,
    "changed_by_id" UUID,
    "note" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_opportunity_stage_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_activities" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "type" "CrmActivityType" NOT NULL,
    "status" "CrmActivityStatus" NOT NULL DEFAULT 'OPEN',
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "due_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "priority" VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    "owner_user_id" UUID NOT NULL,
    "lead_id" UUID,
    "opportunity_id" UUID,
    "partner_id" UUID,
    "result" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crm_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_timeline_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID,
    "entity_type" "CrmTimelineEntityType" NOT NULL,
    "entity_id" UUID NOT NULL,
    "event_type" VARCHAR(80) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_timeline_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "crm_tags_organization_id_code_key" ON "crm_tags"("organization_id", "code");

-- CreateIndex
CREATE INDEX "crm_leads_organization_id_status_idx" ON "crm_leads"("organization_id", "status");

-- CreateIndex
CREATE INDEX "crm_leads_organization_id_owner_user_id_idx" ON "crm_leads"("organization_id", "owner_user_id");

-- CreateIndex
CREATE INDEX "crm_leads_deleted_at_idx" ON "crm_leads"("deleted_at");

-- CreateIndex
CREATE INDEX "crm_lead_qualifications_lead_id_evaluated_at_idx" ON "crm_lead_qualifications"("lead_id", "evaluated_at");

-- CreateIndex
CREATE INDEX "crm_sales_pipelines_organization_id_active_idx" ON "crm_sales_pipelines"("organization_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "crm_sales_pipelines_organization_id_code_key" ON "crm_sales_pipelines"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "crm_pipeline_stages_pipeline_id_code_key" ON "crm_pipeline_stages"("pipeline_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "crm_pipeline_stages_pipeline_id_sequence_key" ON "crm_pipeline_stages"("pipeline_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "crm_close_reasons_organization_id_type_code_key" ON "crm_close_reasons"("organization_id", "type", "code");

-- CreateIndex
CREATE UNIQUE INDEX "crm_teams_organization_id_code_key" ON "crm_teams"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "crm_team_members_team_id_user_id_key" ON "crm_team_members"("team_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_opportunities_idempotency_key_key" ON "crm_opportunities"("idempotency_key");

-- CreateIndex
CREATE INDEX "crm_opportunities_organization_id_status_idx" ON "crm_opportunities"("organization_id", "status");

-- CreateIndex
CREATE INDEX "crm_opportunities_pipeline_id_stage_id_idx" ON "crm_opportunities"("pipeline_id", "stage_id");

-- CreateIndex
CREATE INDEX "crm_opportunities_owner_user_id_idx" ON "crm_opportunities"("owner_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_opportunities_organization_id_company_id_number_key" ON "crm_opportunities"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "crm_opportunity_items_opportunity_id_idx" ON "crm_opportunity_items"("opportunity_id");

-- CreateIndex
CREATE INDEX "crm_opportunity_stage_history_opportunity_id_created_at_idx" ON "crm_opportunity_stage_history"("opportunity_id", "created_at");

-- CreateIndex
CREATE INDEX "crm_activities_organization_id_status_idx" ON "crm_activities"("organization_id", "status");

-- CreateIndex
CREATE INDEX "crm_activities_due_at_idx" ON "crm_activities"("due_at");

-- CreateIndex
CREATE UNIQUE INDEX "crm_activities_organization_id_company_id_number_key" ON "crm_activities"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "crm_timeline_events_organization_id_entity_type_entity_id_c_idx" ON "crm_timeline_events"("organization_id", "entity_type", "entity_id", "created_at");

-- AddForeignKey
ALTER TABLE "crm_tags" ADD CONSTRAINT "crm_tags_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "business_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_lead_tags" ADD CONSTRAINT "crm_lead_tags_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_lead_tags" ADD CONSTRAINT "crm_lead_tags_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "crm_tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_lead_qualifications" ADD CONSTRAINT "crm_lead_qualifications_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_sales_pipelines" ADD CONSTRAINT "crm_sales_pipelines_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_pipeline_stages" ADD CONSTRAINT "crm_pipeline_stages_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "crm_sales_pipelines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_close_reasons" ADD CONSTRAINT "crm_close_reasons_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_teams" ADD CONSTRAINT "crm_teams_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_team_members" ADD CONSTRAINT "crm_team_members_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "crm_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "business_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "crm_sales_pipelines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "crm_pipeline_stages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "crm_teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_win_reason_id_fkey" FOREIGN KEY ("win_reason_id") REFERENCES "crm_close_reasons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_loss_reason_id_fkey" FOREIGN KEY ("loss_reason_id") REFERENCES "crm_close_reasons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunity_items" ADD CONSTRAINT "crm_opportunity_items_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "crm_opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunity_items" ADD CONSTRAINT "crm_opportunity_items_catalog_item_id_fkey" FOREIGN KEY ("catalog_item_id") REFERENCES "catalog_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunity_stage_history" ADD CONSTRAINT "crm_opportunity_stage_history_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "crm_opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunity_stage_history" ADD CONSTRAINT "crm_opportunity_stage_history_from_stage_id_fkey" FOREIGN KEY ("from_stage_id") REFERENCES "crm_pipeline_stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunity_stage_history" ADD CONSTRAINT "crm_opportunity_stage_history_to_stage_id_fkey" FOREIGN KEY ("to_stage_id") REFERENCES "crm_pipeline_stages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "crm_opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "business_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_timeline_events" ADD CONSTRAINT "crm_timeline_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
