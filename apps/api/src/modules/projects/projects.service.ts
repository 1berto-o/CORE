import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  EVENT_TYPES,
  PROJECT_TASK_TRANSITIONS,
  PROJECT_TRANSITIONS,
  ProjectStatusCode,
  ProjectTaskStatusCode,
  TIMESHEET_TRANSITIONS,
  TimesheetStatusCode,
} from '@core/contracts';
import {
  Prisma,
  ProjectChangeStatus,
  ProjectIssueStatus,
  ProjectRiskStatus,
  ProjectStatus,
  ProjectTaskStatus,
} from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d } from '../../common/commercial/money';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  BudgetLineDto,
  CreateAllocationDto,
  CreateBudgetDto,
  CreateChangeRequestDto,
  CreateDeliverableDto,
  CreateIssueDto,
  CreateMilestoneDto,
  CreatePortfolioDto,
  CreateProgramDto,
  CreateProjectDto,
  CreateRiskDto,
  CreateTaskDependencyDto,
  CreateTaskDto,
  CreateTimesheetDto,
  CreateWbsNodeDto,
  ProjectListQueryDto,
  ProjectsReportQueryDto,
  ReachMilestoneDto,
  RejectTimesheetDto,
  ReviseBudgetDto,
  TaskListQueryDto,
  TimesheetListQueryDto,
  TransitionChangeRequestDto,
  TransitionIssueDto,
  TransitionProjectDto,
  TransitionRiskDto,
  TransitionTaskDto,
  UpdateAllocationDto,
  UpdateChangeRequestDto,
  UpdateDeliverableDto,
  UpdateIssueDto,
  UpdateMilestoneDto,
  UpdatePortfolioDto,
  UpdateProgramDto,
  UpdateProjectDto,
  UpdateRiskDto,
  UpdateTaskDto,
  UpdateTimesheetDto,
  UpdateWbsNodeDto,
} from './dto/projects.dto';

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

const RISK_TRANSITIONS: Record<ProjectRiskStatus, ProjectRiskStatus[]> = {
  OPEN: ['MITIGATING', 'ACCEPTED', 'CLOSED'],
  MITIGATING: ['OPEN', 'ACCEPTED', 'CLOSED'],
  ACCEPTED: ['OPEN', 'CLOSED'],
  CLOSED: ['OPEN'],
};

const ISSUE_TRANSITIONS: Record<ProjectIssueStatus, ProjectIssueStatus[]> = {
  OPEN: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['OPEN', 'RESOLVED'],
  RESOLVED: ['IN_PROGRESS', 'CLOSED'],
  CLOSED: [],
};

const CHANGE_TRANSITIONS: Record<ProjectChangeStatus, ProjectChangeStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['APPROVED', 'REJECTED', 'DRAFT'],
  APPROVED: ['IMPLEMENTED'],
  REJECTED: ['DRAFT'],
  IMPLEMENTED: [],
};

const TERMINAL_PROJECT: ProjectStatus[] = ['COMPLETED', 'CANCELLED'];
const OPEN_TASK: ProjectTaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED'];
/** Risk severity = probability x impact (1..5 each => 1..25). >= 15 is considered critical. */
const CRITICAL_RISK_SEVERITY = 15;

function toDate(value?: string | null): Date | undefined {
  return value ? new Date(value) : undefined;
}

function today(): Date {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
}

function optDec(value?: number | null): Prisma.Decimal | undefined {
  return value === undefined || value === null ? undefined : d(value);
}

