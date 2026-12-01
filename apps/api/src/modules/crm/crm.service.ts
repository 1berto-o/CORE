import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ACTIVITY_TRANSITIONS,
  ActivityStatusCode,
  EVENT_TYPES,
  LEAD_TRANSITIONS,
  LeadStatusCode,
  OPPORTUNITY_TRANSITIONS,
  OpportunityStatusCode,
} from '@core/contracts';
import {
  CrmActivityStatus,
  CrmLeadQualificationResult,
  CrmLeadStatus,
  CrmOpportunityStatus,
  CrmTimelineEntityType,
  Prisma,
} from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d, lineTotal } from '../../common/commercial/money';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import { isValidCnpj, isValidCpf, onlyDigits } from '../../common/utils/document.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import { CreateQuotationDto } from '../quotations/dto/quotation.dto';
import { QuotationsService } from '../quotations/quotations.service';
import {
  AssignLeadDto,
  AssignOpportunityDto,
  CompleteActivityDto,
  ConvertLeadPartnerDto,
  ConvertOpportunityQuotationDto,
  CreateActivityDto,
  CreateCloseReasonDto,
  CreateCrmLeadDto,
  CreateOpportunityDto,
  CreatePipelineDto,
  CreatePipelineStageDto,
  CreateTeamDto,
  CrmListQueryDto,
  LoseOpportunityDto,
  MoveOpportunityStageDto,
  OpportunityItemDto,
  QualifyLeadDto,
  ReportsQueryDto,
  TeamMemberDto,
  TimelineQueryDto,
  UpdateActivityDto,
  UpdateCloseReasonDto,
  UpdateCrmLeadDto,
  UpdateOpportunityDto,
  UpdatePipelineStageDto,
  UpdateTeamDto,
  WinOpportunityDto,
} from './dto/crm.dto';

type Tx = Prisma.TransactionClient;

export function resolveCompany(ctx: AuthContext, companyId?: string | null): string {
  const id = companyId || ctx.companyId;
  if (!id) throw new BadRequestException('companyId is required');
  return id;
}

function assertTransition<T extends string>(map: Record<T, T[]>, from: T, to: T, label: string) {
  if (!map[from]?.includes(to)) {
    throw new BadRequestException(`Invalid ${label} transition ${from} -> ${to}`);
  }
}