function rethrowUnique(e: unknown, message: string): never {
  if (typeof e === 'object' && e && 'code' in e && (e as { code: string }).code === 'P2002') {
    throw new ConflictException(message);
  }
  throw e;
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /* ───────────────────────── helpers ───────────────────────── */

  private async log(
    tx: Tx,
    ctx: AuthContext,
    action: string,
    resourceType: string,
    resourceId: string,
    changes: Record<string, unknown>,
    requestId?: string,
  ) {
    await this.audit.record({ ctx, action, resourceType, resourceId, changes, requestId, tx });
  }

  private async findProject(ctx: AuthContext, id: string, tx?: Tx) {
    const client = tx ?? this.prisma;
    const project = await client.project.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  private async findOpenProject(ctx: AuthContext, id: string, tx?: Tx) {
    const project = await this.findProject(ctx, id, tx);
    if (TERMINAL_PROJECT.includes(project.status)) {
      throw new BadRequestException(`Project is ${project.status} and cannot be changed`);
    }
    return project;
  }

  private async assertWbsInProject(tx: Tx, ctx: AuthContext, projectId: string, wbsNodeId?: string | null) {
    if (!wbsNodeId) return;
    const node = await tx.projectWbsNode.findFirst({
      where: { id: wbsNodeId, projectId, organizationId: ctx.organizationId },
      select: { id: true },
    });
    if (!node) throw new BadRequestException('WBS node does not belong to this project');
  }

  private async assertPortfolioProgram(ctx: AuthContext, portfolioId?: string | null, programId?: string | null) {
    if (portfolioId) {
      const p = await this.prisma.projectPortfolio.findFirst({
        where: { id: portfolioId, organizationId: ctx.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!p) throw new BadRequestException('Portfolio not found');
    }
    if (programId) {
      const p = await this.prisma.projectProgram.findFirst({
        where: { id: programId, organizationId: ctx.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!p) throw new BadRequestException('Program not found');
    }
  }

  /**
   * Progress rule: project.percentComplete = arithmetic average of percentComplete of all
   * non-cancelled tasks. If the project has no (non-cancelled) tasks, it is 100 when the project
   * is COMPLETED, otherwise the current manual value is preserved.
   */
  private async recalcProgress(tx: Tx, projectId: string) {
    const project = await tx.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { status: true, percentComplete: true },
    });
    const tasks = await tx.projectTask.findMany({
      where: { projectId, status: { not: 'CANCELLED' } },
      select: { percentComplete: true },
    });
    let percent: Prisma.Decimal;
    if (tasks.length === 0) {
      percent = project.status === 'COMPLETED' ? d(100) : project.percentComplete;
    } else {
      const sum = tasks.reduce((acc, t) => acc.plus(t.percentComplete), d(0));
      percent = sum.div(tasks.length).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    }
    await tx.project.update({ where: { id: projectId }, data: { percentComplete: percent } });
    return percent;
  }

  private projectWhere(ctx: AuthContext, q?: { portfolioId?: string; programId?: string }): Prisma.ProjectWhereInput {
    return {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(q?.portfolioId ? { portfolioId: q.portfolioId } : {}),
      ...(q?.programId ? { programId: q.programId } : {}),
    };
  }

  /* ───────────────────────── dashboard & reports ───────────────────────── */

  async dashboard(ctx: AuthContext) {
    const todayDate = today();
    const projectBase = this.projectWhere(ctx);
    const taskBase: Prisma.ProjectTaskWhereInput = {
      organizationId: ctx.organizationId,
      project: { deletedAt: null },
    };
    const overdueWhere: Prisma.ProjectWhereInput = {
      ...projectBase,
      plannedEndDate: { lt: todayDate },
      status: { notIn: TERMINAL_PROJECT },
    };

    const [
      byStatus,
      overdueCount,
      overdueProjects,
      openTasks,
      overdueTasks,
      pendingTimesheets,
      criticalRisks,
      projectBudget,
      lineBudget,
    ] = await Promise.all([
      this.prisma.project.groupBy({ by: ['status'], where: projectBase, _count: { _all: true } }),
      this.prisma.project.count({ where: overdueWhere }),
      this.prisma.project.findMany({
        where: overdueWhere,
        orderBy: { plannedEndDate: 'asc' },
        take: 20,
        select: {
          id: true,
          number: true,
          name: true,
          status: true,
          plannedEndDate: true,
          percentComplete: true,
          priority: true,
        },
      }),
      this.prisma.projectTask.count({ where: { ...taskBase, status: { in: OPEN_TASK } } }),
      this.prisma.projectTask.count({
        where: { ...taskBase, status: { in: OPEN_TASK }, plannedEndDate: { lt: todayDate } },
      }),
      this.prisma.projectTimesheet.count({
        where: { organizationId: ctx.organizationId, status: 'SUBMITTED', project: { deletedAt: null } },
      }),
      this.prisma.projectRisk.count({
        where: {
          organizationId: ctx.organizationId,
          severity: { gte: CRITICAL_RISK_SEVERITY },
          status: { in: ['OPEN', 'MITIGATING'] },
          project: { deletedAt: null },
        },
      }),
      this.prisma.project.aggregate({
        where: { ...projectBase, status: { not: 'CANCELLED' } },
        _sum: { budgetAmount: true },
      }),
      this.prisma.projectBudgetLine.aggregate({
        where: { budget: { organizationId: ctx.organizationId, isActive: true, project: { deletedAt: null } } },
        _sum: { plannedAmount: true, actualAmount: true },
      }),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const s of Object.keys(PROJECT_TRANSITIONS)) statusCounts[s] = 0;
    for (const row of byStatus) statusCounts[row.status] = row._count._all;

    const planned = lineBudget._sum.plannedAmount ?? d(0);
    const actual = lineBudget._sum.actualAmount ?? d(0);
    return {
      projectsByStatus: statusCounts,
      totalProjects: Object.values(statusCounts).reduce((a, b) => a + b, 0),
      overdueProjects: { count: overdueCount, items: overdueProjects },
      openTasks,
      overdueTasks,
      pendingTimesheets,
      criticalRisks,
      budget: {
        projectBudgetTotal: projectBudget._sum.budgetAmount ?? d(0),
        planned,
        actual,
        variance: planned.minus(actual),
      },
    };
  }

  async reportsSummary(ctx: AuthContext, q: ProjectsReportQueryDto) {
    const where = this.projectWhere(ctx, q);
    const rel: Prisma.ProjectWhereInput = where;
    const [byStatus, byPriority, avg, taskAgg, timesheetAgg, allocAgg, budgetAgg, milestones, lateMilestones] =
      await Promise.all([
        this.prisma.project.groupBy({ by: ['status'], where, _count: { _all: true } }),
        this.prisma.project.groupBy({ by: ['priority'], where, _count: { _all: true } }),
        this.prisma.project.aggregate({ where, _avg: { percentComplete: true }, _sum: { budgetAmount: true } }),
        this.prisma.projectTask.aggregate({
          where: { project: rel, status: { not: 'CANCELLED' } },
          _sum: { estimateHours: true, actualHours: true },
          _count: { _all: true },
        }),
        this.prisma.projectTimesheet.groupBy({
          by: ['status'],
          where: { project: rel },
          _sum: { hours: true },
        }),
        this.prisma.projectResourceAllocation.aggregate({
          where: { project: rel },
          _sum: { plannedHours: true, allocatedHours: true },
        }),
        this.prisma.projectBudgetLine.aggregate({
          where: { budget: { isActive: true, project: rel } },
          _sum: { plannedAmount: true, actualAmount: true },
        }),
        this.prisma.projectMilestone.groupBy({ by: ['reached'], where: { project: rel }, _count: { _all: true } }),
        this.prisma.projectMilestone.count({
          where: { project: rel, reached: false, plannedDate: { lt: today() } },
        }),
      ]);

    const planned = budgetAgg._sum.plannedAmount ?? d(0);
    const actual = budgetAgg._sum.actualAmount ?? d(0);
    return {
      byStatus: byStatus.map((r) => ({ status: r.status, count: r._count._all })),
      byPriority: byPriority.map((r) => ({ priority: r.priority, count: r._count._all })),
      averagePercentComplete: avg._avg.percentComplete ?? d(0),
      budgetAmountTotal: avg._sum.budgetAmount ?? d(0),
      budget: { planned, actual, variance: planned.minus(actual) },
      tasks: {
        count: taskAgg._count._all,
        estimateHours: taskAgg._sum.estimateHours ?? d(0),
        actualHours: taskAgg._sum.actualHours ?? d(0),
      },
      timesheetHoursByStatus: timesheetAgg.map((r) => ({ status: r.status, hours: r._sum.hours ?? d(0) })),
      allocation: {
        plannedHours: allocAgg._sum.plannedHours ?? d(0),
        allocatedHours: allocAgg._sum.allocatedHours ?? d(0),
      },
      milestones: {
        reached: milestones.find((m) => m.reached)?._count._all ?? 0,
        pending: milestones.find((m) => !m.reached)?._count._all ?? 0,
        late: lateMilestones,
      },
    };
  }

  /* ───────────────────────── portfolios ───────────────────────── */

  async listPortfolios(ctx: AuthContext) {
    return this.prisma.projectPortfolio.findMany({
      where: { organizationId: ctx.organizationId, deletedAt: null },
      orderBy: { code: 'asc' },
      include: { _count: { select: { projects: true, programs: true } } },
    });
  }

  async createPortfolio(ctx: AuthContext, dto: CreatePortfolioDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      try {
        const row = await tx.projectPortfolio.create({
          data: {
            organizationId: ctx.organizationId,
            companyId: dto.companyId ?? ctx.companyId ?? null,
            code: dto.code,
            name: dto.name,
            description: dto.description,
            ownerUserId: dto.ownerUserId,
            sponsorUserId: dto.sponsorUserId,
            priority: dto.priority,
            budgetAmount: optDec(dto.budgetAmount),
            currency: dto.currency?.toUpperCase(),
          },
        });
        await this.log(tx, ctx, 'projects.portfolio.create', 'project_portfolio', row.id, { after: { code: row.code } }, requestId);
        return row;
      } catch (e) {
        rethrowUnique(e, 'Portfolio code already exists');
      }
    });
  }

  async updatePortfolio(ctx: AuthContext, id: string, dto: UpdatePortfolioDto, requestId?: string) {
    const existing = await this.prisma.projectPortfolio.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Portfolio not found');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectPortfolio.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          ownerUserId: dto.ownerUserId,
          sponsorUserId: dto.sponsorUserId,
          priority: dto.priority,
          status: dto.status,
          budgetAmount: optDec(dto.budgetAmount),
        },
      });
      await this.log(tx, ctx, 'projects.portfolio.update', 'project_portfolio', id, { after: dto as Record<string, unknown> }, requestId);
      return row;
    });
  }

  /* ───────────────────────── programs ───────────────────────── */

  async listPrograms(ctx: AuthContext, portfolioId?: string) {
    return this.prisma.projectProgram.findMany({
      where: { organizationId: ctx.organizationId, deletedAt: null, ...(portfolioId ? { portfolioId } : {}) },
      orderBy: { code: 'asc' },
      include: { portfolio: { select: { id: true, code: true, name: true } }, _count: { select: { projects: true } } },
    });
  }

  async createProgram(ctx: AuthContext, dto: CreateProgramDto, requestId?: string) {
    await this.assertPortfolioProgram(ctx, dto.portfolioId);
    return this.prisma.$transaction(async (tx) => {
      try {
        const row = await tx.projectProgram.create({
          data: {
            organizationId: ctx.organizationId,
            companyId: dto.companyId ?? ctx.companyId ?? null,
            portfolioId: dto.portfolioId,
            code: dto.code,
            name: dto.name,
            description: dto.description,
            ownerUserId: dto.ownerUserId,
          },
        });
        await this.log(tx, ctx, 'projects.program.create', 'project_program', row.id, { after: { code: row.code } }, requestId);
        return row;
      } catch (e) {
        rethrowUnique(e, 'Program code already exists');
      }
    });
  }

  async updateProgram(ctx: AuthContext, id: string, dto: UpdateProgramDto, requestId?: string) {
    const existing = await this.prisma.projectProgram.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Program not found');
    await this.assertPortfolioProgram(ctx, dto.portfolioId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectProgram.update({
        where: { id },
        data: {
          name: dto.name,
          portfolioId: dto.portfolioId,
          description: dto.description,
          ownerUserId: dto.ownerUserId,
          status: dto.status,
        },
      });
      await this.log(tx, ctx, 'projects.program.update', 'project_program', id, { after: dto as Record<string, unknown> }, requestId);
      return row;
    });
  }

  /* ───────────────────────── projects ───────────────────────── */

  async listProjects(ctx: AuthContext, q: ProjectListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const text = q.q ?? q.search;
    const where: Prisma.ProjectWhereInput = {
      ...this.projectWhere(ctx, q),
      ...(q.status ? { status: q.status } : {}),
      ...(text
        ? {
            OR: [
              { name: { contains: text, mode: 'insensitive' } },
              { number: { contains: text, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.project.count({ where }),
      this.prisma.project.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          portfolio: { select: { id: true, code: true, name: true } },
          program: { select: { id: true, code: true, name: true } },
          _count: { select: { tasks: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getProject(ctx: AuthContext, id: string) {
    const project = await this.prisma.project.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: {
        portfolio: { select: { id: true, code: true, name: true } },
        program: { select: { id: true, code: true, name: true } },
        wbsNodes: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
        milestones: { orderBy: { plannedDate: 'asc' } },
        deliverables: { orderBy: { createdAt: 'asc' } },
        budgets: { orderBy: { version: 'desc' }, include: { lines: true } },
        risks: { orderBy: { severity: 'desc' } },
        issues: { orderBy: { createdAt: 'desc' } },
        changeRequests: { orderBy: { createdAt: 'desc' } },
        statusHistory: { orderBy: { createdAt: 'desc' } },
        contractLinks: {
          include: {
            contract: {
              select: {
                id: true,
                number: true,
                title: true,
                status: true,
                contractType: true,
                totalValue: true,
                endDate: true,
              },
            },
          },
        },
        _count: { select: { tasks: true } },
      },
    });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  async createProject(ctx: AuthContext, dto: CreateProjectDto, requestId?: string) {
    const companyId = resolveCompany(ctx, dto.companyId);
    await this.assertPortfolioProgram(ctx, dto.portfolioId, dto.programId);
    if (dto.partnerId) {
      const partner = await this.prisma.businessPartner.findFirst({
        where: { id: dto.partnerId, organizationId: ctx.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!partner) throw new BadRequestException('Partner not found');
    }
    if (dto.plannedStartDate && dto.plannedEndDate && new Date(dto.plannedEndDate) < new Date(dto.plannedStartDate)) {
      throw new BadRequestException('plannedEndDate must be on or after plannedStartDate');
    }
    return this.prisma.$transaction(async (tx) => {
      const number = await this.docs.next(ctx.organizationId, companyId, 'PROJECT', tx);
      const project = await tx.project.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          branchId: dto.branchId ?? ctx.branchId ?? null,
          number,
          name: dto.name,
          description: dto.description,
          objectives: dto.objectives,
          portfolioId: dto.portfolioId,
          programId: dto.programId,
          partnerId: dto.partnerId,
          ownerUserId: dto.ownerUserId ?? ctx.userId,
          sponsorUserId: dto.sponsorUserId,
          priority: dto.priority,
          plannedStartDate: toDate(dto.plannedStartDate),
          plannedEndDate: toDate(dto.plannedEndDate),
          budgetAmount: optDec(dto.budgetAmount),
          currency: dto.currency?.toUpperCase(),
          costCenterId: dto.costCenterId,
          createdById: ctx.userId,
        },
      });
      await tx.projectStatusHistory.create({
        data: { projectId: project.id, fromStatus: null, toStatus: project.status, reason: 'Created', changedById: ctx.userId },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.PROJECTS_PROJECT_CREATED,
        aggregateType: 'project',
        aggregateId: project.id,
        payload: { number: project.number, name: project.name, status: project.status },
        idempotencyKey: `projects.project_created:${project.id}`,
        tx,
      });
      await this.log(tx, ctx, 'projects.project.create', 'project', project.id, { after: { number, name: dto.name } }, requestId);
      return project;
    });
  }

  async updateProject(ctx: AuthContext, id: string, dto: UpdateProjectDto, requestId?: string) {
    const existing = await this.findOpenProject(ctx, id);
    await this.assertPortfolioProgram(ctx, dto.portfolioId, dto.programId);
    const start = dto.plannedStartDate ? new Date(dto.plannedStartDate) : existing.plannedStartDate;
    const end = dto.plannedEndDate ? new Date(dto.plannedEndDate) : existing.plannedEndDate;
    if (start && end && end < start) throw new BadRequestException('plannedEndDate must be on or after plannedStartDate');
    return this.prisma.$transaction(async (tx) => {
      const project = await tx.project.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          objectives: dto.objectives,
          portfolioId: dto.portfolioId,
          programId: dto.programId,
          partnerId: dto.partnerId,
          ownerUserId: dto.ownerUserId,
          sponsorUserId: dto.sponsorUserId,
          priority: dto.priority,
          plannedStartDate: toDate(dto.plannedStartDate),
          plannedEndDate: toDate(dto.plannedEndDate),
          budgetAmount: optDec(dto.budgetAmount),
          costCenterId: dto.costCenterId,
        },
      });
      await this.log(tx, ctx, 'projects.project.update', 'project', id, { after: dto as Record<string, unknown> }, requestId);
      return project;
    });
  }

  async transitionProject(ctx: AuthContext, id: string, dto: TransitionProjectDto, requestId?: string) {
    const project = await this.findProject(ctx, id);
    assertTransition(
      PROJECT_TRANSITIONS,
      project.status as ProjectStatusCode,
      dto.toStatus as ProjectStatusCode,
      'project',
    );
    return this.prisma.$transaction(async (tx) => {
      const now = today();
      const updated = await tx.project.update({
        where: { id },
        data: {
          status: dto.toStatus,
          ...(dto.toStatus === 'IN_PROGRESS' && !project.actualStartDate ? { actualStartDate: now } : {}),
          ...(dto.toStatus === 'COMPLETED' ? { actualEndDate: now } : {}),
        },
      });
      await tx.projectStatusHistory.create({
        data: {
          projectId: id,
          fromStatus: project.status,
          toStatus: dto.toStatus,
          reason: dto.reason,
          changedById: ctx.userId,
        },
      });
      const percent = await this.recalcProgress(tx, id);

      if (dto.toStatus === 'IN_PROGRESS' && project.status === 'APPROVED') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.PROJECTS_PROJECT_STARTED,
          aggregateType: 'project',
          aggregateId: id,
          payload: { number: project.number, name: project.name },
          idempotencyKey: `projects.project_started:${id}`,
          tx,
        });
      }
      if (dto.toStatus === 'COMPLETED') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.PROJECTS_PROJECT_COMPLETED,
          aggregateType: 'project',
          aggregateId: id,
          payload: { number: project.number, name: project.name, percentComplete: percent.toString() },
          idempotencyKey: `projects.project_completed:${id}`,
          tx,
        });
      }
      await this.log(
        tx,
        ctx,
        'projects.project.transition',
        'project',
        id,
        { before: { status: project.status }, after: { status: dto.toStatus, reason: dto.reason } },
        requestId,
      );
      return { ...updated, percentComplete: percent };
    });
  }

  /* ───────────────────────── WBS ───────────────────────── */

  async getWbs(ctx: AuthContext, projectId: string) {
    await this.findProject(ctx, projectId);
    const nodes = await this.prisma.projectWbsNode.findMany({
      where: { projectId, organizationId: ctx.organizationId },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      include: { _count: { select: { tasks: true, deliverables: true } } },
    });
    type Node = (typeof nodes)[number] & { children: Node[] };
    const byId = new Map<string, Node>();
    for (const n of nodes) byId.set(n.id, { ...n, children: [] });
    const roots: Node[] = [];
    for (const n of byId.values()) {
      const parent = n.parentId ? byId.get(n.parentId) : undefined;
      if (parent) parent.children.push(n);
      else roots.push(n);
    }
    return { projectId, tree: roots, flat: nodes };
  }

  async createWbsNode(ctx: AuthContext, projectId: string, dto: CreateWbsNodeDto, requestId?: string) {
    await this.findOpenProject(ctx, projectId);
    return this.prisma.$transaction(async (tx) => {
      if (dto.parentId) {
        const parent = await tx.projectWbsNode.findFirst({
          where: { id: dto.parentId, projectId, organizationId: ctx.organizationId },
          select: { id: true },
        });
        if (!parent) throw new BadRequestException('Parent WBS node not found in this project');
      }
      try {
        const node = await tx.projectWbsNode.create({
          data: {
            organizationId: ctx.organizationId,
            projectId,
            parentId: dto.parentId,
            code: dto.code,
            name: dto.name,
            description: dto.description,
            nodeType: dto.nodeType,
            sortOrder: dto.sortOrder ?? 0,
            ownerUserId: dto.ownerUserId,
            plannedStartDate: toDate(dto.plannedStartDate),
            plannedEndDate: toDate(dto.plannedEndDate),
            effortHours: optDec(dto.effortHours),
            completionCriteria: dto.completionCriteria,
          },
        });
        await this.log(tx, ctx, 'projects.wbs.create', 'project_wbs_node', node.id, { after: { projectId, code: node.code } }, requestId);
        return node;
      } catch (e) {
        rethrowUnique(e, 'WBS code already exists in this project');
      }
    });
  }

  async updateWbsNode(ctx: AuthContext, nodeId: string, dto: UpdateWbsNodeDto, requestId?: string) {
    const node = await this.prisma.projectWbsNode.findFirst({
      where: { id: nodeId, organizationId: ctx.organizationId },
    });
    if (!node) throw new NotFoundException('WBS node not found');
    await this.findOpenProject(ctx, node.projectId);

    return this.prisma.$transaction(async (tx) => {
      if (dto.parentId !== undefined && dto.parentId !== node.parentId) {
        if (dto.parentId !== null) {
          // Reject cycles: walk up from the new parent; hitting the node itself means a cycle.
          let cursor: string | null = dto.parentId;
          const seen = new Set<string>();
          while (cursor) {
            if (cursor === nodeId) throw new BadRequestException('WBS parent cycle detected');
            if (seen.has(cursor)) break;
            seen.add(cursor);
            const parentRow: { parentId: string | null; projectId: string } | null = await tx.projectWbsNode.findFirst({
              where: { id: cursor, organizationId: ctx.organizationId },
              select: { parentId: true, projectId: true },
            });
            if (!parentRow) throw new BadRequestException('Parent WBS node not found');
            if (parentRow.projectId !== node.projectId) {
              throw new BadRequestException('Parent WBS node belongs to another project');
            }
            cursor = parentRow.parentId;
          }
        }
      }
      try {
        const updated = await tx.projectWbsNode.update({
          where: { id: nodeId },
          data: {
            code: dto.code,
            name: dto.name,
            description: dto.description,
            nodeType: dto.nodeType,
            parentId: dto.parentId,
            sortOrder: dto.sortOrder,
            ownerUserId: dto.ownerUserId,
            plannedStartDate: toDate(dto.plannedStartDate),
            plannedEndDate: toDate(dto.plannedEndDate),
            effortHours: optDec(dto.effortHours),
            completionCriteria: dto.completionCriteria,
          },
        });
        await this.log(tx, ctx, 'projects.wbs.update', 'project_wbs_node', nodeId, { after: dto as Record<string, unknown> }, requestId);
        return updated;
      } catch (e) {
        rethrowUnique(e, 'WBS code already exists in this project');
      }
    });
  }

  /** Hard delete; refused while the node has children, tasks or deliverables. */
  async deleteWbsNode(ctx: AuthContext, nodeId: string, requestId?: string) {
    const node = await this.prisma.projectWbsNode.findFirst({
      where: { id: nodeId, organizationId: ctx.organizationId },
      include: { _count: { select: { children: true, tasks: true, deliverables: true } } },
    });
    if (!node) throw new NotFoundException('WBS node not found');
    await this.findOpenProject(ctx, node.projectId);
    if (node._count.children || node._count.tasks || node._count.deliverables) {
      throw new ConflictException('WBS node has children, tasks or deliverables and cannot be deleted');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.projectWbsNode.delete({ where: { id: nodeId } });
      await this.log(tx, ctx, 'projects.wbs.delete', 'project_wbs_node', nodeId, { before: { code: node.code } }, requestId);
    });
    return { deleted: true };
  }

  /* ───────────────────────── tasks ───────────────────────── */

  async listTasks(ctx: AuthContext, q: TaskListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.ProjectTaskWhereInput = {
      organizationId: ctx.organizationId,
      project: { deletedAt: null },
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.assigneeUserId ? { assigneeUserId: q.assigneeUserId } : {}),
      ...(q.wbsNodeId ? { wbsNodeId: q.wbsNodeId } : {}),
      ...(q.search ? { title: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.projectTask.count({ where }),
      this.prisma.projectTask.findMany({
        where,
        orderBy: [{ plannedEndDate: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          predecessors: { select: { id: true, predecessorId: true, dependencyType: true, lagDays: true } },
          successors: { select: { id: true, successorId: true, dependencyType: true, lagDays: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  private async findTask(ctx: AuthContext, id: string, tx?: Tx) {
    const task = await (tx ?? this.prisma).projectTask.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

  async createTask(ctx: AuthContext, dto: CreateTaskDto, requestId?: string) {
    const project = await this.findOpenProject(ctx, dto.projectId);
    return this.prisma.$transaction(async (tx) => {
      await this.assertWbsInProject(tx, ctx, project.id, dto.wbsNodeId);
      const number = await this.docs.next(ctx.organizationId, project.companyId, 'PROJECT_TASK', tx);
      const task = await tx.projectTask.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: project.companyId,
          projectId: project.id,
          wbsNodeId: dto.wbsNodeId,
          number,
          title: dto.title,
          description: dto.description,
          assigneeUserId: dto.assigneeUserId,
          priority: dto.priority,
          plannedStartDate: toDate(dto.plannedStartDate),
          plannedEndDate: toDate(dto.plannedEndDate),
          estimateHours: optDec(dto.estimateHours),
          notes: dto.notes,
        },
      });
      await this.recalcProgress(tx, project.id);
      await this.log(tx, ctx, 'projects.task.create', 'project_task', task.id, { after: { number, title: dto.title, projectId: project.id } }, requestId);
      return task;
    });
  }

  async updateTask(ctx: AuthContext, id: string, dto: UpdateTaskDto, requestId?: string) {
    const task = await this.findTask(ctx, id);
    if (task.status === 'DONE' || task.status === 'CANCELLED') {
      throw new BadRequestException(`Task is ${task.status} and cannot be changed`);
    }
    await this.findOpenProject(ctx, task.projectId);
    return this.prisma.$transaction(async (tx) => {
      await this.assertWbsInProject(tx, ctx, task.projectId, dto.wbsNodeId);
      const updated = await tx.projectTask.update({
        where: { id },
        data: {
          title: dto.title,
          wbsNodeId: dto.wbsNodeId,
          description: dto.description,
          assigneeUserId: dto.assigneeUserId,
          priority: dto.priority,
          plannedStartDate: toDate(dto.plannedStartDate),
          plannedEndDate: toDate(dto.plannedEndDate),
          estimateHours: optDec(dto.estimateHours),
          percentComplete: optDec(dto.percentComplete),
          notes: dto.notes,
        },
      });
      if (dto.percentComplete !== undefined) await this.recalcProgress(tx, task.projectId);
      await this.log(tx, ctx, 'projects.task.update', 'project_task', id, { after: dto as Record<string, unknown> }, requestId);
      return updated;
    });
  }

  async transitionTask(ctx: AuthContext, id: string, dto: TransitionTaskDto, requestId?: string) {
    const task = await this.findTask(ctx, id);
    assertTransition(
      PROJECT_TASK_TRANSITIONS,
      task.status as ProjectTaskStatusCode,
      dto.toStatus as ProjectTaskStatusCode,
      'task',
    );
    await this.findOpenProject(ctx, task.projectId);
    return this.prisma.$transaction(async (tx) => {
      const now = today();
      const updated = await tx.projectTask.update({
        where: { id },
        data: {
          status: dto.toStatus,
          ...(dto.toStatus === 'IN_PROGRESS' && !task.actualStartDate ? { actualStartDate: now } : {}),
          ...(dto.toStatus === 'DONE'
            ? { actualEndDate: now, percentComplete: d(100), actualStartDate: task.actualStartDate ?? now }
            : {}),
        },
      });
      await this.recalcProgress(tx, task.projectId);
      if (dto.toStatus === 'DONE') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.PROJECTS_TASK_COMPLETED,
          aggregateType: 'project_task',
          aggregateId: id,
          payload: { number: task.number, projectId: task.projectId },
          idempotencyKey: `projects.task_completed:${id}`,
          tx,
        });
      }
      await this.log(
        tx,
        ctx,
        'projects.task.transition',
        'project_task',
        id,
        { before: { status: task.status }, after: { status: dto.toStatus, reason: dto.reason } },
        requestId,
      );
      return updated;
    });
  }

  async createDependency(ctx: AuthContext, dto: CreateTaskDependencyDto, requestId?: string) {
    if (dto.predecessorId === dto.successorId) throw new BadRequestException('A task cannot depend on itself');
    const [pred, succ] = await Promise.all([
      this.findTask(ctx, dto.predecessorId),
      this.findTask(ctx, dto.successorId),
    ]);
    if (pred.projectId !== succ.projectId) {
      throw new BadRequestException('Tasks must belong to the same project');
    }
    await this.findOpenProject(ctx, pred.projectId);

    // Cycle check: the new edge pred -> succ closes a cycle iff pred is already reachable from succ.
    const edges = await this.prisma.projectTaskDependency.findMany({
      where: { projectId: pred.projectId },
      select: { predecessorId: true, successorId: true },
    });
    if (edges.some((e) => e.predecessorId === pred.id && e.successorId === succ.id)) {
      throw new ConflictException('Dependency already exists');
    }
    const adjacency = new Map<string, string[]>();
    for (const e of edges) {
      const list = adjacency.get(e.predecessorId) ?? [];
      list.push(e.successorId);
      adjacency.set(e.predecessorId, list);
    }
    const visited = new Set<string>([succ.id]);
    const queue = [succ.id];
    while (queue.length) {
      const cur = queue.shift() as string;
      if (cur === pred.id) throw new BadRequestException('Dependency would create a cycle');
      for (const next of adjacency.get(cur) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }

    return this.prisma.$transaction(async (tx) => {
      try {
        const dep = await tx.projectTaskDependency.create({
          data: {
            projectId: pred.projectId,
            predecessorId: pred.id,
            successorId: succ.id,
            dependencyType: dto.dependencyType,
            lagDays: dto.lagDays,
          },
        });
        await this.log(tx, ctx, 'projects.task.dependency.create', 'project_task_dependency', dep.id, { after: { predecessorId: pred.id, successorId: succ.id } }, requestId);
        return dep;
      } catch (e) {
        rethrowUnique(e, 'Dependency already exists');
      }
    });
  }

  async deleteDependency(ctx: AuthContext, id: string, requestId?: string) {
    const dep = await this.prisma.projectTaskDependency.findFirst({
      where: { id, predecessor: { organizationId: ctx.organizationId } },
    });
    if (!dep) throw new NotFoundException('Dependency not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.projectTaskDependency.delete({ where: { id } });
      await this.log(tx, ctx, 'projects.task.dependency.delete', 'project_task_dependency', id, {}, requestId);
    });
    return { deleted: true };
  }

  /* ───────────────────────── milestones ───────────────────────── */

  async createMilestone(ctx: AuthContext, projectId: string, dto: CreateMilestoneDto, requestId?: string) {
    await this.findOpenProject(ctx, projectId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectMilestone.create({
        data: {
          organizationId: ctx.organizationId,
          projectId,
          name: dto.name,
          plannedDate: new Date(dto.plannedDate),
          description: dto.description,
          ownerUserId: dto.ownerUserId,
          acceptanceCriteria: dto.acceptanceCriteria,
        },
      });
      await this.log(tx, ctx, 'projects.milestone.create', 'project_milestone', row.id, { after: { projectId, name: dto.name } }, requestId);
      return row;
    });
  }

  private async findMilestone(ctx: AuthContext, id: string) {
    const row = await this.prisma.projectMilestone.findFirst({
      where: { id, organizationId: ctx.organizationId, project: { deletedAt: null } },
    });
    if (!row) throw new NotFoundException('Milestone not found');
    return row;
  }

  async updateMilestone(ctx: AuthContext, id: string, dto: UpdateMilestoneDto, requestId?: string) {
    const existing = await this.findMilestone(ctx, id);
    if (existing.reached) throw new BadRequestException('Milestone already reached');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectMilestone.update({
        where: { id },
        data: {
          name: dto.name,
          plannedDate: toDate(dto.plannedDate),
          description: dto.description,
          ownerUserId: dto.ownerUserId,
          acceptanceCriteria: dto.acceptanceCriteria,
        },
      });
      await this.log(tx, ctx, 'projects.milestone.update', 'project_milestone', id, { after: dto as Record<string, unknown> }, requestId);
      return row;
    });
  }

  async reachMilestone(ctx: AuthContext, id: string, dto: ReachMilestoneDto, requestId?: string) {
    const existing = await this.findMilestone(ctx, id);
    if (existing.reached) throw new ConflictException('Milestone already reached');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectMilestone.update({
        where: { id },
        data: { reached: true, actualDate: toDate(dto.actualDate) ?? today() },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.PROJECTS_MILESTONE_REACHED,
        aggregateType: 'project_milestone',
        aggregateId: id,
        payload: { projectId: existing.projectId, name: existing.name },
        idempotencyKey: `projects.milestone_reached:${id}`,
        tx,
      });
      await this.log(tx, ctx, 'projects.milestone.reach', 'project_milestone', id, { after: { actualDate: row.actualDate } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── deliverables ───────────────────────── */

  async createDeliverable(ctx: AuthContext, projectId: string, dto: CreateDeliverableDto, requestId?: string) {
    await this.findOpenProject(ctx, projectId);
    return this.prisma.$transaction(async (tx) => {
      await this.assertWbsInProject(tx, ctx, projectId, dto.wbsNodeId);
      const row = await tx.projectDeliverable.create({
        data: {
          organizationId: ctx.organizationId,
          projectId,
          wbsNodeId: dto.wbsNodeId,
          name: dto.name,
          description: dto.description,
          ownerUserId: dto.ownerUserId,
          dueDate: toDate(dto.dueDate),
          acceptanceCriteria: dto.acceptanceCriteria,
        },
      });
      await this.log(tx, ctx, 'projects.deliverable.create', 'project_deliverable', row.id, { after: { projectId, name: dto.name } }, requestId);
      return row;
    });
  }

  private async findDeliverable(ctx: AuthContext, id: string) {
    const row = await this.prisma.projectDeliverable.findFirst({
      where: { id, organizationId: ctx.organizationId, project: { deletedAt: null } },
    });
    if (!row) throw new NotFoundException('Deliverable not found');
    return row;
  }

  async updateDeliverable(ctx: AuthContext, id: string, dto: UpdateDeliverableDto, requestId?: string) {
    const existing = await this.findDeliverable(ctx, id);
    if (existing.status === 'COMPLETED') throw new BadRequestException('Deliverable already completed');
    return this.prisma.$transaction(async (tx) => {
      await this.assertWbsInProject(tx, ctx, existing.projectId, dto.wbsNodeId);
      const row = await tx.projectDeliverable.update({
        where: { id },
        data: {
          name: dto.name,
          wbsNodeId: dto.wbsNodeId,
          description: dto.description,
          ownerUserId: dto.ownerUserId,
          dueDate: toDate(dto.dueDate),
          acceptanceCriteria: dto.acceptanceCriteria,
        },
      });
      await this.log(tx, ctx, 'projects.deliverable.update', 'project_deliverable', id, { after: dto as Record<string, unknown> }, requestId);
      return row;
    });
  }

  async completeDeliverable(ctx: AuthContext, id: string, requestId?: string) {
    const existing = await this.findDeliverable(ctx, id);
    if (existing.status === 'COMPLETED') throw new ConflictException('Deliverable already completed');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectDeliverable.update({
        where: { id },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
      await this.log(tx, ctx, 'projects.deliverable.complete', 'project_deliverable', id, { after: { status: 'COMPLETED' } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── resources ───────────────────────── */

  async listAllocations(ctx: AuthContext, projectId: string) {
    await this.findProject(ctx, projectId);
    const rows = await this.prisma.projectResourceAllocation.findMany({
      where: { projectId, organizationId: ctx.organizationId },
      orderBy: { createdAt: 'asc' },
    });
    const approved = await this.prisma.projectTimesheet.groupBy({
      by: ['userId'],
      where: { projectId, organizationId: ctx.organizationId, status: 'APPROVED' },
      _sum: { hours: true },
    });
    const hoursByUser = new Map(approved.map((r) => [r.userId, r._sum.hours ?? d(0)]));
    return rows.map((r) => ({ ...r, approvedHours: hoursByUser.get(r.userId) ?? d(0) }));
  }

  async createAllocation(ctx: AuthContext, projectId: string, dto: CreateAllocationDto, requestId?: string) {
    const project = await this.findOpenProject(ctx, projectId);
    this.assertDateRange(dto.startDate, dto.endDate);
    return this.prisma.$transaction(async (tx) => {
      try {
        const row = await tx.projectResourceAllocation.create({
          data: {
            organizationId: ctx.organizationId,
            companyId: project.companyId,
            projectId,
            userId: dto.userId,
            roleName: dto.roleName,
            plannedHours: optDec(dto.plannedHours),
            allocatedHours: optDec(dto.allocatedHours),
            startDate: toDate(dto.startDate),
            endDate: toDate(dto.endDate),
            hourlyCost: optDec(dto.hourlyCost),
          },
        });
        await this.log(tx, ctx, 'projects.allocation.create', 'project_resource_allocation', row.id, { after: { projectId, userId: dto.userId } }, requestId);
        return row;
      } catch (e) {
        rethrowUnique(e, 'Allocation already exists for this user/role');
      }
    });
  }

  async updateAllocation(ctx: AuthContext, id: string, dto: UpdateAllocationDto, requestId?: string) {
    const existing = await this.prisma.projectResourceAllocation.findFirst({
      where: { id, organizationId: ctx.organizationId, project: { deletedAt: null } },
    });
    if (!existing) throw new NotFoundException('Allocation not found');
    this.assertDateRange(dto.startDate, dto.endDate);
    return this.prisma.$transaction(async (tx) => {
      try {
        const row = await tx.projectResourceAllocation.update({
          where: { id },
          data: {
            roleName: dto.roleName,
            plannedHours: optDec(dto.plannedHours),
            allocatedHours: optDec(dto.allocatedHours),
            startDate: toDate(dto.startDate),
            endDate: toDate(dto.endDate),
            hourlyCost: optDec(dto.hourlyCost),
          },
        });
        await this.log(tx, ctx, 'projects.allocation.update', 'project_resource_allocation', id, { after: dto as Record<string, unknown> }, requestId);
        return row;
      } catch (e) {
        rethrowUnique(e, 'Allocation already exists for this user/role');
      }
    });
  }

  private assertDateRange(start?: string, end?: string) {
    if (start && end && new Date(end) < new Date(start)) {
      throw new BadRequestException('endDate must be on or after startDate');
    }
  }

  /* ───────────────────────── timesheets ───────────────────────── */

  async listTimesheets(ctx: AuthContext, q: TimesheetListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.ProjectTimesheetWhereInput = {
      organizationId: ctx.organizationId,
      project: { deletedAt: null },
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.taskId ? { taskId: q.taskId } : {}),
      ...(q.userId ? { userId: q.userId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.from || q.to
        ? { workDate: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.projectTimesheet.count({ where }),
      this.prisma.projectTimesheet.findMany({
        where,
        orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  private async findTimesheet(ctx: AuthContext, id: string, tx?: Tx) {
    const row = await (tx ?? this.prisma).projectTimesheet.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!row) throw new NotFoundException('Timesheet not found');
    return row;
  }

  private async assertTaskInProject(ctx: AuthContext, projectId: string, taskId?: string | null) {
    if (!taskId) return;
    const task = await this.prisma.projectTask.findFirst({
      where: { id: taskId, projectId, organizationId: ctx.organizationId },
      select: { id: true },
    });
    if (!task) throw new BadRequestException('Task does not belong to this project');
  }

  async createTimesheet(ctx: AuthContext, dto: CreateTimesheetDto, requestId?: string) {
    const project = await this.findOpenProject(ctx, dto.projectId);
    await this.assertTaskInProject(ctx, project.id, dto.taskId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectTimesheet.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: project.companyId,
          projectId: project.id,
          taskId: dto.taskId,
          userId: dto.userId ?? ctx.userId,
          workDate: new Date(dto.workDate),
          hours: d(dto.hours),
          description: dto.description,
          activityType: dto.activityType,
        },
      });
      await this.log(tx, ctx, 'projects.timesheet.create', 'project_timesheet', row.id, { after: { projectId: project.id, hours: dto.hours } }, requestId);
      return row;
    });
  }

  async updateTimesheet(ctx: AuthContext, id: string, dto: UpdateTimesheetDto, requestId?: string) {
    const ts = await this.findTimesheet(ctx, id);
    if (ts.status !== 'DRAFT' && ts.status !== 'REJECTED') {
      throw new BadRequestException('Only DRAFT or REJECTED timesheets can be edited');
    }
    await this.assertTaskInProject(ctx, ts.projectId, dto.taskId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectTimesheet.update({
        where: { id },
        data: {
          taskId: dto.taskId,
          workDate: toDate(dto.workDate),
          hours: optDec(dto.hours),
          description: dto.description,
          activityType: dto.activityType,
          // Editing a rejected sheet reopens it as DRAFT (TIMESHEET_TRANSITIONS: REJECTED -> DRAFT)
          ...(ts.status === 'REJECTED' ? { status: 'DRAFT' as const, rejectionReason: null } : {}),
        },
      });
      await this.log(tx, ctx, 'projects.timesheet.update', 'project_timesheet', id, { after: dto as Record<string, unknown> }, requestId);
      return row;
    });
  }

  async submitTimesheet(ctx: AuthContext, id: string, requestId?: string) {
    const ts = await this.findTimesheet(ctx, id);
    assertTransition(TIMESHEET_TRANSITIONS, ts.status as TimesheetStatusCode, 'SUBMITTED', 'timesheet');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectTimesheet.update({
        where: { id },
        data: { status: 'SUBMITTED', submittedAt: new Date(), rejectionReason: null },
      });
      await this.log(tx, ctx, 'projects.timesheet.submit', 'project_timesheet', id, { after: { status: 'SUBMITTED' } }, requestId);
      return row;
    });
  }

  async approveTimesheet(ctx: AuthContext, id: string, requestId?: string) {
    const ts = await this.findTimesheet(ctx, id);
    assertTransition(TIMESHEET_TRANSITIONS, ts.status as TimesheetStatusCode, 'APPROVED', 'timesheet');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectTimesheet.update({
        where: { id },
        data: { status: 'APPROVED', approvedAt: new Date(), approvedById: ctx.userId },
      });
      if (ts.taskId) {
        await tx.projectTask.update({
          where: { id: ts.taskId },
          data: { actualHours: { increment: ts.hours } },
        });
      }
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.PROJECTS_TIMESHEET_APPROVED,
        aggregateType: 'project_timesheet',
        aggregateId: id,
        payload: {
          projectId: ts.projectId,
          taskId: ts.taskId,
          userId: ts.userId,
          hours: ts.hours.toString(),
          workDate: ts.workDate,
        },
        idempotencyKey: `projects.timesheet_approved:${id}`,
        tx,
      });
      await this.log(tx, ctx, 'projects.timesheet.approve', 'project_timesheet', id, { after: { status: 'APPROVED' } }, requestId);
      return row;
    });
  }

  async rejectTimesheet(ctx: AuthContext, id: string, dto: RejectTimesheetDto, requestId?: string) {
    const ts = await this.findTimesheet(ctx, id);
    assertTransition(TIMESHEET_TRANSITIONS, ts.status as TimesheetStatusCode, 'REJECTED', 'timesheet');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectTimesheet.update({
        where: { id },
        data: { status: 'REJECTED', rejectionReason: dto.reason },
      });
      await this.log(tx, ctx, 'projects.timesheet.reject', 'project_timesheet', id, { after: { status: 'REJECTED', reason: dto.reason } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── budgets ───────────────────────── */

  async listBudgets(ctx: AuthContext, projectId: string) {
    await this.findProject(ctx, projectId);
    const budgets = await this.prisma.projectBudget.findMany({
      where: { projectId, organizationId: ctx.organizationId },
      orderBy: { version: 'desc' },
      include: { lines: true, revisions: { orderBy: { createdAt: 'desc' } } },
    });
    return budgets.map((b) => {
      const actual = b.lines.reduce((acc, l) => acc.plus(l.actualAmount), d(0));
      return { ...b, totalActual: actual, variance: b.totalPlanned.minus(actual) };
    });
  }

  private sumLines(lines: BudgetLineDto[]): Prisma.Decimal {
    return lines.reduce((acc, l) => acc.plus(d(l.plannedAmount)), d(0));
  }

  async createBudget(ctx: AuthContext, projectId: string, dto: CreateBudgetDto, requestId?: string) {
    const project = await this.findOpenProject(ctx, projectId);
    return this.prisma.$transaction(async (tx) => {
      const last = await tx.projectBudget.aggregate({ where: { projectId }, _max: { version: true } });
      const version = (last._max.version ?? 0) + 1;
      const total = dto.lines?.length ? this.sumLines(dto.lines) : d(dto.totalPlanned ?? 0);
      await tx.projectBudget.updateMany({ where: { projectId, isActive: true }, data: { isActive: false } });
      const budget = await tx.projectBudget.create({
        data: {
          organizationId: ctx.organizationId,
          projectId,
          version,
          name: dto.name,
          totalPlanned: total,
          currency: (dto.currency ?? project.currency).toUpperCase(),
          notes: dto.notes,
          isActive: true,
          createdById: ctx.userId,
          lines: {
            create: (dto.lines ?? []).map((l) => ({
              category: l.category,
              costCenterId: l.costCenterId,
              plannedAmount: d(l.plannedAmount),
              actualAmount: d(l.actualAmount ?? 0),
              notes: l.notes,
            })),
          },
        },
        include: { lines: true },
      });
      await tx.project.update({ where: { id: projectId }, data: { budgetAmount: total } });
      await this.log(tx, ctx, 'projects.budget.create', 'project_budget', budget.id, { after: { projectId, version, total: total.toString() } }, requestId);
      return budget;
    });
  }

  async reviseBudget(ctx: AuthContext, budgetId: string, dto: ReviseBudgetDto, requestId?: string) {
    const budget = await this.prisma.projectBudget.findFirst({
      where: { id: budgetId, organizationId: ctx.organizationId, project: { deletedAt: null } },
    });
    if (!budget) throw new NotFoundException('Budget not found');
    await this.findOpenProject(ctx, budget.projectId);
    if (!budget.isActive) throw new BadRequestException('Only the active budget can be revised');
    const newTotal = d(dto.newTotal);
    if (dto.lines?.length && !this.sumLines(dto.lines).equals(newTotal)) {
      throw new BadRequestException('Sum of line plannedAmount must equal newTotal');
    }
    return this.prisma.$transaction(async (tx) => {
      const revision = await tx.projectBudgetRevision.create({
        data: {
          budgetId,
          reason: dto.reason,
          previousTotal: budget.totalPlanned,
          newTotal,
          revisedById: ctx.userId,
        },
      });
      if (dto.lines) {
        await tx.projectBudgetLine.deleteMany({ where: { budgetId } });
        if (dto.lines.length) {
          await tx.projectBudgetLine.createMany({
            data: dto.lines.map((l) => ({
              budgetId,
              category: l.category,
              costCenterId: l.costCenterId,
              plannedAmount: d(l.plannedAmount),
              actualAmount: d(l.actualAmount ?? 0),
              notes: l.notes,
            })),
          });
        }
      }
      const updated = await tx.projectBudget.update({
        where: { id: budgetId },
        data: { totalPlanned: newTotal },
        include: { lines: true, revisions: { orderBy: { createdAt: 'desc' } } },
      });
      await tx.project.update({ where: { id: budget.projectId }, data: { budgetAmount: newTotal } });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.PROJECTS_BUDGET_REVISED,
        aggregateType: 'project_budget',
        aggregateId: budgetId,
        payload: {
          projectId: budget.projectId,
          previousTotal: budget.totalPlanned.toString(),
          newTotal: newTotal.toString(),
          reason: dto.reason,
        },
        idempotencyKey: `projects.budget_revised:${revision.id}`,
        tx,
      });
      await this.log(
        tx,
        ctx,
        'projects.budget.revise',
        'project_budget',
        budgetId,
        { before: { total: budget.totalPlanned.toString() }, after: { total: newTotal.toString(), reason: dto.reason } },
        requestId,
      );
      return updated;
    });
  }

  /* ───────────────────────── risks ───────────────────────── */

  async createRisk(ctx: AuthContext, projectId: string, dto: CreateRiskDto, requestId?: string) {
    await this.findOpenProject(ctx, projectId);
    const probability = dto.probability ?? 1;
    const impact = dto.impact ?? 1;
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectRisk.create({
        data: {
          organizationId: ctx.organizationId,
          projectId,
          title: dto.title,
          description: dto.description,
          probability,
          impact,
          severity: probability * impact,
          mitigation: dto.mitigation,
          ownerUserId: dto.ownerUserId,
        },
      });
      await this.log(tx, ctx, 'projects.risk.create', 'project_risk', row.id, { after: { projectId, title: dto.title } }, requestId);
      return row;
    });
  }

  private async findRisk(ctx: AuthContext, id: string) {
    const row = await this.prisma.projectRisk.findFirst({
      where: { id, organizationId: ctx.organizationId, project: { deletedAt: null } },
    });
    if (!row) throw new NotFoundException('Risk not found');
    return row;
  }

  async updateRisk(ctx: AuthContext, id: string, dto: UpdateRiskDto, requestId?: string) {
    const risk = await this.findRisk(ctx, id);
    const probability = dto.probability ?? risk.probability;
    const impact = dto.impact ?? risk.impact;
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectRisk.update({
        where: { id },
        data: {
          title: dto.title,
          description: dto.description,
          probability,
          impact,
          severity: probability * impact,
          mitigation: dto.mitigation,
          ownerUserId: dto.ownerUserId,
        },
      });
      await this.log(tx, ctx, 'projects.risk.update', 'project_risk', id, { after: dto as Record<string, unknown> }, requestId);
      return row;
    });
  }

  async transitionRisk(ctx: AuthContext, id: string, dto: TransitionRiskDto, requestId?: string) {
    const risk = await this.findRisk(ctx, id);
    assertTransition(RISK_TRANSITIONS, risk.status, dto.toStatus, 'risk');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectRisk.update({ where: { id }, data: { status: dto.toStatus } });
      await this.log(tx, ctx, 'projects.risk.transition', 'project_risk', id, { before: { status: risk.status }, after: { status: dto.toStatus } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── issues ───────────────────────── */

  async createIssue(ctx: AuthContext, projectId: string, dto: CreateIssueDto, requestId?: string) {
    await this.findOpenProject(ctx, projectId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectIssue.create({
        data: {
          organizationId: ctx.organizationId,
          projectId,
          title: dto.title,
          description: dto.description,
          ownerUserId: dto.ownerUserId,
        },
      });
      await this.log(tx, ctx, 'projects.issue.create', 'project_issue', row.id, { after: { projectId, title: dto.title } }, requestId);
      return row;
    });
  }

  private async findIssue(ctx: AuthContext, id: string) {
    const row = await this.prisma.projectIssue.findFirst({
      where: { id, organizationId: ctx.organizationId, project: { deletedAt: null } },
    });
    if (!row) throw new NotFoundException('Issue not found');
    return row;
  }

  async updateIssue(ctx: AuthContext, id: string, dto: UpdateIssueDto, requestId?: string) {
    await this.findIssue(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectIssue.update({
        where: { id },
        data: { title: dto.title, description: dto.description, ownerUserId: dto.ownerUserId },
      });
      await this.log(tx, ctx, 'projects.issue.update', 'project_issue', id, { after: dto as Record<string, unknown> }, requestId);
      return row;
    });
  }

  async transitionIssue(ctx: AuthContext, id: string, dto: TransitionIssueDto, requestId?: string) {
    const issue = await this.findIssue(ctx, id);
    assertTransition(ISSUE_TRANSITIONS, issue.status, dto.toStatus, 'issue');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectIssue.update({ where: { id }, data: { status: dto.toStatus } });
      await this.log(tx, ctx, 'projects.issue.transition', 'project_issue', id, { before: { status: issue.status }, after: { status: dto.toStatus } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── change requests ───────────────────────── */

  async createChangeRequest(ctx: AuthContext, projectId: string, dto: CreateChangeRequestDto, requestId?: string) {
    await this.findOpenProject(ctx, projectId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectChangeRequest.create({
        data: {
          organizationId: ctx.organizationId,
          projectId,
          title: dto.title,
          justification: dto.justification,
          impactScope: dto.impactScope,
          impactSchedule: dto.impactSchedule,
          impactBudget: optDec(dto.impactBudget),
          requestedById: ctx.userId,
        },
      });
      await this.log(tx, ctx, 'projects.change_request.create', 'project_change_request', row.id, { after: { projectId, title: dto.title } }, requestId);
      return row;
    });
  }

  private async findChangeRequest(ctx: AuthContext, id: string) {
    const row = await this.prisma.projectChangeRequest.findFirst({
      where: { id, organizationId: ctx.organizationId, project: { deletedAt: null } },
    });
    if (!row) throw new NotFoundException('Change request not found');
    return row;
  }

  async updateChangeRequest(ctx: AuthContext, id: string, dto: UpdateChangeRequestDto, requestId?: string) {
    const cr = await this.findChangeRequest(ctx, id);
    if (cr.status !== 'DRAFT') throw new BadRequestException('Only DRAFT change requests can be edited');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectChangeRequest.update({
        where: { id },
        data: {
          title: dto.title,
          justification: dto.justification,
          impactScope: dto.impactScope,
          impactSchedule: dto.impactSchedule,
          impactBudget: optDec(dto.impactBudget),
        },
      });
      await this.log(tx, ctx, 'projects.change_request.update', 'project_change_request', id, { after: dto as Record<string, unknown> }, requestId);
      return row;
    });
  }

  async transitionChangeRequest(ctx: AuthContext, id: string, dto: TransitionChangeRequestDto, requestId?: string) {
    const cr = await this.findChangeRequest(ctx, id);
    assertTransition(CHANGE_TRANSITIONS, cr.status, dto.toStatus, 'change request');
    const decided = dto.toStatus === 'APPROVED' || dto.toStatus === 'REJECTED';
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.projectChangeRequest.update({
        where: { id },
        data: {
          status: dto.toStatus,
          ...(decided ? { decidedById: ctx.userId, decidedAt: new Date() } : {}),
        },
      });
      await this.log(tx, ctx, 'projects.change_request.transition', 'project_change_request', id, { before: { status: cr.status }, after: { status: dto.toStatus } }, requestId);
      return row;
    });
  }

  /* ───────────────────────── schedule ───────────────────────── */

  /** Gantt-like payload: tasks + milestones + dependency edges + overall date range. */
  async getSchedule(ctx: AuthContext, projectId: string) {
    const project = await this.findProject(ctx, projectId);
    const [tasks, milestones, dependencies] = await Promise.all([
      this.prisma.projectTask.findMany({
        where: { projectId, organizationId: ctx.organizationId },
        orderBy: [{ plannedStartDate: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          number: true,
          title: true,
          wbsNodeId: true,
          assigneeUserId: true,
          status: true,
          priority: true,
          plannedStartDate: true,
          plannedEndDate: true,
          actualStartDate: true,
          actualEndDate: true,
          percentComplete: true,
          estimateHours: true,
          actualHours: true,
        },
      }),
      this.prisma.projectMilestone.findMany({
        where: { projectId, organizationId: ctx.organizationId },
        orderBy: { plannedDate: 'asc' },
      }),
      this.prisma.projectTaskDependency.findMany({ where: { projectId } }),
    ]);

    const t0 = today();
    const dates: Date[] = [];
    if (project.plannedStartDate) dates.push(project.plannedStartDate);
    if (project.plannedEndDate) dates.push(project.plannedEndDate);
    for (const t of tasks) {
      if (t.plannedStartDate) dates.push(t.plannedStartDate);
      if (t.plannedEndDate) dates.push(t.plannedEndDate);
    }
    for (const m of milestones) dates.push(m.plannedDate);
    const times = dates.map((x) => x.getTime());

    return {
      project: {
        id: project.id,
        number: project.number,
        name: project.name,
        status: project.status,
        plannedStartDate: project.plannedStartDate,
        plannedEndDate: project.plannedEndDate,
        percentComplete: project.percentComplete,
      },
      range: times.length
        ? { start: new Date(Math.min(...times)), end: new Date(Math.max(...times)) }
        : { start: null, end: null },
      tasks: tasks.map((t) => ({
        ...t,
        overdue: OPEN_TASK.includes(t.status) && !!t.plannedEndDate && t.plannedEndDate < t0,
      })),
      milestones: milestones.map((m) => ({ ...m, late: !m.reached && m.plannedDate < t0 })),
      dependencies,
    };
  }
}