@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly authorization: AuthorizationService,
    private readonly quotations: QuotationsService,
  ) {}

  private async appendTimeline(
    tx: Tx,
    ctx: AuthContext,
    entityType: CrmTimelineEntityType,
    entityId: string,
    eventType: string,
    title: string,
    payload: Record<string, unknown> = {},
    companyId?: string | null,
  ) {
    await tx.crmTimelineEvent.create({
      data: {
        organizationId: ctx.organizationId,
        companyId: companyId ?? ctx.companyId ?? null,
        entityType,
        entityId,
        eventType,
        title,
        payload: payload as Prisma.InputJsonValue,
        createdById: ctx.userId,
      },
    });
  }

  async dashboard(ctx: AuthContext) {
    const companyId = resolveCompany(ctx);
    const org = ctx.organizationId;
    const [openLeads, qualifiedLeads, openOpps, wonOpps, lostOpps, overdueActivities] =
      await Promise.all([
        this.prisma.crmLead.count({ where: { organizationId: org, deletedAt: null, status: { notIn: ['ARCHIVED', 'CONVERTED'] } } }),
        this.prisma.crmLead.count({ where: { organizationId: org, deletedAt: null, status: 'QUALIFIED' } }),
        this.prisma.crmOpportunity.count({ where: { organizationId: org, companyId, status: 'OPEN' } }),
        this.prisma.crmOpportunity.count({ where: { organizationId: org, companyId, status: 'WON' } }),
        this.prisma.crmOpportunity.count({ where: { organizationId: org, companyId, status: 'LOST' } }),
        this.prisma.crmActivity.count({
          where: {
            organizationId: org,
            companyId,
            status: 'OPEN',
            dueAt: { lt: new Date() },
          },
        }),
      ]);
  const openAmount = await this.prisma.crmOpportunity.aggregate({
      where: { organizationId: org, companyId, status: 'OPEN' },
      _sum: { amount: true },
    });
    return {
      leads: { open: openLeads, qualified: qualifiedLeads },
      opportunities: { open: openOpps, won: wonOpps, lost: lostOpps, openAmount: openAmount._sum.amount },
      activities: { overdue: overdueActivities },
    };
  }

  async listLeads(ctx: AuthContext, query: CrmListQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.CrmLeadWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(query.status ? { status: query.status as CrmLeadStatus } : {}),
      ...(query.ownerUserId ? { ownerUserId: query.ownerUserId } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
              { companyName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.crmLead.count({ where }),
      this.prisma.crmLead.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { tags: { include: { tag: true } }, partner: true },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getLead(ctx: AuthContext, id: string) {
    const lead = await this.prisma.crmLead.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: {
        tags: { include: { tag: true } },
        qualifications: { orderBy: { evaluatedAt: 'desc' } },
        partner: true,
      },
    });
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  async createLead(ctx: AuthContext, dto: CreateCrmLeadDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const lead = await tx.crmLead.create({
        data: {
          organizationId: ctx.organizationId,
          personType: dto.personType,
          name: dto.name,
          companyName: dto.companyName,
          document: dto.document ? onlyDigits(dto.document) : null,
          email: dto.email,
          phone: dto.phone,
          source: dto.source,
          campaign: dto.campaign,
          segment: dto.segment,
          priority: dto.priority || 'MEDIUM',
          ownerUserId: dto.ownerUserId || ctx.userId,
          notes: dto.notes,
        },
      });
      if (dto.tagCodes?.length) {
        for (const code of dto.tagCodes) {
          const tag = await tx.crmTag.upsert({
            where: { organizationId_code: { organizationId: ctx.organizationId, code } },
            create: { organizationId: ctx.organizationId, code, name: code },
            update: {},
          });
          await tx.crmLeadTag.create({ data: { leadId: lead.id, tagId: tag.id } });
        }
      }
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CRM_LEAD_CREATED,
        aggregateType: 'crm_lead',
        aggregateId: lead.id,
        payload: { name: lead.name, status: lead.status },
        idempotencyKey: `crm.lead.created:${lead.id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'crm.lead.create',
        resourceType: 'crm_lead',
        resourceId: lead.id,
        changes: { after: { name: dto.name } },
        requestId,
        tx,
      });
      await this.appendTimeline(tx, ctx, 'LEAD', lead.id, 'lead.created', 'Lead criado');
      return tx.crmLead.findUniqueOrThrow({
        where: { id: lead.id },
        include: { tags: { include: { tag: true } }, partner: true },
      });
    });
  }

  async updateLead(ctx: AuthContext, id: string, dto: UpdateCrmLeadDto, requestId?: string) {
    const existing = await this.getLead(ctx, id);
    if (dto.status && dto.status !== existing.status) {
      assertTransition(LEAD_TRANSITIONS, existing.status as LeadStatusCode, dto.status as LeadStatusCode, 'lead');
    }
    const updated = await this.prisma.crmLead.update({
      where: { id },
      data: {
        name: dto.name,
        companyName: dto.companyName,
        email: dto.email,
        phone: dto.phone,
        source: dto.source,
        campaign: dto.campaign,
        segment: dto.segment,
        priority: dto.priority,
        status: dto.status,
        notes: dto.notes,
      },
    });
    await this.audit.record({
      ctx,
      action: 'crm.lead.update',
      resourceType: 'crm_lead',
      resourceId: id,
      changes: { before: { status: existing.status }, after: { status: updated.status } },
      requestId,
    });
    return updated;
  }

  async qualifyLead(ctx: AuthContext, id: string, dto: QualifyLeadDto, requestId?: string) {
    const lead = await this.getLead(ctx, id);
    const targetStatus: CrmLeadStatus =
      dto.result === CrmLeadQualificationResult.QUALIFIED ? 'QUALIFIED' : 'UNQUALIFIED';
    if (lead.status !== 'QUALIFYING' && lead.status !== 'CONTACTED' && lead.status !== 'NEW') {
      if (lead.status !== targetStatus) {
        assertTransition(LEAD_TRANSITIONS, lead.status as LeadStatusCode, targetStatus as LeadStatusCode, 'lead');
      }
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.crmLeadQualification.create({
        data: {
          leadId: id,
          interest: dto.interest,
          need: dto.need,
          timeline: dto.timeline,
          budgetAmount: dto.budgetAmount != null ? d(dto.budgetAmount) : null,
          score: dto.score,
          result: dto.result,
          justification: dto.justification,
          evaluatedById: ctx.userId,
        },
      });
      const updated = await tx.crmLead.update({
        where: { id },
        data: { status: targetStatus },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CRM_LEAD_QUALIFIED,
        aggregateType: 'crm_lead',
        aggregateId: id,
        payload: { result: dto.result, status: targetStatus },
        idempotencyKey: `crm.lead.qualified:${id}:${Date.now()}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'crm.lead.qualify',
        resourceType: 'crm_lead',
        resourceId: id,
        changes: { after: { result: dto.result } },
        requestId,
        tx,
      });
      await this.appendTimeline(tx, ctx, 'LEAD', id, 'lead.qualified', `Lead qualificado: ${dto.result}`, { result: dto.result });
      return { lead: updated, qualification: dto };
    });
  }

  async assignLead(ctx: AuthContext, id: string, dto: AssignLeadDto, requestId?: string) {
    await this.getLead(ctx, id);
    const updated = await this.prisma.crmLead.update({
      where: { id },
      data: { ownerUserId: dto.ownerUserId },
    });
    await this.audit.record({
      ctx,
      action: 'crm.lead.assign',
      resourceType: 'crm_lead',
      resourceId: id,
      changes: { after: { ownerUserId: dto.ownerUserId } },
      requestId,
    });
    return updated;
  }

  async convertLeadPartner(ctx: AuthContext, id: string, dto: ConvertLeadPartnerDto, requestId?: string) {
    const lead = await this.getLead(ctx, id);
    if (lead.status === 'CONVERTED' && lead.partnerId) {
      throw new ConflictException('Lead already converted');
    }
    assertTransition(LEAD_TRANSITIONS, lead.status as LeadStatusCode, 'CONVERTED', 'lead');

    return this.prisma.$transaction(async (tx) => {
      let partnerId = dto.partnerId || lead.partnerId;
      if (partnerId) {
        const partner = await tx.businessPartner.findFirst({
          where: { id: partnerId, organizationId: ctx.organizationId, deletedAt: null },
        });
        if (!partner) throw new BadRequestException('Partner not found');
        if (dto.markAsCustomer !== false && !partner.isCustomer) {
          await tx.businessPartner.update({ where: { id: partnerId }, data: { isCustomer: true } });
        }
      } else {
        if (!lead.document) throw new BadRequestException('Lead document required to create partner');
        const personType = lead.personType;
        const digits = onlyDigits(lead.document);
        if (personType === 'INDIVIDUAL' && !isValidCpf(digits)) throw new BadRequestException('Invalid CPF on lead');
        if (personType === 'ORGANIZATION' && !isValidCnpj(digits)) throw new BadRequestException('Invalid CNPJ on lead');
        const existing = await tx.businessPartner.findFirst({
          where: { organizationId: ctx.organizationId, document: digits, deletedAt: null },
        });
        if (existing) {
          partnerId = existing.id;
          if (!existing.isCustomer) {
            await tx.businessPartner.update({ where: { id: existing.id }, data: { isCustomer: true } });
          }
        } else {
          const legalName =
            personType === 'ORGANIZATION' ? lead.companyName || lead.name : lead.name;
          const created = await tx.businessPartner.create({
            data: {
              organizationId: ctx.organizationId,
              personType,
              document: digits,
              legalName,
              tradeName: lead.companyName,
              fullName: personType === 'INDIVIDUAL' ? lead.name : null,
              email: lead.email,
              phone: lead.phone,
              isCustomer: true,
              isSupplier: false,
              notes: lead.notes,
            },
          });
          partnerId = created.id;
          await this.outbox.enqueue({
            organizationId: ctx.organizationId,
            eventType: EVENT_TYPES.PARTNER_CREATED,
            aggregateType: 'business_partner',
            aggregateId: created.id,
            payload: { source: 'crm_lead', leadId: id },
            idempotencyKey: `partner.created:crm:${id}`,
            tx,
          });
        }
      }
      const updated = await tx.crmLead.update({
        where: { id },
        data: { status: 'CONVERTED', partnerId, convertedAt: new Date() },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CRM_LEAD_CONVERTED,
        aggregateType: 'crm_lead',
        aggregateId: id,
        payload: { partnerId },
        idempotencyKey: `crm.lead.converted:${id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'crm.lead.convert',
        resourceType: 'crm_lead',
        resourceId: id,
        changes: { after: { partnerId, status: 'CONVERTED' } },
        requestId,
        tx,
      });
      await this.appendTimeline(tx, ctx, 'LEAD', id, 'lead.converted', 'Lead convertido em parceiro', { partnerId });
      await this.appendTimeline(tx, ctx, 'PARTNER', partnerId!, 'lead.converted', 'Parceiro criado/vinculado a partir de lead', { leadId: id });
      return { lead: updated, partnerId };
    });
  }

  async archiveLead(ctx: AuthContext, id: string, requestId?: string) {
    const lead = await this.getLead(ctx, id);
    assertTransition(LEAD_TRANSITIONS, lead.status as LeadStatusCode, 'ARCHIVED', 'lead');
    const updated = await this.prisma.crmLead.update({
      where: { id },
      data: { status: 'ARCHIVED' },
    });
    await this.audit.record({
      ctx,
      action: 'crm.lead.archive',
      resourceType: 'crm_lead',
      resourceId: id,
      requestId,
    });
    return updated;
  }

  private async resolveDefaultPipeline(orgId: string, companyId: string, pipelineId?: string) {
    if (pipelineId) {
      const p = await this.prisma.crmSalesPipeline.findFirst({
        where: { id: pipelineId, organizationId: orgId, active: true },
        include: { stages: { where: { active: true }, orderBy: { sequence: 'asc' } } },
      });
      if (!p?.stages.length) throw new BadRequestException('Pipeline has no active stages');
      return p;
    }
    const p = await this.prisma.crmSalesPipeline.findFirst({
      where: {
        organizationId: orgId,
        active: true,
        OR: [{ isDefault: true }, { companyId }, { companyId: null }],
      },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: { stages: { where: { active: true }, orderBy: { sequence: 'asc' } } },
    });
    if (!p) throw new BadRequestException('No CRM pipeline configured');
    return p;
  }

  private async buildOppItems(ctx: AuthContext, items: OpportunityItemDto[] | undefined, tx: Tx) {
    if (!items?.length) return [];
    const lines = [];
    for (const input of items) {
      const item = await tx.catalogItem.findFirst({
        where: { id: input.catalogItemId, organizationId: ctx.organizationId, deletedAt: null, status: 'ACTIVE' },
      });
      if (!item) throw new BadRequestException(`Invalid catalog item ${input.catalogItemId}`);
      const unitPrice = input.unitPrice != null ? d(input.unitPrice) : item.referencePrice || d(0);
      const qty = d(input.quantity);
      lines.push({
        catalogItemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        quantity: qty,
        unitPrice,
        lineTotal: lineTotal(qty, unitPrice, d(0)),
      });
    }
    return lines;
  }

  async listPipelines(ctx: AuthContext) {
    return this.prisma.crmSalesPipeline.findMany({
      where: { organizationId: ctx.organizationId },
      include: { stages: { orderBy: { sequence: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }

  async createPipeline(ctx: AuthContext, dto: CreatePipelineDto, _requestId?: string) {
    const companyId = dto.companyId || ctx.companyId || null;
    if (dto.isDefault) {
      await this.prisma.crmSalesPipeline.updateMany({
        where: { organizationId: ctx.organizationId, isDefault: true },
        data: { isDefault: false },
      });
    }
    return this.prisma.crmSalesPipeline.create({
      data: {
        organizationId: ctx.organizationId,
        companyId,
        code: dto.code,
        name: dto.name,
        isDefault: dto.isDefault ?? false,
      },
    });
  }

  async addPipelineStage(ctx: AuthContext, pipelineId: string, dto: CreatePipelineStageDto) {
    const pipeline = await this.prisma.crmSalesPipeline.findFirst({
      where: { id: pipelineId, organizationId: ctx.organizationId },
    });
    if (!pipeline) throw new NotFoundException('Pipeline not found');
    return this.prisma.crmPipelineStage.create({
      data: {
        pipelineId,
        code: dto.code,
        name: dto.name,
        sequence: dto.sequence,
        winProbability: d(dto.winProbability),
        isInitial: dto.isInitial ?? false,
        isWon: dto.isWon ?? false,
        isLost: dto.isLost ?? false,
      },
    });
  }

  async updatePipelineStage(ctx: AuthContext, stageId: string, dto: UpdatePipelineStageDto) {
    const stage = await this.prisma.crmPipelineStage.findFirst({
      where: { id: stageId, pipeline: { organizationId: ctx.organizationId } },
    });
    if (!stage) throw new NotFoundException('Stage not found');
    return this.prisma.crmPipelineStage.update({
      where: { id: stageId },
      data: {
        name: dto.name,
        winProbability: dto.winProbability != null ? d(dto.winProbability) : undefined,
        active: dto.active,
      },
    });
  }

  async activateDefaultPipeline(ctx: AuthContext, pipelineId: string) {
    const pipeline = await this.prisma.crmSalesPipeline.findFirst({
      where: { id: pipelineId, organizationId: ctx.organizationId },
    });
    if (!pipeline) throw new NotFoundException('Pipeline not found');
    await this.prisma.$transaction([
      this.prisma.crmSalesPipeline.updateMany({
        where: { organizationId: ctx.organizationId, isDefault: true },
        data: { isDefault: false },
      }),
      this.prisma.crmSalesPipeline.update({
        where: { id: pipelineId },
        data: { isDefault: true, active: true },
      }),
    ]);
    return { id: pipelineId, isDefault: true };
  }

  async listOpportunities(ctx: AuthContext, query: CrmListQueryDto) {
    const companyId = resolveCompany(ctx, query.companyId);
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.CrmOpportunityWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(query.status ? { status: query.status as CrmOpportunityStatus } : {}),
      ...(query.pipelineId ? { pipelineId: query.pipelineId } : {}),
      ...(query.stageId ? { stageId: query.stageId } : {}),
      ...(query.ownerUserId ? { ownerUserId: query.ownerUserId } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.crmOpportunity.count({ where }),
      this.prisma.crmOpportunity.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { stage: true, pipeline: true, partner: true, items: true },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getOpportunity(ctx: AuthContext, id: string) {
    const opp = await this.prisma.crmOpportunity.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        stage: true,
        pipeline: true,
        partner: true,
        lead: true,
        items: true,
        stageHistory: { orderBy: { createdAt: 'desc' }, include: { fromStage: true, toStage: true } },
        quotation: true,
      },
    });
    if (!opp) throw new NotFoundException('Opportunity not found');
    return opp;
  }

  async createOpportunity(ctx: AuthContext, dto: CreateOpportunityDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const existing = await this.prisma.crmOpportunity.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (existing) {
        if (existing.organizationId !== ctx.organizationId) throw new ConflictException('Idempotency key conflict');
        return this.getOpportunity(ctx, existing.id);
      }
    }
    const companyId = resolveCompany(ctx, dto.companyId);
    await this.authorization.assertCompanyAccess(ctx.userId, ctx.organizationId, companyId);

    const pipeline = await this.resolveDefaultPipeline(ctx.organizationId, companyId, dto.pipelineId);
    const stage =
      pipeline.stages.find((s) => s.id === dto.stageId) ||
      pipeline.stages.find((s) => s.isInitial) ||
      pipeline.stages[0];
    if (!stage) throw new BadRequestException('No stage available');

    let amount = d(dto.amount ?? 0);
    const ownerUserId = dto.ownerUserId || ctx.userId;

    return this.prisma.$transaction(async (tx) => {
      const itemLines = await this.buildOppItems(ctx, dto.items, tx);
      if (itemLines.length) {
        amount = itemLines.reduce((acc, line) => acc.plus(line.lineTotal), d(0));
      }
      const number = await this.docs.next(ctx.organizationId, companyId, 'CRM_OPPORTUNITY', tx);
      const probability = stage.winProbability;
      const opp = await tx.crmOpportunity.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          number,
          leadId: dto.leadId,
          partnerId: dto.partnerId,
          pipelineId: pipeline.id,
          stageId: stage.id,
          title: dto.title,
          ownerUserId,
          teamId: dto.teamId,
          amount,
          probability,
          expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : null,
          source: dto.source,
          notes: dto.notes,
          idempotencyKey: dto.idempotencyKey,
          items: itemLines.length ? { create: itemLines } : undefined,
          stageHistory: { create: { toStageId: stage.id, changedById: ctx.userId, note: 'Created' } },
        },
        include: { items: true, stage: true },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CRM_OPPORTUNITY_CREATED,
        aggregateType: 'crm_opportunity',
        aggregateId: opp.id,
        payload: { number, title: dto.title, amount: amount.toString() },
        idempotencyKey: `crm.opp.created:${opp.id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'crm.opportunity.create',
        resourceType: 'crm_opportunity',
        resourceId: opp.id,
        requestId,
        tx,
      });
      await this.appendTimeline(tx, ctx, 'OPPORTUNITY', opp.id, 'opportunity.created', 'Oportunidade criada', {}, companyId);
      return opp;
    });
  }

  async updateOpportunity(ctx: AuthContext, id: string, dto: UpdateOpportunityDto, _requestId?: string) {
    await this.getOpportunity(ctx, id);
    return this.prisma.crmOpportunity.update({
      where: { id },
      data: {
        title: dto.title,
        amount: dto.amount != null ? d(dto.amount) : undefined,
        expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : undefined,
        competitor: dto.competitor,
        notes: dto.notes,
      },
    });
  }

  async moveOpportunityStage(ctx: AuthContext, id: string, dto: MoveOpportunityStageDto, _requestId?: string) {
    const opp = await this.getOpportunity(ctx, id);
    if (opp.status !== 'OPEN') throw new BadRequestException('Opportunity is not open');
    const stage = await this.prisma.crmPipelineStage.findFirst({
      where: { id: dto.stageId, pipelineId: opp.pipelineId, active: true },
    });
    if (!stage) throw new BadRequestException('Invalid stage for pipeline');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.crmOpportunity.update({
        where: { id },
        data: { stageId: stage.id, probability: stage.winProbability },
        include: { stage: true },
      });
      await tx.crmOpportunityStageHistory.create({
        data: {
          opportunityId: id,
          fromStageId: opp.stageId,
          toStageId: stage.id,
          changedById: ctx.userId,
          note: dto.note,
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CRM_OPPORTUNITY_STAGE_CHANGED,
        aggregateType: 'crm_opportunity',
        aggregateId: id,
        payload: { fromStageId: opp.stageId, toStageId: stage.id },
        idempotencyKey: `crm.opp.stage:${id}:${stage.id}:${Date.now()}`,
        tx,
      });
      await this.appendTimeline(
        tx,
        ctx,
        'OPPORTUNITY',
        id,
        'opportunity.stage_changed',
        `Estágio: ${stage.name}`,
        { stageId: stage.id },
        opp.companyId,
      );
      return updated;
    });
  }

  async assignOpportunity(ctx: AuthContext, id: string, dto: AssignOpportunityDto) {
    await this.getOpportunity(ctx, id);
    return this.prisma.crmOpportunity.update({
      where: { id },
      data: { ownerUserId: dto.ownerUserId },
    });
  }

  async winOpportunity(ctx: AuthContext, id: string, dto: WinOpportunityDto, requestId?: string) {
    const opp = await this.getOpportunity(ctx, id);
    assertTransition(OPPORTUNITY_TRANSITIONS, opp.status as OpportunityStatusCode, 'WON', 'opportunity');
    const wonStage = await this.prisma.crmPipelineStage.findFirst({
      where: { pipelineId: opp.pipelineId, isWon: true, active: true },
    });
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.crmOpportunity.update({
        where: { id },
        data: {
          status: 'WON',
          winReasonId: dto.winReasonId,
          stageId: wonStage?.id ?? opp.stageId,
          probability: wonStage?.winProbability ?? d(100),
        },
      });
      if (wonStage && wonStage.id !== opp.stageId) {
        await tx.crmOpportunityStageHistory.create({
          data: { opportunityId: id, fromStageId: opp.stageId, toStageId: wonStage.id, changedById: ctx.userId, note: dto.note },
        });
      }
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CRM_OPPORTUNITY_WON,
        aggregateType: 'crm_opportunity',
        aggregateId: id,
        payload: { winReasonId: dto.winReasonId },
        idempotencyKey: `crm.opp.won:${id}`,
        tx,
      });
      await this.audit.record({ ctx, action: 'crm.opportunity.win', resourceType: 'crm_opportunity', resourceId: id, requestId, tx });
      await this.appendTimeline(tx, ctx, 'OPPORTUNITY', id, 'opportunity.won', 'Oportunidade ganha', {}, opp.companyId);
      return updated;
    });
  }

  async loseOpportunity(ctx: AuthContext, id: string, dto: LoseOpportunityDto, requestId?: string) {
    const opp = await this.getOpportunity(ctx, id);
    assertTransition(OPPORTUNITY_TRANSITIONS, opp.status as OpportunityStatusCode, 'LOST', 'opportunity');
    const lostStage = await this.prisma.crmPipelineStage.findFirst({
      where: { pipelineId: opp.pipelineId, isLost: true, active: true },
    });
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.crmOpportunity.update({
        where: { id },
        data: {
          status: 'LOST',
          lossReasonId: dto.lossReasonId,
          lossNotes: dto.lossNotes,
          stageId: lostStage?.id ?? opp.stageId,
          probability: lostStage?.winProbability ?? d(0),
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CRM_OPPORTUNITY_LOST,
        aggregateType: 'crm_opportunity',
        aggregateId: id,
        payload: { lossReasonId: dto.lossReasonId },
        idempotencyKey: `crm.opp.lost:${id}`,
        tx,
      });
      await this.audit.record({ ctx, action: 'crm.opportunity.lose', resourceType: 'crm_opportunity', resourceId: id, requestId, tx });
      return updated;
    });
  }

  async convertOpportunityQuotation(
    ctx: AuthContext,
    id: string,
    dto: ConvertOpportunityQuotationDto,
    requestId?: string,
  ) {
    const opp = await this.getOpportunity(ctx, id);
    if (opp.quotationId || opp.convertedAt) {
      throw new ConflictException('Opportunity already converted to quotation');
    }
    if (opp.status !== 'WON' && opp.status !== 'OPEN') {
      throw new BadRequestException('Opportunity must be OPEN or WON to convert');
    }
    if (!opp.partnerId) throw new BadRequestException('Opportunity requires partnerId');
    const companyId = resolveCompany(ctx, dto.companyId ?? opp.companyId);
    const key = dto.idempotencyKey || `crm-opp-quote:${id}`;
    if (opp.idempotencyKey === key && opp.quotationId) {
      return this.getOpportunity(ctx, id);
    }
    const items =
      opp.items?.length
        ? opp.items.map((i) => ({
            catalogItemId: i.catalogItemId,
            quantity: Number(i.quantity),
            unitPrice: Number(i.unitPrice),
          }))
        : undefined;
    if (!items?.length) throw new BadRequestException('Opportunity has no items for quotation');

    const qDto: CreateQuotationDto = {
      partnerId: opp.partnerId,
      companyId,
      notes: dto.notes || opp.notes || undefined,
      idempotencyKey: key,
      items,
    };
    const quotation = await this.quotations.create(ctx, qDto, requestId);

    await this.prisma.$transaction(async (tx) => {
      await tx.crmOpportunity.update({
        where: { id },
        data: { quotationId: quotation.id, convertedAt: new Date(), idempotencyKey: key, status: opp.status === 'OPEN' ? 'WON' : opp.status },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CRM_OPPORTUNITY_CONVERTED_TO_SALE,
        aggregateType: 'crm_opportunity',
        aggregateId: id,
        payload: { quotationId: quotation.id, quotationNumber: quotation.number },
        idempotencyKey: `crm.opp.to_quote:${id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'crm.opportunity.convert_quotation',
        resourceType: 'crm_opportunity',
        resourceId: id,
        changes: { after: { quotationId: quotation.id } },
        requestId,
        tx,
      });
      await this.appendTimeline(tx, ctx, 'OPPORTUNITY', id, 'opportunity.quotation', 'Orçamento gerado', { quotationId: quotation.id }, companyId);
    });
    return { opportunity: await this.getOpportunity(ctx, id), quotation };
  }

  async listActivities(ctx: AuthContext, query: CrmListQueryDto) {
    const companyId = resolveCompany(ctx, query.companyId);
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.CrmActivityWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(query.status ? { status: query.status as CrmActivityStatus } : {}),
      ...(query.ownerUserId ? { ownerUserId: query.ownerUserId } : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.crmActivity.count({ where }),
      this.prisma.crmActivity.findMany({
        where,
        orderBy: { dueAt: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createActivity(ctx: AuthContext, dto: CreateActivityDto, requestId?: string) {
    const companyId = resolveCompany(ctx, dto.companyId);
    await this.authorization.assertCompanyAccess(ctx.userId, ctx.organizationId, companyId);
    return this.prisma.$transaction(async (tx) => {
      const number = await this.docs.next(ctx.organizationId, companyId, 'CRM_ACTIVITY', tx);
      const activity = await tx.crmActivity.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          number,
          type: dto.type,
          title: dto.title,
          description: dto.description,
          dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
          priority: dto.priority || 'MEDIUM',
          ownerUserId: dto.ownerUserId || ctx.userId,
          leadId: dto.leadId,
          opportunityId: dto.opportunityId,
          partnerId: dto.partnerId,
        },
      });
      await this.audit.record({
        ctx,
        action: 'crm.activity.create',
        resourceType: 'crm_activity',
        resourceId: activity.id,
        requestId,
        tx,
      });
      return activity;
    });
  }

  async updateActivity(ctx: AuthContext, id: string, dto: UpdateActivityDto) {
    const act = await this.prisma.crmActivity.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!act) throw new NotFoundException('Activity not found');
    return this.prisma.crmActivity.update({
      where: { id },
      data: {
        title: dto.title,
        description: dto.description,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
        priority: dto.priority,
      },
    });
  }

  async completeActivity(ctx: AuthContext, id: string, dto: CompleteActivityDto, requestId?: string) {
    const act = await this.prisma.crmActivity.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!act) throw new NotFoundException('Activity not found');
    assertTransition(ACTIVITY_TRANSITIONS, act.status as ActivityStatusCode, 'DONE', 'activity');
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.crmActivity.update({
        where: { id },
        data: { status: 'DONE', completedAt: new Date(), result: dto.result },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.CRM_ACTIVITY_COMPLETED,
        aggregateType: 'crm_activity',
        aggregateId: id,
        payload: { result: dto.result },
        idempotencyKey: `crm.activity.done:${id}`,
        tx,
      });
      await this.audit.record({ ctx, action: 'crm.activity.complete', resourceType: 'crm_activity', resourceId: id, requestId, tx });
      return row;
    });
    return updated;
  }

  async cancelActivity(ctx: AuthContext, id: string) {
    const act = await this.prisma.crmActivity.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!act) throw new NotFoundException('Activity not found');
    assertTransition(ACTIVITY_TRANSITIONS, act.status as ActivityStatusCode, 'CANCELLED', 'activity');
    return this.prisma.crmActivity.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
  }

  async listTeams(ctx: AuthContext) {
    return this.prisma.crmTeam.findMany({
      where: { organizationId: ctx.organizationId },
      include: { members: true },
      orderBy: { name: 'asc' },
    });
  }

  async createTeam(ctx: AuthContext, dto: CreateTeamDto) {
    return this.prisma.crmTeam.create({
      data: {
        organizationId: ctx.organizationId,
        companyId: dto.companyId || ctx.companyId || null,
        code: dto.code,
        name: dto.name,
      },
    });
  }

  async updateTeam(ctx: AuthContext, id: string, dto: UpdateTeamDto) {
    const team = await this.prisma.crmTeam.findFirst({ where: { id, organizationId: ctx.organizationId } });
    if (!team) throw new NotFoundException('Team not found');
    return this.prisma.crmTeam.update({ where: { id }, data: { name: dto.name, active: dto.active } });
  }

  async addTeamMember(ctx: AuthContext, teamId: string, dto: TeamMemberDto) {
    const team = await this.prisma.crmTeam.findFirst({ where: { id: teamId, organizationId: ctx.organizationId } });
    if (!team) throw new NotFoundException('Team not found');
    return this.prisma.crmTeamMember.upsert({
      where: { teamId_userId: { teamId, userId: dto.userId } },
      create: { teamId, userId: dto.userId, role: dto.role || 'MEMBER' },
      update: { role: dto.role || 'MEMBER' },
    });
  }

  async removeTeamMember(ctx: AuthContext, teamId: string, userId: string) {
    await this.prisma.crmTeamMember.deleteMany({
      where: { teamId, userId, team: { organizationId: ctx.organizationId } },
    });
    return { ok: true };
  }

  async listCloseReasons(ctx: AuthContext) {
    return this.prisma.crmCloseReason.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: [{ type: 'asc' }, { code: 'asc' }],
    });
  }

  async createCloseReason(ctx: AuthContext, dto: CreateCloseReasonDto) {
    return this.prisma.crmCloseReason.create({
      data: {
        organizationId: ctx.organizationId,
        type: dto.type,
        code: dto.code,
        name: dto.name,
      },
    });
  }

  async updateCloseReason(ctx: AuthContext, id: string, dto: UpdateCloseReasonDto) {
    const reason = await this.prisma.crmCloseReason.findFirst({ where: { id, organizationId: ctx.organizationId } });
    if (!reason) throw new NotFoundException('Close reason not found');
    return this.prisma.crmCloseReason.update({
      where: { id },
      data: { name: dto.name, active: dto.active },
    });
  }

  async listTimeline(ctxQuery: AuthContext, query: TimelineQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.CrmTimelineEventWhereInput = {
      organizationId: ctxQuery.organizationId,
      entityType: query.entityType,
      entityId: query.entityId,
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.crmTimelineEvent.count({ where }),
      this.prisma.crmTimelineEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async reportsSummary(ctx: AuthContext, query: ReportsQueryDto) {
    const companyId = resolveCompany(ctx, query.companyId);
    const where: Prisma.CrmOpportunityWhereInput = {
      organizationId: ctx.organizationId,
      companyId,
      ...(query.pipelineId ? { pipelineId: query.pipelineId } : {}),
    };
    const [openAgg, wonCount, lostCount, cancelledCount, byStage, overdueActivities] = await Promise.all([
      this.prisma.crmOpportunity.aggregate({
        where: { ...where, status: 'OPEN' },
        _sum: { amount: true },
        _count: true,
      }),
      this.prisma.crmOpportunity.count({ where: { ...where, status: 'WON' } }),
      this.prisma.crmOpportunity.count({ where: { ...where, status: 'LOST' } }),
      this.prisma.crmOpportunity.count({ where: { ...where, status: 'CANCELLED' } }),
      this.prisma.crmOpportunity.groupBy({
        by: ['stageId'],
        where: { ...where, status: 'OPEN' },
        _sum: { amount: true },
        _count: true,
      }),
      this.prisma.crmActivity.count({
        where: {
          organizationId: ctx.organizationId,
          companyId,
          status: 'OPEN',
          dueAt: { lt: new Date() },
        },
      }),
    ]);
    const stages = await this.prisma.crmPipelineStage.findMany({
      where: { id: { in: byStage.map((s) => s.stageId) } },
    });
    const stageMap = new Map(stages.map((s) => [s.id, s]));
    const openOpps = await this.prisma.crmOpportunity.findMany({
      where: { ...where, status: 'OPEN' },
      select: { amount: true, probability: true },
    });
    let weightedAmount = d(0);
    for (const o of openOpps) {
      weightedAmount = weightedAmount.plus(d(o.amount).times(d(o.probability)).dividedBy(100));
    }
    return {
      open: {
        count: openAgg._count,
        amount: openAgg._sum.amount,
        weightedAmount,
      },
      won: wonCount,
      lost: lostCount,
      cancelled: cancelledCount,
      byStage: byStage.map((row) => ({
        stageId: row.stageId,
        stage: stageMap.get(row.stageId),
        count: row._count,
        amount: row._sum.amount,
      })),
      activities: { overdue: overdueActivities },
    };
  }
}