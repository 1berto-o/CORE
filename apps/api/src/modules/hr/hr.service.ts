import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EVENT_TYPES,
  HR_CANDIDATE_TRANSITIONS,
  HR_EMPLOYMENT_TRANSITIONS,
  HR_LEAVE_TRANSITIONS,
  HR_REQUISITION_TRANSITIONS,
  PERMISSIONS,
} from '@core/contracts';
import { HrEmploymentStatus, HrMovementType, Prisma } from '@prisma/client';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { d } from '../../common/commercial/money';
import { buildPagination, normalizePagination } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  AdmitEmployeeDto,
  AllocationListQueryDto,
  CandidateListQueryDto,
  CompetencyListQueryDto,
  ConvertCandidateDto,
  CreateAssessmentDto,
  CreateCandidateDto,
  CreateCompetencyDto,
  CreateDepartmentDto,
  CreateDevelopmentPlanDto,
  CreateEmployeeDocumentDto,
  CreateEmployeeDto,
  CreateHrAllocationDto,
  CreateInterviewDto,
  CreateJobRoleDto,
  CreateLeaveRequestDto,
  CreatePositionDto,
  CreateRequisitionDto,
  CreateWorkScheduleDto,
  DepartmentListQueryDto,
  DevelopmentPlanListQueryDto,
  EmployeeListQueryDto,
  HrReportQueryDto,
  JobRoleListQueryDto,
  LeaveDecisionDto,
  LeaveListQueryDto,
  MoveEmployeeDto,
  OpeningListQueryDto,
  PositionListQueryDto,
  RejectLeaveDto,
  RequisitionListQueryDto,
  SetEmployeeCompetencyDto,
  SetJobRoleCompetenciesDto,
  TerminateEmployeeDto,
  TransitionCandidateDto,
  TransitionRequisitionDto,
  UpdateCompetencyDto,
  UpdateDepartmentDto,
  UpdateDevelopmentPlanDto,
  UpdateEmployeeDto,
  UpdateHrAllocationDto,
  UpdateInterviewDto,
  UpdateJobRoleDto,
  UpdatePositionDto,
  UpdateRequisitionDto,
  UpdateWorkScheduleDto,
  WorkScheduleListQueryDto,
} from './dto/hr.dto';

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

/** Employment statuses that occupy a position slot. */
const OCCUPYING: HrEmploymentStatus[] = ['ACTIVE', 'ON_LEAVE', 'SUSPENDED'];
const MS_DAY = 86_400_000;
/** Sum of allocationPct above which a warning is returned / the request is rejected. */
const ALLOCATION_WARN_PCT = 100;
const ALLOCATION_HARD_LIMIT_PCT = 150;

const COMPETENCY_LEVEL_MAX = 5;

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

function normalizeCpf(value?: string | null): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1+$/.test(digits)) {
    throw new BadRequestException('Invalid CPF');
  }
  return digits;
}

function rethrowUnique(e: unknown, message: string): never {
  if (typeof e === 'object' && e && 'code' in e && (e as { code: string }).code === 'P2002') {
    throw new ConflictException(message);
  }
  throw e;
}

function daysInclusive(start: Date, end: Date): number {
  return Math.floor((end.getTime() - start.getTime()) / MS_DAY) + 1;
}

function assertDateRange(start?: string | Date | null, end?: string | Date | null, label = 'Period') {
  if (start && end && new Date(end).getTime() < new Date(start).getTime()) {
    throw new BadRequestException(`${label}: end date must be on or after start date`);
  }
}

/** Fields that drive organisational movements (never contain compensation values). */
const ORG_FIELD_MOVEMENT: Record<string, HrMovementType> = {
  jobRoleId: 'ROLE_CHANGE',
  positionId: 'ROLE_CHANGE',
  departmentId: 'DEPARTMENT_TRANSFER',
  managerId: 'MANAGER_CHANGE',
  branchId: 'BRANCH_CHANGE',
  workScheduleId: 'SCHEDULE_CHANGE',
};

type OrgPatch = Partial<
  Record<'jobRoleId' | 'positionId' | 'departmentId' | 'managerId' | 'branchId' | 'workScheduleId', string | null>
>;

type AllocInterval = { start: Date | null; end: Date | null; pct: Prisma.Decimal };

/**
 * Peak concurrent allocation (sum of pct) within the window of the candidate interval,
 * considering all existing overlapping intervals plus the candidate itself.
 */
function peakAllocation(existing: AllocInterval[], candidate: AllocInterval): Prisma.Decimal {
  const all = [...existing, candidate];
  const lo = candidate.start ? candidate.start.getTime() : -Infinity;
  const hi = candidate.end ? candidate.end.getTime() : Infinity;
  const points = new Set<number>([lo]);
  for (const i of existing) {
    const s = i.start ? i.start.getTime() : -Infinity;
    if (s >= lo && s <= hi) points.add(s);
  }
  let peak = d(0);
  for (const p of points) {
    let sum = d(0);
    for (const i of all) {
      const s = i.start ? i.start.getTime() : -Infinity;
      const e = i.end ? i.end.getTime() : Infinity;
      if (s <= p && e >= p) sum = sum.plus(i.pct);
    }
    if (sum.greaterThan(peak)) peak = sum;
  }
  return peak;
}

@Injectable()
export class HrService {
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

  private canSeeCompensation(ctx: AuthContext): boolean {
    return !!ctx.permissions?.includes(PERMISSIONS.HR_EMPLOYEES_COMPENSATION_READ);
  }

  private canSeePersonalDocuments(ctx: AuthContext): boolean {
    return !!ctx.permissions?.includes(PERMISSIONS.HR_EMPLOYEES_DOCUMENTS_READ);
  }

  private assertCompensation(ctx: AuthContext) {
    if (!this.canSeeCompensation(ctx)) {
      throw new ForbiddenException(`Missing permissions: ${PERMISSIONS.HR_EMPLOYEES_COMPENSATION_READ}`);
    }
  }

  private stripSalary<T extends { baseSalary?: unknown; documentCpf?: unknown }>(ctx: AuthContext, row: T): T {
    const copy = { ...row };
    if (!this.canSeeCompensation(ctx)) delete copy.baseSalary;
    if (!this.canSeePersonalDocuments(ctx)) delete copy.documentCpf;
    return copy;
  }

  private async assertCostCenter(db: Tx | PrismaService, ctx: AuthContext, costCenterId?: string | null) {
    if (!costCenterId) return;
    const cc = await db.costCenter.findFirst({
      where: { id: costCenterId, organizationId: ctx.organizationId },
      select: { id: true },
    });
    if (!cc) throw new BadRequestException('Cost center not found');
  }

  private async assertCompany(ctx: AuthContext, companyId: string) {
    const c = await this.prisma.company.findFirst({
      where: { id: companyId, organizationId: ctx.organizationId },
      select: { id: true },
    });
    if (!c) throw new BadRequestException('Company not found');
  }

  private async assertBranch(db: Tx | PrismaService, ctx: AuthContext, branchId?: string | null) {
    if (!branchId) return;
    const b = await db.branch.findFirst({
      where: { id: branchId, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!b) throw new BadRequestException('Branch not found');
  }

  private async assertDepartment(db: Tx | PrismaService, ctx: AuthContext, id?: string | null) {
    if (!id) return;
    const r = await db.hrDepartment.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!r) throw new BadRequestException('Department not found');
  }

  private async assertJobRole(db: Tx | PrismaService, ctx: AuthContext, id?: string | null) {
    if (!id) return;
    const r = await db.hrJobRole.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!r) throw new BadRequestException('Job role not found');
  }

  private async assertPosition(db: Tx | PrismaService, ctx: AuthContext, id?: string | null) {
    if (!id) return;
    const r = await db.hrPosition.findFirst({
      where: { id, organizationId: ctx.organizationId },
      select: { id: true, status: true },
    });
    if (!r) throw new BadRequestException('Position not found');
    if (r.status === 'CLOSED') throw new BadRequestException('Position is closed');
  }

  private async assertSchedule(db: Tx | PrismaService, ctx: AuthContext, id?: string | null) {
    if (!id) return;
    const r = await db.hrWorkSchedule.findFirst({
      where: { id, organizationId: ctx.organizationId },
      select: { id: true },
    });
    if (!r) throw new BadRequestException('Work schedule not found');
  }

  private async assertManager(db: Tx | PrismaService, ctx: AuthContext, managerId?: string | null, selfId?: string) {
    if (!managerId) return;
    if (selfId && managerId === selfId) throw new BadRequestException('Employee cannot manage themselves');
    const m = await db.hrEmployee.findFirst({
      where: { id: managerId, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true, employmentStatus: true },
    });
    if (!m) throw new BadRequestException('Manager not found');
    if (m.employmentStatus === 'TERMINATED') throw new BadRequestException('Manager is terminated');
    if (selfId) {
      // reject reporting cycles: walk up the manager chain
      const seen = new Set<string>([managerId]);
      let cursor: string | null = managerId;
      while (cursor) {
        const row: { managerId: string | null } | null = await db.hrEmployee.findFirst({
          where: { id: cursor, organizationId: ctx.organizationId },
          select: { managerId: true },
        });
        cursor = row?.managerId ?? null;
        if (cursor === selfId) throw new BadRequestException('Manager hierarchy cycle detected');
        if (cursor && seen.has(cursor)) break;
        if (cursor) seen.add(cursor);
      }
    }
  }

  private async assertUserLink(db: Tx | PrismaService, ctx: AuthContext, userId?: string | null, selfId?: string) {
    if (!userId) return;
    const member = await db.organizationMembership.findFirst({
      where: { userId, organizationId: ctx.organizationId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!member) throw new BadRequestException('User is not an active member of this organization');
    const taken = await db.hrEmployee.findFirst({
      where: {
        organizationId: ctx.organizationId,
        userId,
        deletedAt: null,
        employmentStatus: { not: 'TERMINATED' },
        ...(selfId ? { id: { not: selfId } } : {}),
      },
      select: { id: true },
    });
    if (taken) throw new ConflictException('User is already linked to another employee');
  }

  private async findEmployee(ctx: AuthContext, id: string, db: Tx | PrismaService = this.prisma) {
    const emp = await db.hrEmployee.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!emp) throw new NotFoundException('Employee not found');
    return emp;
  }

  /** Recount occupying employees of a position and derive OPEN/FILLED. */
  private async syncPosition(tx: Tx, positionId?: string | null) {
    if (!positionId) return;
    const pos = await tx.hrPosition.findUnique({ where: { id: positionId } });
    if (!pos) return;
    const occupied = await tx.hrEmployee.count({
      where: { positionId, deletedAt: null, employmentStatus: { in: OCCUPYING } },
    });
    let status = pos.status;
    if (status === 'OPEN' || status === 'FILLED') status = occupied >= pos.headcount ? 'FILLED' : 'OPEN';
    await tx.hrPosition.update({ where: { id: positionId }, data: { occupiedCount: occupied, status } });
  }

  private async assertPositionCapacity(tx: Tx, positionId: string, excludeEmployeeId?: string) {
    const pos = await tx.hrPosition.findUniqueOrThrow({ where: { id: positionId } });
    if (pos.status === 'CLOSED' || pos.status === 'FROZEN') {
      throw new BadRequestException(`Position is ${pos.status}`);
    }
    const occupied = await tx.hrEmployee.count({
      where: {
        positionId,
        deletedAt: null,
        employmentStatus: { in: OCCUPYING },
        ...(excludeEmployeeId ? { id: { not: excludeEmployeeId } } : {}),
      },
    });
    if (occupied >= pos.headcount) throw new BadRequestException('Position headcount is full');
  }

  /**
   * Applies organisational changes (+ optional profile data) to an employee, recording one
   * HrEmployeeMovement per movement type that actually changed. Compensation values are never
   * stored in movements/audit.
   */
  private async applyEmployeeChanges(
    tx: Tx,
    ctx: AuthContext,
    emp: { id: string; employmentStatus: HrEmploymentStatus; positionId: string | null } & OrgPatch & {
        baseSalary?: Prisma.Decimal | null;
      },
    org: OrgPatch,
    profile: Prisma.HrEmployeeUncheckedUpdateInput,
    opts: { effectiveDate?: Date; reason?: string; forceType?: HrMovementType; salary?: number; requestId?: string },
  ) {
    const effectiveDate = opts.effectiveDate ?? today();
    const occupying = OCCUPYING.includes(emp.employmentStatus);
    const byType = new Map<HrMovementType, { before: Record<string, unknown>; after: Record<string, unknown> }>();
    const data: Prisma.HrEmployeeUncheckedUpdateInput = { ...profile };

    for (const key of Object.keys(ORG_FIELD_MOVEMENT) as Array<keyof OrgPatch>) {
      if (org[key] === undefined) continue;
      const before = (emp[key] as string | null | undefined) ?? null;
      const after = org[key] ?? null;
      if (before === after) continue;
      (data as Record<string, unknown>)[key] = after;
      const type = opts.forceType ?? ORG_FIELD_MOVEMENT[key];
      const entry = byType.get(type) ?? { before: {}, after: {} };
      entry.before[key] = before;
      entry.after[key] = after;
      byType.set(type, entry);
    }

    if (opts.salary !== undefined) {
      const next = d(opts.salary);
      if (!emp.baseSalary || !d(emp.baseSalary).equals(next)) {
        data.baseSalary = next;
        const type = opts.forceType ?? 'COMPENSATION_CHANGE';
        const entry = byType.get(type) ?? { before: {}, after: {} };
        entry.before.compensation = '[RESTRICTED]';
        entry.after.compensation = '[RESTRICTED]';
        byType.set(type, entry);
      }
    }

    const newPosition = org.positionId !== undefined ? org.positionId : emp.positionId;
    const positionChanged = newPosition !== emp.positionId;
    if (positionChanged && occupying && newPosition) {
      await this.assertPositionCapacity(tx, newPosition, emp.id);
    }

    if (Object.keys(data).length === 0) {
      return { employee: await tx.hrEmployee.findUniqueOrThrow({ where: { id: emp.id } }), movements: [] as string[] };
    }
    const employee = await tx.hrEmployee.update({ where: { id: emp.id }, data });
    if (positionChanged && occupying) {
      await this.syncPosition(tx, emp.positionId);
      await this.syncPosition(tx, newPosition);
    }

    const movementIds: string[] = [];
    for (const [movementType, entry] of byType) {
      const mv = await tx.hrEmployeeMovement.create({
        data: {
          organizationId: ctx.organizationId,
          employeeId: emp.id,
          movementType,
          effectiveDate,
          reason: opts.reason,
          beforeJson: entry.before as Prisma.InputJsonValue,
          afterJson: entry.after as Prisma.InputJsonValue,
          performedById: ctx.userId,
        },
      });
      movementIds.push(mv.id);
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.HR_EMPLOYEE_MOVED,
        aggregateType: 'hr_employee',
        aggregateId: emp.id,
        payload: { movementType, effectiveDate: effectiveDate.toISOString().slice(0, 10) },
        idempotencyKey: `hr.employee_moved:${mv.id}`,
        tx,
      });
    }
    return { employee, movements: movementIds };
  }

  /* ───────────────────────── dashboard & reports ───────────────────────── */

  async dashboard(ctx: AuthContext) {
    const org = ctx.organizationId;
    const t = today();
    const since30 = new Date(t.getTime() - 30 * MS_DAY);
    const in30 = new Date(t.getTime() + 30 * MS_DAY);
    const empBase: Prisma.HrEmployeeWhereInput = { organizationId: org, deletedAt: null };

    const [
      byStatus,
      pendingLeave,
      onLeaveNow,
      upcomingLeave,
      openReqs,
      openOpenings,
      candidatesByStatus,
      openPositions,
      hires30,
      terminations30,
      activeAllocations,
    ] = await Promise.all([
      this.prisma.hrEmployee.groupBy({ by: ['employmentStatus'], where: empBase, _count: { _all: true } }),
      this.prisma.hrLeaveRequest.count({ where: { organizationId: org, status: 'SUBMITTED' } }),
      this.prisma.hrLeaveRequest.count({
        where: { organizationId: org, status: 'APPROVED', startDate: { lte: t }, endDate: { gte: t } },
      }),
      this.prisma.hrLeaveRequest.count({
        where: { organizationId: org, status: 'APPROVED', startDate: { gt: t, lte: in30 } },
      }),
      this.prisma.hrJobRequisition.groupBy({
        by: ['status'],
        where: { organizationId: org, status: { in: ['PENDING_APPROVAL', 'APPROVED', 'OPEN'] } },
        _count: { _all: true },
      }),
      this.prisma.hrJobOpening.count({ where: { organizationId: org, isOpen: true } }),
      this.prisma.hrCandidate.groupBy({ by: ['status'], where: { organizationId: org }, _count: { _all: true } }),
      this.prisma.hrPosition.count({ where: { organizationId: org, status: 'OPEN' } }),
      this.prisma.hrEmployee.count({ where: { ...empBase, hiredAt: { gte: since30 } } }),
      this.prisma.hrEmployee.count({ where: { ...empBase, terminatedAt: { gte: since30 } } }),
      this.prisma.hrEmployeeProjectAllocation.findMany({
        where: {
          organizationId: org,
          OR: [{ startDate: null }, { startDate: { lte: t } }],
          AND: [{ OR: [{ endDate: null }, { endDate: { gte: t } }] }],
        },
        select: { employeeId: true, allocationPct: true },
      }),
    ]);

    const load = new Map<string, Prisma.Decimal>();
    for (const a of activeAllocations) {
      load.set(a.employeeId, (load.get(a.employeeId) ?? d(0)).plus(a.allocationPct));
    }
    const overallocated = [...load.values()].filter((v) => v.greaterThan(ALLOCATION_WARN_PCT)).length;

    const statusMap = Object.fromEntries(byStatus.map((r) => [r.employmentStatus, r._count._all]));
    return {
      employees: {
        byStatus: statusMap,
        headcount: OCCUPYING.reduce((acc, s) => acc + (statusMap[s] ?? 0), 0),
        hiresLast30Days: hires30,
        terminationsLast30Days: terminations30,
      },
      leave: { pendingApproval: pendingLeave, onLeaveToday: onLeaveNow, startingNext30Days: upcomingLeave },
      recruitment: {
        requisitionsInFlight: Object.fromEntries(openReqs.map((r) => [r.status, r._count._all])),
        openOpenings,
        candidatesByStatus: Object.fromEntries(candidatesByStatus.map((r) => [r.status, r._count._all])),
        openPositions,
      },
      allocations: { employeesAllocated: load.size, overallocatedEmployees: overallocated },
    };
  }

  async reportsSummary(ctx: AuthContext, q: HrReportQueryDto) {
    const org = ctx.organizationId;
    const to = toDate(q.to) ?? today();
    const from = toDate(q.from) ?? new Date(to.getTime() - 90 * MS_DAY);
    assertDateRange(from, to, 'Report period');
    const t = today();
    const empBase: Prisma.HrEmployeeWhereInput = {
      organizationId: org,
      deletedAt: null,
      ...(q.companyId ? { companyId: q.companyId } : {}),
    };
    const active: Prisma.HrEmployeeWhereInput = { ...empBase, employmentStatus: { in: OCCUPYING } };

    const headcountAt = (at: Date): Prisma.HrEmployeeWhereInput => ({
      ...empBase,
      employmentStatus: { not: 'DRAFT' },
      hiredAt: { lte: at },
      OR: [{ terminatedAt: null }, { terminatedAt: { gt: at } }],
    });

    const [
      byDepartment,
      byType,
      byStatus,
      hiresInPeriod,
      terminatedInPeriod,
      headcountStart,
      headcountEnd,
      leaves,
      candidates,
      requisitions,
      allocations,
    ] = await Promise.all([
      this.prisma.hrEmployee.groupBy({ by: ['departmentId'], where: active, _count: { _all: true } }),
      this.prisma.hrEmployee.groupBy({ by: ['employmentType'], where: active, _count: { _all: true } }),
      this.prisma.hrEmployee.groupBy({ by: ['employmentStatus'], where: empBase, _count: { _all: true } }),
      this.prisma.hrEmployee.count({ where: { ...empBase, hiredAt: { gte: from, lte: to } } }),
      this.prisma.hrEmployee.count({ where: { ...empBase, terminatedAt: { gte: from, lte: to } } }),
      this.prisma.hrEmployee.count({ where: headcountAt(from) }),
      this.prisma.hrEmployee.count({ where: headcountAt(to) }),
      this.prisma.hrLeaveRequest.findMany({
        where: {
          organizationId: org,
          status: 'APPROVED',
          startDate: { lte: to },
          endDate: { gte: from },
          ...(q.companyId ? { companyId: q.companyId } : {}),
        },
        select: { leaveType: true, startDate: true, endDate: true },
      }),
      this.prisma.hrCandidate.groupBy({
        by: ['status'],
        where: { organizationId: org, ...(q.companyId ? { companyId: q.companyId } : {}) },
        _count: { _all: true },
      }),
      this.prisma.hrJobRequisition.groupBy({
        by: ['status'],
        where: { organizationId: org, ...(q.companyId ? { companyId: q.companyId } : {}) },
        _count: { _all: true },
      }),
      this.prisma.hrEmployeeProjectAllocation.findMany({
        where: {
          organizationId: org,
          OR: [{ startDate: null }, { startDate: { lte: t } }],
          AND: [{ OR: [{ endDate: null }, { endDate: { gte: t } }] }],
          ...(q.companyId ? { companyId: q.companyId } : {}),
        },
        select: { employeeId: true, allocationPct: true },
      }),
    ]);

    const deptIds = byDepartment.map((r) => r.departmentId).filter((x): x is string => !!x);
    const depts = deptIds.length
      ? await this.prisma.hrDepartment.findMany({
          where: { id: { in: deptIds }, organizationId: org },
          select: { id: true, code: true, name: true },
        })
      : [];
    const deptMap = new Map(depts.map((x) => [x.id, x]));

    const leaveDays: Record<string, number> = {};
    for (const l of leaves) {
      const s = l.startDate < from ? from : l.startDate;
      const e = l.endDate > to ? to : l.endDate;
      leaveDays[l.leaveType] = (leaveDays[l.leaveType] ?? 0) + Math.max(0, daysInclusive(s, e));
    }

    const load = new Map<string, Prisma.Decimal>();
    for (const a of allocations) load.set(a.employeeId, (load.get(a.employeeId) ?? d(0)).plus(a.allocationPct));
    const loads = [...load.values()];
    const avgLoad = loads.length ? loads.reduce((a, b) => a.plus(b), d(0)).div(loads.length) : d(0);

    const avgHeadcount = (headcountStart + headcountEnd) / 2;
    const result: Record<string, unknown> = {
      period: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
      headcount: {
        current: byStatus.filter((r) => OCCUPYING.includes(r.employmentStatus)).reduce((a, r) => a + r._count._all, 0),
        byStatus: Object.fromEntries(byStatus.map((r) => [r.employmentStatus, r._count._all])),
        byEmploymentType: Object.fromEntries(byType.map((r) => [r.employmentType, r._count._all])),
        byDepartment: byDepartment.map((r) => ({
          department: r.departmentId ? (deptMap.get(r.departmentId) ?? { id: r.departmentId }) : null,
          count: r._count._all,
        })),
      },
      turnover: {
        hires: hiresInPeriod,
        terminations: terminatedInPeriod,
        headcountStart,
        headcountEnd,
        turnoverRatePct: avgHeadcount > 0 ? Number(((terminatedInPeriod / avgHeadcount) * 100).toFixed(2)) : 0,
      },
      leave: { approvedDaysByType: leaveDays },
      recruitment: {
        candidatesByStatus: Object.fromEntries(candidates.map((r) => [r.status, r._count._all])),
        requisitionsByStatus: Object.fromEntries(requisitions.map((r) => [r.status, r._count._all])),
      },
      allocations: {
        employeesAllocated: load.size,
        averageLoadPct: avgLoad.toDecimalPlaces(2).toString(),
        overallocatedEmployees: loads.filter((v) => v.greaterThan(ALLOCATION_WARN_PCT)).length,
      },
    };

    if (this.canSeeCompensation(ctx)) {
      const payroll = await this.prisma.hrEmployee.groupBy({
        by: ['currency'],
        where: active,
        _sum: { baseSalary: true },
      });
      result.payroll = payroll.map((p) => ({ currency: p.currency, totalBaseSalary: (p._sum.baseSalary ?? d(0)).toString() }));
    }
    return result;
  }

  /* ───────────────────────── departments ───────────────────────── */

  async listDepartments(ctx: AuthContext, q: DepartmentListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrDepartmentWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(q.status ? { status: q.status } : {}),
      ...(q.parentId ? { parentId: q.parentId } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { code: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrDepartment.count({ where }),
      this.prisma.hrDepartment.findMany({
        where,
        orderBy: { code: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          parent: { select: { id: true, code: true, name: true } },
          _count: { select: { employees: true, children: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getDepartment(ctx: AuthContext, id: string) {
    const row = await this.prisma.hrDepartment.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: {
        parent: { select: { id: true, code: true, name: true } },
        children: { where: { deletedAt: null }, select: { id: true, code: true, name: true, status: true } },
        _count: { select: { employees: true, jobRoles: true, positions: true } },
      },
    });
    if (!row) throw new NotFoundException('Department not found');
    return row;
  }

  async createDepartment(ctx: AuthContext, dto: CreateDepartmentDto, requestId?: string) {
    if (dto.companyId) await this.assertCompany(ctx, dto.companyId);
    await this.assertBranch(this.prisma, ctx, dto.branchId);
    await this.assertDepartment(this.prisma, ctx, dto.parentId);
    await this.assertManager(this.prisma, ctx, dto.managerEmployeeId);
    await this.assertCostCenter(this.prisma, ctx, dto.costCenterId);
    return this.prisma.$transaction(async (tx) => {
      try {
        const row = await tx.hrDepartment.create({
          data: {
            organizationId: ctx.organizationId,
            companyId: dto.companyId ?? ctx.companyId ?? null,
            branchId: dto.branchId,
            parentId: dto.parentId,
            code: dto.code,
            name: dto.name,
            description: dto.description,
            managerEmployeeId: dto.managerEmployeeId,
            costCenterId: dto.costCenterId,
          },
        });
        await this.log(tx, ctx, 'hr.department.create', 'hr_department', row.id, { after: { code: row.code, name: row.name, parentId: row.parentId } }, requestId);
        return row;
      } catch (e) {
        rethrowUnique(e, 'Department code already exists');
      }
    });
  }

  async updateDepartment(ctx: AuthContext, id: string, dto: UpdateDepartmentDto, requestId?: string) {
    const existing = await this.prisma.hrDepartment.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Department not found');

    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === id) throw new BadRequestException('Department cannot be its own parent');
      await this.assertDepartment(this.prisma, ctx, dto.parentId);
      // walk up from the new parent; if we meet `id` the update would create a cycle
      let cursor: string | null = dto.parentId;
      const seen = new Set<string>();
      while (cursor) {
        if (cursor === id) throw new BadRequestException('Department parent cycle detected');
        if (seen.has(cursor)) break;
        seen.add(cursor);
        const parentRow: { parentId: string | null } | null = await this.prisma.hrDepartment.findFirst({
          where: { id: cursor, organizationId: ctx.organizationId },
          select: { parentId: true },
        });
        cursor = parentRow?.parentId ?? null;
      }
    }
    await this.assertBranch(this.prisma, ctx, dto.branchId);
    await this.assertManager(this.prisma, ctx, dto.managerEmployeeId);
    await this.assertCostCenter(this.prisma, ctx, dto.costCenterId);

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrDepartment.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          branchId: dto.branchId,
          parentId: dto.parentId,
          managerEmployeeId: dto.managerEmployeeId,
          costCenterId: dto.costCenterId,
          status: dto.status,
        },
      });
      await this.log(tx, ctx, 'hr.department.update', 'hr_department', id, { changedFields: Object.keys(dto) }, requestId);
      return row;
    });
  }

  /* ───────────────────────── job roles ───────────────────────── */

  private maybeStripRoleSalary<T extends { salaryMin?: unknown; salaryMax?: unknown }>(ctx: AuthContext, row: T) {
    if (this.canSeeCompensation(ctx)) return row;
    const copy = { ...row };
    delete copy.salaryMin;
    delete copy.salaryMax;
    return copy;
  }

  async listJobRoles(ctx: AuthContext, q: JobRoleListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrJobRoleWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(q.status ? { status: q.status } : {}),
      ...(q.departmentId ? { departmentId: q.departmentId } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { code: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.hrJobRole.count({ where }),
      this.prisma.hrJobRole.findMany({
        where,
        orderBy: { code: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          department: { select: { id: true, code: true, name: true } },
          _count: { select: { employees: true, competencies: true } },
        },
      }),
    ]);
    return { data: rows.map((r) => this.maybeStripRoleSalary(ctx, r)), meta: buildPagination(page, pageSize, total) };
  }

  async getJobRole(ctx: AuthContext, id: string) {
    const row = await this.prisma.hrJobRole.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: {
        department: { select: { id: true, code: true, name: true } },
        competencies: { include: { competency: { select: { id: true, code: true, name: true, category: true } } } },
        _count: { select: { employees: true, positions: true } },
      },
    });
    if (!row) throw new NotFoundException('Job role not found');
    return this.maybeStripRoleSalary(ctx, row);
  }

  private assertSalaryRange(min?: number | null, max?: number | null) {
    if (min !== undefined && min !== null && max !== undefined && max !== null && max < min) {
      throw new BadRequestException('salaryMax must be >= salaryMin');
    }
  }

  async createJobRole(ctx: AuthContext, dto: CreateJobRoleDto, requestId?: string) {
    this.assertSalaryRange(dto.salaryMin, dto.salaryMax);
    if ((dto.salaryMin !== undefined || dto.salaryMax !== undefined) && !this.canSeeCompensation(ctx)) {
      this.assertCompensation(ctx);
    }
    await this.assertDepartment(this.prisma, ctx, dto.departmentId);
    return this.prisma.$transaction(async (tx) => {
      try {
        const row = await tx.hrJobRole.create({
          data: {
            organizationId: ctx.organizationId,
            departmentId: dto.departmentId,
            code: dto.code,
            name: dto.name,
            description: dto.description,
            level: dto.level,
            salaryMin: optDec(dto.salaryMin),
            salaryMax: optDec(dto.salaryMax),
            currency: dto.currency,
          },
        });
        await this.log(tx, ctx, 'hr.job_role.create', 'hr_job_role', row.id, { after: { code: row.code, name: row.name } }, requestId);
        return this.maybeStripRoleSalary(ctx, row);
      } catch (e) {
        rethrowUnique(e, 'Job role code already exists');
      }
    });
  }

  async updateJobRole(ctx: AuthContext, id: string, dto: UpdateJobRoleDto, requestId?: string) {
    const existing = await this.prisma.hrJobRole.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Job role not found');
    if (dto.salaryMin !== undefined || dto.salaryMax !== undefined) this.assertCompensation(ctx);
    const min = dto.salaryMin ?? (existing.salaryMin ? existing.salaryMin.toNumber() : undefined);
    const max = dto.salaryMax ?? (existing.salaryMax ? existing.salaryMax.toNumber() : undefined);
    this.assertSalaryRange(min, max);
    await this.assertDepartment(this.prisma, ctx, dto.departmentId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrJobRole.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          departmentId: dto.departmentId,
          level: dto.level,
          salaryMin: optDec(dto.salaryMin),
          salaryMax: optDec(dto.salaryMax),
          currency: dto.currency,
          status: dto.status,
        },
      });
      await this.log(tx, ctx, 'hr.job_role.update', 'hr_job_role', id, { changedFields: Object.keys(dto) }, requestId);
      return this.maybeStripRoleSalary(ctx, row);
    });
  }

  async listJobRoleCompetencies(ctx: AuthContext, id: string) {
    await this.getJobRoleBasic(ctx, id);
    return this.prisma.hrJobRoleCompetency.findMany({
      where: { jobRoleId: id },
      include: { competency: { select: { id: true, code: true, name: true, category: true } } },
      orderBy: { competency: { name: 'asc' } },
    });
  }

  private async getJobRoleBasic(ctx: AuthContext, id: string) {
    const row = await this.prisma.hrJobRole.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Job role not found');
    return row;
  }

  async setJobRoleCompetencies(ctx: AuthContext, id: string, dto: SetJobRoleCompetenciesDto, requestId?: string) {
    await this.getJobRoleBasic(ctx, id);
    const ids = dto.items.map((i) => i.competencyId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Duplicate competencies in request');
    if (ids.length) {
      const found = await this.prisma.hrCompetency.count({
        where: { id: { in: ids }, organizationId: ctx.organizationId, status: 'ACTIVE' },
      });
      if (found !== ids.length) throw new BadRequestException('One or more competencies not found or inactive');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.hrJobRoleCompetency.deleteMany({ where: { jobRoleId: id } });
      if (dto.items.length) {
        await tx.hrJobRoleCompetency.createMany({
          data: dto.items.map((i) => ({ jobRoleId: id, competencyId: i.competencyId, requiredLevel: i.requiredLevel })),
        });
      }
      await this.log(tx, ctx, 'hr.job_role.set_competencies', 'hr_job_role', id, { count: dto.items.length }, requestId);
      return tx.hrJobRoleCompetency.findMany({
        where: { jobRoleId: id },
        include: { competency: { select: { id: true, code: true, name: true, category: true } } },
      });
    });
  }

  /* ───────────────────────── positions ───────────────────────── */

  async listPositions(ctx: AuthContext, q: PositionListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrPositionWhereInput = {
      organizationId: ctx.organizationId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.departmentId ? { departmentId: q.departmentId } : {}),
      ...(q.jobRoleId ? { jobRoleId: q.jobRoleId } : {}),
      ...(q.companyId ? { companyId: q.companyId } : {}),
      ...(q.search
        ? {
            OR: [
              { title: { contains: q.search, mode: 'insensitive' } },
              { code: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrPosition.count({ where }),
      this.prisma.hrPosition.findMany({
        where,
        orderBy: { code: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          department: { select: { id: true, code: true, name: true } },
          jobRole: { select: { id: true, code: true, name: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getPosition(ctx: AuthContext, id: string) {
    const row = await this.prisma.hrPosition.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        department: { select: { id: true, code: true, name: true } },
        jobRole: { select: { id: true, code: true, name: true } },
        employees: {
          where: { deletedAt: null, employmentStatus: { in: OCCUPYING } },
          select: { id: true, number: true, fullName: true, employmentStatus: true },
        },
      },
    });
    if (!row) throw new NotFoundException('Position not found');
    return row;
  }

  async createPosition(ctx: AuthContext, dto: CreatePositionDto, requestId?: string) {
    const companyId = resolveCompany(ctx, dto.companyId);
    if (dto.companyId) await this.assertCompany(ctx, dto.companyId);
    await this.assertBranch(this.prisma, ctx, dto.branchId);
    await this.assertDepartment(this.prisma, ctx, dto.departmentId);
    await this.assertJobRole(this.prisma, ctx, dto.jobRoleId);
    return this.prisma.$transaction(async (tx) => {
      try {
        const row = await tx.hrPosition.create({
          data: {
            organizationId: ctx.organizationId,
            companyId,
            branchId: dto.branchId,
            departmentId: dto.departmentId,
            jobRoleId: dto.jobRoleId,
            code: dto.code,
            title: dto.title,
            headcount: dto.headcount,
          },
        });
        await this.log(tx, ctx, 'hr.position.create', 'hr_position', row.id, { after: { code: row.code, title: row.title, headcount: row.headcount } }, requestId);
        return row;
      } catch (e) {
        rethrowUnique(e, 'Position code already exists for this company');
      }
    });
  }

  async updatePosition(ctx: AuthContext, id: string, dto: UpdatePositionDto, requestId?: string) {
    const existing = await this.prisma.hrPosition.findFirst({ where: { id, organizationId: ctx.organizationId } });
    if (!existing) throw new NotFoundException('Position not found');
    if (dto.status === 'FILLED') throw new BadRequestException('FILLED status is derived from headcount');
    if (dto.headcount !== undefined && dto.headcount < existing.occupiedCount) {
      throw new BadRequestException('headcount cannot be lower than occupied positions');
    }
    await this.assertBranch(this.prisma, ctx, dto.branchId);
    await this.assertDepartment(this.prisma, ctx, dto.departmentId);
    await this.assertJobRole(this.prisma, ctx, dto.jobRoleId);
    return this.prisma.$transaction(async (tx) => {
      await tx.hrPosition.update({
        where: { id },
        data: {
          title: dto.title,
          jobRoleId: dto.jobRoleId,
          branchId: dto.branchId,
          departmentId: dto.departmentId,
          headcount: dto.headcount,
          status: dto.status,
        },
      });
      await this.syncPosition(tx, id);
      await this.log(tx, ctx, 'hr.position.update', 'hr_position', id, { changedFields: Object.keys(dto) }, requestId);
      return tx.hrPosition.findUniqueOrThrow({ where: { id } });
    });
  }

  /* ───────────────────────── work schedules ───────────────────────── */

  async listWorkSchedules(ctx: AuthContext, q: WorkScheduleListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrWorkScheduleWhereInput = {
      organizationId: ctx.organizationId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { code: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrWorkSchedule.count({ where }),
      this.prisma.hrWorkSchedule.findMany({
        where,
        orderBy: { code: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { _count: { select: { employees: true } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getWorkSchedule(ctx: AuthContext, id: string) {
    const row = await this.prisma.hrWorkSchedule.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { _count: { select: { employees: true } } },
    });
    if (!row) throw new NotFoundException('Work schedule not found');
    return row;
  }

  private assertScheduleTimes(start?: string | null, end?: string | null) {
    if (start && end && end <= start) throw new BadRequestException('endTime must be after startTime');
  }

  async createWorkSchedule(ctx: AuthContext, dto: CreateWorkScheduleDto, requestId?: string) {
    this.assertScheduleTimes(dto.startTime, dto.endTime);
    return this.prisma.$transaction(async (tx) => {
      try {
        const row = await tx.hrWorkSchedule.create({
          data: {
            organizationId: ctx.organizationId,
            code: dto.code,
            name: dto.name,
            description: dto.description,
            weeklyHours: optDec(dto.weeklyHours),
            workDays: dto.workDays ? [...new Set(dto.workDays)].sort() : undefined,
            startTime: dto.startTime,
            endTime: dto.endTime,
            breakMinutes: dto.breakMinutes,
          },
        });
        await this.log(tx, ctx, 'hr.work_schedule.create', 'hr_work_schedule', row.id, { after: { code: row.code, name: row.name } }, requestId);
        return row;
      } catch (e) {
        rethrowUnique(e, 'Work schedule code already exists');
      }
    });
  }

  async updateWorkSchedule(ctx: AuthContext, id: string, dto: UpdateWorkScheduleDto, requestId?: string) {
    const existing = await this.getWorkSchedule(ctx, id);
    this.assertScheduleTimes(dto.startTime ?? existing.startTime, dto.endTime ?? existing.endTime);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrWorkSchedule.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          weeklyHours: optDec(dto.weeklyHours),
          workDays: dto.workDays ? [...new Set(dto.workDays)].sort() : undefined,
          startTime: dto.startTime,
          endTime: dto.endTime,
          breakMinutes: dto.breakMinutes,
          status: dto.status,
        },
      });
      await this.log(tx, ctx, 'hr.work_schedule.update', 'hr_work_schedule', id, { changedFields: Object.keys(dto) }, requestId);
      return row;
    });
  }

  /* ───────────────────────── employees ───────────────────────── */

  private readonly employeeRelations = {
    department: { select: { id: true, code: true, name: true } },
    jobRole: { select: { id: true, code: true, name: true } },
    position: { select: { id: true, code: true, title: true } },
    manager: { select: { id: true, number: true, fullName: true } },
    workSchedule: { select: { id: true, code: true, name: true } },
  } as const;

  async listEmployees(ctx: AuthContext, q: EmployeeListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrEmployeeWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(q.status ? { employmentStatus: q.status } : {}),
      ...(q.employmentType ? { employmentType: q.employmentType } : {}),
      ...(q.departmentId ? { departmentId: q.departmentId } : {}),
      ...(q.jobRoleId ? { jobRoleId: q.jobRoleId } : {}),
      ...(q.positionId ? { positionId: q.positionId } : {}),
      ...(q.managerId ? { managerId: q.managerId } : {}),
      ...(q.companyId ? { companyId: q.companyId } : {}),
      ...(q.search
        ? {
            OR: [
              { fullName: { contains: q.search, mode: 'insensitive' } },
              { number: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrEmployee.count({ where }),
      this.prisma.hrEmployee.findMany({
        where,
        // sensitive columns are never part of the list payload
        omit: { baseSalary: true, documentCpf: true, addressJson: true, notes: true },
        orderBy: { fullName: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: this.employeeRelations,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getEmployee(ctx: AuthContext, id: string, includeCompensation = false) {
    if (includeCompensation) this.assertCompensation(ctx);
    const canDocs = this.canSeePersonalDocuments(ctx);
    const row = await this.prisma.hrEmployee.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      omit: {
        ...(includeCompensation ? {} : { baseSalary: true }),
        ...(canDocs ? {} : { documentCpf: true }),
      },
      include: {
        ...this.employeeRelations,
        _count: { select: { reports: true, leaveRequests: true, projectAllocations: true } },
      },
    });
    if (!row) throw new NotFoundException('Employee not found');
    return row;
  }

  async createEmployee(ctx: AuthContext, dto: CreateEmployeeDto, requestId?: string) {
    const companyId = resolveCompany(ctx, dto.companyId);
    if (dto.companyId) await this.assertCompany(ctx, dto.companyId);
    if (dto.baseSalary !== undefined) this.assertCompensation(ctx);
    const cpf = normalizeCpf(dto.documentCpf);
    await this.assertBranch(this.prisma, ctx, dto.branchId);
    await this.assertDepartment(this.prisma, ctx, dto.departmentId);
    await this.assertJobRole(this.prisma, ctx, dto.jobRoleId);
    await this.assertPosition(this.prisma, ctx, dto.positionId);
    await this.assertSchedule(this.prisma, ctx, dto.workScheduleId);
    await this.assertManager(this.prisma, ctx, dto.managerId);
    await this.assertUserLink(this.prisma, ctx, dto.userId);
    await this.assertCostCenter(this.prisma, ctx, dto.costCenterId);

    return this.prisma.$transaction(async (tx) => {
      const number = await this.docs.next(ctx.organizationId, companyId, 'HR_EMPLOYEE', tx);
      try {
        const emp = await tx.hrEmployee.create({
          data: {
            organizationId: ctx.organizationId,
            companyId,
            branchId: dto.branchId ?? ctx.branchId ?? null,
            number,
            fullName: dto.fullName,
            preferredName: dto.preferredName,
            email: dto.email,
            phone: dto.phone,
            mobile: dto.mobile,
            birthDate: toDate(dto.birthDate),
            documentCpf: cpf,
            addressJson: dto.addressJson as Prisma.InputJsonValue | undefined,
            userId: dto.userId,
            departmentId: dto.departmentId,
            jobRoleId: dto.jobRoleId,
            positionId: dto.positionId,
            managerId: dto.managerId,
            costCenterId: dto.costCenterId,
            workScheduleId: dto.workScheduleId,
            employmentType: dto.employmentType,
            employmentStatus: 'DRAFT',
            baseSalary: optDec(dto.baseSalary),
            currency: dto.currency,
            notes: dto.notes,
            createdById: ctx.userId,
          },
        });
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.HR_EMPLOYEE_CREATED,
          aggregateType: 'hr_employee',
          aggregateId: emp.id,
          payload: { number: emp.number, status: emp.employmentStatus },
          idempotencyKey: `hr.employee_created:${emp.id}`,
          tx,
        });
        await this.log(tx, ctx, 'hr.employee.create', 'hr_employee', emp.id, { after: { number, status: emp.employmentStatus } }, requestId);
        return this.stripSalary(ctx, emp);
      } catch (e) {
        rethrowUnique(e, 'Employee already exists (duplicate CPF or number)');
      }
    });
  }

  async updateEmployee(ctx: AuthContext, id: string, dto: UpdateEmployeeDto, requestId?: string) {
    const emp = await this.findEmployee(ctx, id);
    if (emp.employmentStatus === 'TERMINATED') throw new BadRequestException('Terminated employees cannot be changed');
    if (dto.baseSalary !== undefined) this.assertCompensation(ctx);
    const cpf = dto.documentCpf !== undefined ? normalizeCpf(dto.documentCpf) : undefined;

    await this.assertBranch(this.prisma, ctx, dto.branchId);
    await this.assertDepartment(this.prisma, ctx, dto.departmentId);
    await this.assertJobRole(this.prisma, ctx, dto.jobRoleId);
    await this.assertPosition(this.prisma, ctx, dto.positionId);
    await this.assertSchedule(this.prisma, ctx, dto.workScheduleId);
    await this.assertManager(this.prisma, ctx, dto.managerId, id);
    await this.assertCostCenter(this.prisma, ctx, dto.costCenterId);
    if (dto.userId !== undefined) await this.assertUserLink(this.prisma, ctx, dto.userId, id);

    const profile: Prisma.HrEmployeeUncheckedUpdateInput = {
      fullName: dto.fullName,
      preferredName: dto.preferredName,
      email: dto.email,
      phone: dto.phone,
      mobile: dto.mobile,
      birthDate: toDate(dto.birthDate),
      documentCpf: cpf,
      addressJson: dto.addressJson as Prisma.InputJsonValue | undefined,
      userId: dto.userId,
      costCenterId: dto.costCenterId,
      employmentType: dto.employmentType,
      currency: dto.currency,
      notes: dto.notes,
    };
    for (const k of Object.keys(profile) as Array<keyof typeof profile>) {
      if (profile[k] === undefined) delete profile[k];
    }
    const org: OrgPatch = {
      jobRoleId: dto.jobRoleId,
      positionId: dto.positionId,
      departmentId: dto.departmentId,
      managerId: dto.managerId,
      branchId: dto.branchId,
      workScheduleId: dto.workScheduleId,
    };

    return this.prisma.$transaction(async (tx) => {
      try {
        const { employee, movements } = await this.applyEmployeeChanges(tx, ctx, emp, org, profile, {
          salary: dto.baseSalary,
          requestId,
        });
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.HR_EMPLOYEE_UPDATED,
          aggregateType: 'hr_employee',
          aggregateId: id,
          payload: { number: employee.number, changedFields: Object.keys(dto) },
          idempotencyKey: `hr.employee_updated:${id}:${randomUUID()}`,
          tx,
        });
        await this.log(tx, ctx, 'hr.employee.update', 'hr_employee', id, { changedFields: Object.keys(dto), movements }, requestId);
        return this.stripSalary(ctx, employee);
      } catch (e) {
        rethrowUnique(e, 'Duplicate CPF');
      }
    });
  }

  async admitEmployee(ctx: AuthContext, id: string, dto: AdmitEmployeeDto, requestId?: string) {
    const emp = await this.findEmployee(ctx, id);
    if (emp.employmentStatus !== 'DRAFT') throw new BadRequestException('Only DRAFT employees can be admitted');
    assertTransition(HR_EMPLOYMENT_TRANSITIONS, emp.employmentStatus, 'ACTIVE', 'employment');
    const hiredAt = toDate(dto.hiredAt) ?? today();
    return this.prisma.$transaction(async (tx) => {
      await this.doAdmit(tx, ctx, emp.id, emp.positionId, hiredAt, dto.reason, requestId);
      const row = await tx.hrEmployee.findUniqueOrThrow({ where: { id } });
      return this.stripSalary(ctx, row);
    });
  }

  private async doAdmit(
    tx: Tx,
    ctx: AuthContext,
    employeeId: string,
    positionId: string | null,
    hiredAt: Date,
    reason: string | undefined,
    requestId?: string,
  ) {
    if (positionId) await this.assertPositionCapacity(tx, positionId, employeeId);
    const row = await tx.hrEmployee.update({
      where: { id: employeeId },
      data: { employmentStatus: 'ACTIVE', hiredAt, terminatedAt: null },
    });
    await this.syncPosition(tx, positionId);
    const mv = await tx.hrEmployeeMovement.create({
      data: {
        organizationId: ctx.organizationId,
        employeeId,
        movementType: 'ADMISSION',
        effectiveDate: hiredAt,
        reason,
        beforeJson: { employmentStatus: 'DRAFT' },
        afterJson: { employmentStatus: 'ACTIVE' },
        performedById: ctx.userId,
      },
    });
    await this.outbox.enqueue({
      organizationId: ctx.organizationId,
      eventType: EVENT_TYPES.HR_EMPLOYEE_ADMITTED,
      aggregateType: 'hr_employee',
      aggregateId: employeeId,
      payload: { number: row.number, hiredAt: hiredAt.toISOString().slice(0, 10), movementId: mv.id },
      idempotencyKey: `hr.employee_admitted:${employeeId}`,
      tx,
    });
    await this.log(tx, ctx, 'hr.employee.admit', 'hr_employee', employeeId, { after: { status: 'ACTIVE', hiredAt } }, requestId);
  }

  async terminateEmployee(ctx: AuthContext, id: string, dto: TerminateEmployeeDto, requestId?: string) {
    const emp = await this.findEmployee(ctx, id);
    assertTransition(HR_EMPLOYMENT_TRANSITIONS, emp.employmentStatus, 'TERMINATED', 'employment');
    const terminatedAt = toDate(dto.terminatedAt) ?? today();
    if (emp.hiredAt && terminatedAt < emp.hiredAt) {
      throw new BadRequestException('terminatedAt cannot be before hiredAt');
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrEmployee.update({
        where: { id },
        data: { employmentStatus: 'TERMINATED', terminatedAt },
      });
      await this.syncPosition(tx, emp.positionId);
      const mv = await tx.hrEmployeeMovement.create({
        data: {
          organizationId: ctx.organizationId,
          employeeId: id,
          movementType: 'TERMINATION',
          effectiveDate: terminatedAt,
          reason: dto.reason,
          beforeJson: { employmentStatus: emp.employmentStatus },
          afterJson: { employmentStatus: 'TERMINATED' },
          performedById: ctx.userId,
        },
      });
      // pending leave requests no longer make sense
      const cancelledLeaves = await tx.hrLeaveRequest.updateMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: id,
          status: { in: ['DRAFT', 'SUBMITTED', 'APPROVED'] },
          endDate: { gte: terminatedAt },
        },
        data: { status: 'CANCELLED', decidedAt: new Date(), decisionNotes: 'Employee terminated' },
      });
      // end open-ended / future project allocations
      const endedAllocations = await tx.hrEmployeeProjectAllocation.updateMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: id,
          OR: [{ endDate: null }, { endDate: { gt: terminatedAt } }],
        },
        data: { endDate: terminatedAt },
      });
      await tx.hrDepartment.updateMany({
        where: { organizationId: ctx.organizationId, managerEmployeeId: id },
        data: { managerEmployeeId: null },
      });
      const directReports = await tx.hrEmployee.count({
        where: { organizationId: ctx.organizationId, managerId: id, deletedAt: null, employmentStatus: { not: 'TERMINATED' } },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.HR_EMPLOYEE_TERMINATED,
        aggregateType: 'hr_employee',
        aggregateId: id,
        payload: { number: row.number, terminatedAt: terminatedAt.toISOString().slice(0, 10), movementId: mv.id },
        idempotencyKey: `hr.employee_terminated:${id}`,
        tx,
      });
      await this.log(
        tx,
        ctx,
        'hr.employee.terminate',
        'hr_employee',
        id,
        { from: emp.employmentStatus, terminatedAt, cancelledLeaves: cancelledLeaves.count, endedAllocations: endedAllocations.count },
        requestId,
      );
      return {
        ...(this.stripSalary(ctx, row) as object),
        warnings: directReports > 0 ? [`${directReports} direct report(s) still point to this manager`] : [],
      };
    });
  }

  async moveEmployee(ctx: AuthContext, id: string, dto: MoveEmployeeDto, requestId?: string) {
    const emp = await this.findEmployee(ctx, id);
    const type = dto.movementType;
    if (type === 'ADMISSION') throw new BadRequestException('Use POST /hr/employees/:id/admit');
    if (type === 'TERMINATION') throw new BadRequestException('Use POST /hr/employees/:id/terminate');
    if (emp.employmentStatus === 'DRAFT' || emp.employmentStatus === 'TERMINATED') {
      throw new BadRequestException(`Employee is ${emp.employmentStatus}; movements are not allowed`);
    }
    const effectiveDate = toDate(dto.effectiveDate) ?? today();

    const org: OrgPatch = {};
    let salary: number | undefined;
    let toStatus: HrEmploymentStatus | undefined;
    switch (type) {
      case 'ROLE_CHANGE':
        if (!dto.jobRoleId && !dto.positionId) throw new BadRequestException('jobRoleId or positionId is required');
        org.jobRoleId = dto.jobRoleId;
        org.positionId = dto.positionId;
        break;
      case 'DEPARTMENT_TRANSFER':
        if (!dto.departmentId) throw new BadRequestException('departmentId is required');
        org.departmentId = dto.departmentId;
        break;
      case 'MANAGER_CHANGE':
        if (!dto.managerId) throw new BadRequestException('managerId is required');
        org.managerId = dto.managerId;
        break;
      case 'BRANCH_CHANGE':
        if (!dto.branchId) throw new BadRequestException('branchId is required');
        org.branchId = dto.branchId;
        break;
      case 'SCHEDULE_CHANGE':
        if (!dto.workScheduleId) throw new BadRequestException('workScheduleId is required');
        org.workScheduleId = dto.workScheduleId;
        break;
      case 'COMPENSATION_CHANGE':
        this.assertCompensation(ctx);
        if (dto.baseSalary === undefined) throw new BadRequestException('baseSalary is required');
        salary = dto.baseSalary;
        break;
      case 'LEAVE_START':
        toStatus = 'ON_LEAVE';
        break;
      case 'LEAVE_RETURN':
        toStatus = 'ACTIVE';
        break;
      case 'OTHER':
        if (dto.toStatus) {
          if (dto.toStatus !== 'ACTIVE' && dto.toStatus !== 'SUSPENDED') {
            throw new BadRequestException('OTHER movement may only set status ACTIVE or SUSPENDED');
          }
          toStatus = dto.toStatus;
        }
        if (dto.departmentId) org.departmentId = dto.departmentId;
        break;
      default:
        break;
    }
    if (type === 'LEAVE_RETURN' && emp.employmentStatus !== 'ON_LEAVE' && emp.employmentStatus !== 'SUSPENDED') {
      throw new BadRequestException('Employee is not on leave');
    }
    if (toStatus) assertTransition(HR_EMPLOYMENT_TRANSITIONS, emp.employmentStatus, toStatus, 'employment');

    await this.assertBranch(this.prisma, ctx, org.branchId);
    await this.assertDepartment(this.prisma, ctx, org.departmentId);
    await this.assertJobRole(this.prisma, ctx, org.jobRoleId);
    await this.assertPosition(this.prisma, ctx, org.positionId);
    await this.assertSchedule(this.prisma, ctx, org.workScheduleId);
    await this.assertManager(this.prisma, ctx, org.managerId, id);

    return this.prisma.$transaction(async (tx) => {
      const { employee, movements } = await this.applyEmployeeChanges(tx, ctx, emp, org, {}, {
        effectiveDate,
        reason: dto.reason,
        forceType: type === 'OTHER' ? 'OTHER' : undefined,
        salary,
        requestId,
      });
      let result = employee;
      const movementIds = [...movements];
      if (toStatus && toStatus !== emp.employmentStatus) {
        result = await tx.hrEmployee.update({ where: { id }, data: { employmentStatus: toStatus } });
        // occupying -> occupying keeps the slot; nothing to resync
        const mv = await tx.hrEmployeeMovement.create({
          data: {
            organizationId: ctx.organizationId,
            employeeId: id,
            movementType: type,
            effectiveDate,
            reason: dto.reason,
            beforeJson: { employmentStatus: emp.employmentStatus },
            afterJson: { employmentStatus: toStatus },
            performedById: ctx.userId,
          },
        });
        movementIds.push(mv.id);
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.HR_EMPLOYEE_MOVED,
          aggregateType: 'hr_employee',
          aggregateId: id,
          payload: { movementType: type, effectiveDate: effectiveDate.toISOString().slice(0, 10) },
          idempotencyKey: `hr.employee_moved:${mv.id}`,
          tx,
        });
      } else if (movementIds.length === 0) {
        // explicit movement with nothing to change (e.g. OTHER): record it anyway
        if (type !== 'OTHER') throw new BadRequestException('No changes detected for this movement');
        const mv = await tx.hrEmployeeMovement.create({
          data: {
            organizationId: ctx.organizationId,
            employeeId: id,
            movementType: 'OTHER',
            effectiveDate,
            reason: dto.reason,
            performedById: ctx.userId,
          },
        });
        movementIds.push(mv.id);
      }
      await this.log(tx, ctx, 'hr.employee.move', 'hr_employee', id, { movementType: type, movements: movementIds }, requestId);
      return { employee: this.stripSalary(ctx, result), movementIds };
    });
  }

  async listMovements(ctx: AuthContext, employeeId: string) {
    await this.findEmployee(ctx, employeeId);
    return this.prisma.hrEmployeeMovement.findMany({
      where: { organizationId: ctx.organizationId, employeeId },
      orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  /* ───────────────────────── employee documents ───────────────────────── */

  async listDocuments(ctx: AuthContext, employeeId: string) {
    await this.findEmployee(ctx, employeeId);
    const docs = await this.prisma.hrEmployeeDocument.findMany({
      where: { organizationId: ctx.organizationId, employeeId },
      orderBy: { createdAt: 'desc' },
    });
    const files = docs.length
      ? await this.prisma.storedFile.findMany({
          where: { id: { in: docs.map((x) => x.storedFileId) }, organizationId: ctx.organizationId },
          select: { id: true, originalName: true, mimeType: true, sizeBytes: true },
        })
      : [];
    const fileMap = new Map(files.map((f) => [f.id, f]));
    return docs.map((x) => ({ ...x, file: fileMap.get(x.storedFileId) ?? null }));
  }

  async createDocument(ctx: AuthContext, employeeId: string, dto: CreateEmployeeDocumentDto, requestId?: string) {
    await this.findEmployee(ctx, employeeId);
    const file = await this.prisma.storedFile.findFirst({
      where: { id: dto.storedFileId, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!file) throw new BadRequestException('Stored file not found');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrEmployeeDocument.create({
        data: {
          organizationId: ctx.organizationId,
          employeeId,
          storedFileId: dto.storedFileId,
          docType: dto.docType,
          title: dto.title,
          notes: dto.notes,
          uploadedById: ctx.userId,
        },
      });
      await this.log(tx, ctx, 'hr.employee_document.create', 'hr_employee_document', row.id, { employeeId, docType: row.docType }, requestId);
      return row;
    });
  }

  async deleteDocument(ctx: AuthContext, employeeId: string, documentId: string, requestId?: string) {
    await this.findEmployee(ctx, employeeId);
    const doc = await this.prisma.hrEmployeeDocument.findFirst({
      where: { id: documentId, employeeId, organizationId: ctx.organizationId },
    });
    if (!doc) throw new NotFoundException('Document not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.hrEmployeeDocument.delete({ where: { id: documentId } });
      await this.log(tx, ctx, 'hr.employee_document.delete', 'hr_employee_document', documentId, { employeeId, docType: doc.docType }, requestId);
    });
    return { id: documentId, deleted: true };
  }

  /* ───────────────────────── leave requests ───────────────────────── */

  async listLeaveRequests(ctx: AuthContext, q: LeaveListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrLeaveRequestWhereInput = {
      organizationId: ctx.organizationId,
      ...(q.employeeId ? { employeeId: q.employeeId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.leaveType ? { leaveType: q.leaveType } : {}),
      ...(q.from ? { endDate: { gte: new Date(q.from) } } : {}),
      ...(q.to ? { startDate: { lte: new Date(q.to) } } : {}),
      ...(q.search ? { number: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrLeaveRequest.count({ where }),
      this.prisma.hrLeaveRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { employee: { select: { id: true, number: true, fullName: true } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getLeaveRequest(ctx: AuthContext, id: string) {
    const row = await this.prisma.hrLeaveRequest.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { employee: { select: { id: true, number: true, fullName: true, userId: true } } },
    });
    if (!row) throw new NotFoundException('Leave request not found');
    return row;
  }

  private async assertNoLeaveOverlap(
    db: Tx | PrismaService,
    ctx: AuthContext,
    employeeId: string,
    start: Date,
    end: Date,
    excludeId?: string,
  ) {
    const clash = await db.hrLeaveRequest.findFirst({
      where: {
        organizationId: ctx.organizationId,
        employeeId,
        status: { in: ['SUBMITTED', 'APPROVED'] },
        startDate: { lte: end },
        endDate: { gte: start },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { number: true, status: true, startDate: true, endDate: true },
    });
    if (clash) {
      throw new ConflictException(
        `Leave period overlaps ${clash.status} request ${clash.number} (${clash.startDate.toISOString().slice(0, 10)} - ${clash.endDate.toISOString().slice(0, 10)})`,
      );
    }
  }

  async createLeaveRequest(ctx: AuthContext, dto: CreateLeaveRequestDto, requestId?: string) {
    assertDateRange(dto.startDate, dto.endDate, 'Leave period');
    const emp = await this.findEmployee(ctx, dto.employeeId);
    if (emp.employmentStatus !== 'ACTIVE' && emp.employmentStatus !== 'ON_LEAVE') {
      throw new BadRequestException(`Employee is ${emp.employmentStatus}; leave cannot be requested`);
    }
    const start = new Date(dto.startDate);
    const end = new Date(dto.endDate);
    await this.assertNoLeaveOverlap(this.prisma, ctx, emp.id, start, end);
    return this.prisma.$transaction(async (tx) => {
      const number = await this.docs.next(ctx.organizationId, emp.companyId, 'HR_LEAVE', tx);
      const row = await tx.hrLeaveRequest.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: emp.companyId,
          number,
          employeeId: emp.id,
          leaveType: dto.leaveType,
          status: 'DRAFT',
          startDate: start,
          endDate: end,
          reason: dto.reason,
          createdById: ctx.userId,
        },
      });
      await this.log(tx, ctx, 'hr.leave.create', 'hr_leave_request', row.id, { after: { number, leaveType: row.leaveType, employeeId: emp.id } }, requestId);
      return row;
    });
  }

  async submitLeaveRequest(ctx: AuthContext, id: string, requestId?: string) {
    const leave = await this.getLeaveRequest(ctx, id);
    assertTransition(HR_LEAVE_TRANSITIONS, leave.status, 'SUBMITTED', 'leave');
    await this.assertNoLeaveOverlap(this.prisma, ctx, leave.employeeId, leave.startDate, leave.endDate, id);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrLeaveRequest.update({ where: { id }, data: { status: 'SUBMITTED' } });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: leave.leaveType === 'VACATION' ? EVENT_TYPES.HR_VACATION_REQUESTED : EVENT_TYPES.HR_LEAVE_REQUESTED,
        aggregateType: 'hr_leave_request',
        aggregateId: id,
        payload: { number: row.number, employeeId: row.employeeId, leaveType: row.leaveType },
        idempotencyKey: `hr.leave_requested:${id}`,
        tx,
      });
      await this.log(tx, ctx, 'hr.leave.submit', 'hr_leave_request', id, { from: leave.status, to: 'SUBMITTED' }, requestId);
      return row;
    });
  }

  async approveLeaveRequest(ctx: AuthContext, id: string, dto: LeaveDecisionDto, requestId?: string) {
    const leave = await this.getLeaveRequest(ctx, id);
    assertTransition(HR_LEAVE_TRANSITIONS, leave.status, 'APPROVED', 'leave');
    if (leave.employee.userId && leave.employee.userId === ctx.userId) {
      throw new ForbiddenException('Employees cannot approve their own leave');
    }
    await this.assertNoLeaveOverlap(this.prisma, ctx, leave.employeeId, leave.startDate, leave.endDate, id);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrLeaveRequest.update({
        where: { id },
        data: { status: 'APPROVED', approverId: ctx.userId, decidedAt: new Date(), decisionNotes: dto.notes },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: leave.leaveType === 'VACATION' ? EVENT_TYPES.HR_VACATION_APPROVED : EVENT_TYPES.HR_LEAVE_APPROVED,
        aggregateType: 'hr_leave_request',
        aggregateId: id,
        payload: {
          number: row.number,
          employeeId: row.employeeId,
          leaveType: row.leaveType,
          startDate: row.startDate.toISOString().slice(0, 10),
          endDate: row.endDate.toISOString().slice(0, 10),
        },
        idempotencyKey: `hr.leave_approved:${id}`,
        tx,
      });
      await this.log(tx, ctx, 'hr.leave.approve', 'hr_leave_request', id, { from: leave.status, to: 'APPROVED' }, requestId);
      return row;
    });
  }

  async rejectLeaveRequest(ctx: AuthContext, id: string, dto: RejectLeaveDto, requestId?: string) {
    const leave = await this.getLeaveRequest(ctx, id);
    assertTransition(HR_LEAVE_TRANSITIONS, leave.status, 'REJECTED', 'leave');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrLeaveRequest.update({
        where: { id },
        data: { status: 'REJECTED', approverId: ctx.userId, decidedAt: new Date(), decisionNotes: dto.notes },
      });
      await this.log(tx, ctx, 'hr.leave.reject', 'hr_leave_request', id, { from: leave.status, to: 'REJECTED' }, requestId);
      return row;
    });
  }

  async cancelLeaveRequest(ctx: AuthContext, id: string, dto: LeaveDecisionDto, requestId?: string) {
    const leave = await this.getLeaveRequest(ctx, id);
    assertTransition(HR_LEAVE_TRANSITIONS, leave.status, 'CANCELLED', 'leave');
    if (leave.status === 'APPROVED' && !ctx.permissions.includes(PERMISSIONS.HR_ABSENCES_APPROVE)) {
      throw new ForbiddenException(`Missing permissions: ${PERMISSIONS.HR_ABSENCES_APPROVE}`);
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrLeaveRequest.update({
        where: { id },
        data: { status: 'CANCELLED', decidedAt: new Date(), decisionNotes: dto.notes ?? leave.decisionNotes },
      });
      await this.log(tx, ctx, 'hr.leave.cancel', 'hr_leave_request', id, { from: leave.status, to: 'CANCELLED' }, requestId);
      return row;
    });
  }

  /* ───────────────────────── competencies ───────────────────────── */

  async listCompetencies(ctx: AuthContext, q: CompetencyListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrCompetencyWhereInput = {
      organizationId: ctx.organizationId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.category ? { category: q.category } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { code: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrCompetency.count({ where }),
      this.prisma.hrCompetency.findMany({
        where,
        orderBy: { code: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createCompetency(ctx: AuthContext, dto: CreateCompetencyDto, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      try {
        const row = await tx.hrCompetency.create({
          data: {
            organizationId: ctx.organizationId,
            code: dto.code,
            name: dto.name,
            category: dto.category,
            description: dto.description,
          },
        });
        await this.log(tx, ctx, 'hr.competency.create', 'hr_competency', row.id, { after: { code: row.code, name: row.name } }, requestId);
        return row;
      } catch (e) {
        rethrowUnique(e, 'Competency code already exists');
      }
    });
  }

  async updateCompetency(ctx: AuthContext, id: string, dto: UpdateCompetencyDto, requestId?: string) {
    const existing = await this.prisma.hrCompetency.findFirst({ where: { id, organizationId: ctx.organizationId } });
    if (!existing) throw new NotFoundException('Competency not found');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrCompetency.update({
        where: { id },
        data: { name: dto.name, category: dto.category, description: dto.description, status: dto.status },
      });
      await this.log(tx, ctx, 'hr.competency.update', 'hr_competency', id, { changedFields: Object.keys(dto) }, requestId);
      return row;
    });
  }

  /** Employee competencies + gap vs. the competencies required by the employee's job role. */
  async listEmployeeCompetencies(ctx: AuthContext, employeeId: string) {
    const emp = await this.findEmployee(ctx, employeeId);
    const [current, required] = await Promise.all([
      this.prisma.hrEmployeeCompetency.findMany({
        where: { employeeId },
        include: { competency: { select: { id: true, code: true, name: true, category: true } } },
        orderBy: { competency: { name: 'asc' } },
      }),
      emp.jobRoleId
        ? this.prisma.hrJobRoleCompetency.findMany({
            where: { jobRoleId: emp.jobRoleId },
            include: { competency: { select: { id: true, code: true, name: true, category: true } } },
          })
        : Promise.resolve([]),
    ]);
    const levelByComp = new Map(current.map((c) => [c.competencyId, c.level]));
    const gaps = required.map((r) => {
      const level = levelByComp.get(r.competencyId) ?? 0;
      return {
        competency: r.competency,
        requiredLevel: r.requiredLevel,
        currentLevel: level,
        gap: Math.max(0, r.requiredLevel - level),
      };
    });
    return { competencies: current, gaps };
  }

  async setEmployeeCompetency(
    ctx: AuthContext,
    employeeId: string,
    competencyId: string,
    dto: SetEmployeeCompetencyDto,
    requestId?: string,
  ) {
    await this.findEmployee(ctx, employeeId);
    await this.assertActiveCompetency(ctx, competencyId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrEmployeeCompetency.upsert({
        where: { employeeId_competencyId: { employeeId, competencyId } },
        create: { employeeId, competencyId, level: dto.level, notes: dto.notes, assessedAt: new Date() },
        update: { level: dto.level, notes: dto.notes, assessedAt: new Date() },
      });
      await this.log(tx, ctx, 'hr.employee_competency.set', 'hr_employee_competency', row.id, { employeeId, competencyId, level: dto.level }, requestId);
      return row;
    });
  }

  private async assertActiveCompetency(ctx: AuthContext, competencyId: string) {
    const c = await this.prisma.hrCompetency.findFirst({
      where: { id: competencyId, organizationId: ctx.organizationId },
      select: { status: true },
    });
    if (!c) throw new NotFoundException('Competency not found');
    if (c.status !== 'ACTIVE') throw new BadRequestException('Competency is inactive');
  }

  async listAssessments(ctx: AuthContext, employeeId: string) {
    await this.findEmployee(ctx, employeeId);
    return this.prisma.hrCompetencyAssessment.findMany({
      where: { organizationId: ctx.organizationId, employeeId },
      include: { competency: { select: { id: true, code: true, name: true } } },
      orderBy: { assessedAt: 'desc' },
    });
  }

  async createAssessment(ctx: AuthContext, employeeId: string, dto: CreateAssessmentDto, requestId?: string) {
    if (dto.level > COMPETENCY_LEVEL_MAX) throw new BadRequestException('Invalid level');
    const emp = await this.findEmployee(ctx, employeeId);
    if (emp.employmentStatus === 'TERMINATED') throw new BadRequestException('Employee is terminated');
    await this.assertActiveCompetency(ctx, dto.competencyId);
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const row = await tx.hrCompetencyAssessment.create({
        data: {
          organizationId: ctx.organizationId,
          employeeId,
          competencyId: dto.competencyId,
          level: dto.level,
          notes: dto.notes,
          assessedById: ctx.userId,
          assessedAt: now,
        },
      });
      await tx.hrEmployeeCompetency.upsert({
        where: { employeeId_competencyId: { employeeId, competencyId: dto.competencyId } },
        create: { employeeId, competencyId: dto.competencyId, level: dto.level, assessedAt: now },
        update: { level: dto.level, assessedAt: now },
      });
      await this.log(tx, ctx, 'hr.assessment.create', 'hr_competency_assessment', row.id, { employeeId, competencyId: dto.competencyId, level: dto.level }, requestId);
      return row;
    });
  }

  async listDevelopmentPlans(ctx: AuthContext, q: DevelopmentPlanListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrDevelopmentPlanWhereInput = {
      organizationId: ctx.organizationId,
      ...(q.employeeId ? { employeeId: q.employeeId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.search ? { title: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrDevelopmentPlan.count({ where }),
      this.prisma.hrDevelopmentPlan.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { employee: { select: { id: true, number: true, fullName: true } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async createDevelopmentPlan(ctx: AuthContext, employeeId: string, dto: CreateDevelopmentPlanDto, requestId?: string) {
    const emp = await this.findEmployee(ctx, employeeId);
    if (emp.employmentStatus === 'TERMINATED') throw new BadRequestException('Employee is terminated');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrDevelopmentPlan.create({
        data: {
          organizationId: ctx.organizationId,
          employeeId,
          title: dto.title,
          goals: dto.goals,
          dueDate: toDate(dto.dueDate),
          createdById: ctx.userId,
        },
      });
      await this.log(tx, ctx, 'hr.development_plan.create', 'hr_development_plan', row.id, { employeeId, title: row.title }, requestId);
      return row;
    });
  }

  async updateDevelopmentPlan(ctx: AuthContext, id: string, dto: UpdateDevelopmentPlanDto, requestId?: string) {
    const existing = await this.prisma.hrDevelopmentPlan.findFirst({ where: { id, organizationId: ctx.organizationId } });
    if (!existing) throw new NotFoundException('Development plan not found');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrDevelopmentPlan.update({
        where: { id },
        data: { title: dto.title, goals: dto.goals, dueDate: toDate(dto.dueDate), status: dto.status },
      });
      await this.log(tx, ctx, 'hr.development_plan.update', 'hr_development_plan', id, { changedFields: Object.keys(dto) }, requestId);
      return row;
    });
  }

  /* ───────────────────────── requisitions & openings ───────────────────────── */

  async listRequisitions(ctx: AuthContext, q: RequisitionListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrJobRequisitionWhereInput = {
      organizationId: ctx.organizationId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.departmentId ? { departmentId: q.departmentId } : {}),
      ...(q.jobRoleId ? { jobRoleId: q.jobRoleId } : {}),
      ...(q.search
        ? {
            OR: [
              { title: { contains: q.search, mode: 'insensitive' } },
              { number: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrJobRequisition.count({ where }),
      this.prisma.hrJobRequisition.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          jobRole: { select: { id: true, code: true, name: true } },
          _count: { select: { openings: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getRequisition(ctx: AuthContext, id: string) {
    const row = await this.prisma.hrJobRequisition.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        jobRole: { select: { id: true, code: true, name: true } },
        openings: { include: { _count: { select: { candidates: true } } } },
      },
    });
    if (!row) throw new NotFoundException('Requisition not found');
    return row;
  }

  async createRequisition(ctx: AuthContext, dto: CreateRequisitionDto, requestId?: string) {
    const companyId = resolveCompany(ctx, dto.companyId);
    if (dto.companyId) await this.assertCompany(ctx, dto.companyId);
    await this.assertBranch(this.prisma, ctx, dto.branchId);
    await this.assertJobRole(this.prisma, ctx, dto.jobRoleId);
    await this.assertDepartment(this.prisma, ctx, dto.departmentId);
    return this.prisma.$transaction(async (tx) => {
      const number = await this.docs.next(ctx.organizationId, companyId, 'HR_REQUISITION', tx);
      const row = await tx.hrJobRequisition.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          branchId: dto.branchId ?? ctx.branchId ?? null,
          number,
          title: dto.title,
          jobRoleId: dto.jobRoleId,
          departmentId: dto.departmentId,
          headcount: dto.headcount,
          justification: dto.justification,
          createdById: ctx.userId,
        },
      });
      await this.log(tx, ctx, 'hr.requisition.create', 'hr_job_requisition', row.id, { after: { number, title: row.title, headcount: row.headcount } }, requestId);
      return row;
    });
  }

  async updateRequisition(ctx: AuthContext, id: string, dto: UpdateRequisitionDto, requestId?: string) {
    const existing = await this.getRequisition(ctx, id);
    if (existing.status !== 'DRAFT') throw new BadRequestException('Only DRAFT requisitions can be edited');
    await this.assertBranch(this.prisma, ctx, dto.branchId);
    await this.assertJobRole(this.prisma, ctx, dto.jobRoleId);
    await this.assertDepartment(this.prisma, ctx, dto.departmentId);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrJobRequisition.update({
        where: { id },
        data: {
          title: dto.title,
          branchId: dto.branchId,
          jobRoleId: dto.jobRoleId,
          departmentId: dto.departmentId,
          headcount: dto.headcount,
          justification: dto.justification,
        },
      });
      await this.log(tx, ctx, 'hr.requisition.update', 'hr_job_requisition', id, { changedFields: Object.keys(dto) }, requestId);
      return row;
    });
  }

  async transitionRequisition(ctx: AuthContext, id: string, dto: TransitionRequisitionDto, requestId?: string) {
    const req = await this.getRequisition(ctx, id);
    const to = dto.toStatus;
    assertTransition(HR_REQUISITION_TRANSITIONS, req.status, to, 'requisition');
    if ((to === 'APPROVED' || to === 'REJECTED') && !ctx.permissions.includes(PERMISSIONS.HR_RECRUITMENT_APPROVE)) {
      throw new ForbiddenException(`Missing permissions: ${PERMISSIONS.HR_RECRUITMENT_APPROVE}`);
    }
    if (to === 'PENDING_APPROVAL' && !req.jobRoleId) {
      throw new BadRequestException('jobRoleId is required before submitting a requisition for approval');
    }
    if (to === 'OPEN') await this.assertPosition(this.prisma, ctx, dto.positionId);

    return this.prisma.$transaction(async (tx) => {
      const data: Prisma.HrJobRequisitionUncheckedUpdateInput = { status: to };
      if (to === 'APPROVED' || to === 'REJECTED') {
        data.approvedById = ctx.userId;
        data.approvedAt = new Date();
      }
      const row = await tx.hrJobRequisition.update({ where: { id }, data });

      let opening: { id: string } | null = null;
      if (to === 'OPEN') {
        opening = await tx.hrJobOpening.create({
          data: {
            organizationId: ctx.organizationId,
            requisitionId: id,
            positionId: dto.positionId,
            title: req.title,
            description: dto.openingDescription ?? req.justification,
          },
          select: { id: true },
        });
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.HR_RECRUITMENT_OPENED,
          aggregateType: 'hr_job_requisition',
          aggregateId: id,
          payload: { number: row.number, title: row.title, headcount: row.headcount, openingId: opening.id },
          idempotencyKey: `hr.recruitment_opened:${id}`,
          tx,
        });
      }
      if (to === 'FILLED' || to === 'CANCELLED') {
        await tx.hrJobOpening.updateMany({
          where: { requisitionId: id, isOpen: true },
          data: { isOpen: false, closedAt: new Date() },
        });
      }
      if (to === 'FILLED') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.HR_RECRUITMENT_COMPLETED,
          aggregateType: 'hr_job_requisition',
          aggregateId: id,
          payload: { number: row.number, title: row.title },
          idempotencyKey: `hr.recruitment_completed:${id}`,
          tx,
        });
      }
      await this.log(tx, ctx, 'hr.requisition.transition', 'hr_job_requisition', id, { from: req.status, to, reason: dto.reason }, requestId);
      return { ...row, openingId: opening?.id ?? null };
    });
  }

  async listOpenings(ctx: AuthContext, q: OpeningListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrJobOpeningWhereInput = {
      organizationId: ctx.organizationId,
      ...(q.isOpen !== undefined ? { isOpen: q.isOpen } : {}),
      ...(q.requisitionId ? { requisitionId: q.requisitionId } : {}),
      ...(q.search ? { title: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrJobOpening.count({ where }),
      this.prisma.hrJobOpening.findMany({
        where,
        orderBy: { openedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          requisition: { select: { id: true, number: true, status: true, headcount: true } },
          _count: { select: { candidates: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  /** When hired candidates reach the requisition headcount, close it automatically. */
  private async fillRequisitionIfComplete(tx: Tx, ctx: AuthContext, requisitionId: string) {
    const req = await tx.hrJobRequisition.findUnique({ where: { id: requisitionId } });
    if (!req || req.status !== 'OPEN') return;
    const hired = await tx.hrCandidate.count({
      where: { organizationId: ctx.organizationId, convertedEmployeeId: { not: null }, opening: { requisitionId } },
    });
    if (hired < req.headcount) return;
    await tx.hrJobRequisition.update({ where: { id: requisitionId }, data: { status: 'FILLED' } });
    await tx.hrJobOpening.updateMany({
      where: { requisitionId, isOpen: true },
      data: { isOpen: false, closedAt: new Date() },
    });
    await this.outbox.enqueue({
      organizationId: ctx.organizationId,
      eventType: EVENT_TYPES.HR_RECRUITMENT_COMPLETED,
      aggregateType: 'hr_job_requisition',
      aggregateId: requisitionId,
      payload: { number: req.number, title: req.title },
      idempotencyKey: `hr.recruitment_completed:${requisitionId}`,
      tx,
    });
    await this.log(tx, ctx, 'hr.requisition.auto_fill', 'hr_job_requisition', requisitionId, { hired }, undefined);
  }

  /* ───────────────────────── candidates ───────────────────────── */

  async listCandidates(ctx: AuthContext, q: CandidateListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const where: Prisma.HrCandidateWhereInput = {
      organizationId: ctx.organizationId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.openingId ? { openingId: q.openingId } : {}),
      ...(q.search
        ? {
            OR: [
              { fullName: { contains: q.search, mode: 'insensitive' } },
              { number: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.hrCandidate.count({ where }),
      this.prisma.hrCandidate.findMany({
        where,
        omit: { documentCpf: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { opening: { select: { id: true, title: true, isOpen: true } } },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getCandidate(ctx: AuthContext, id: string) {
    const canDocs = this.canSeePersonalDocuments(ctx);
    const row = await this.prisma.hrCandidate.findFirst({
      where: { id, organizationId: ctx.organizationId },
      ...(canDocs ? {} : { omit: { documentCpf: true } }),
      include: {
        opening: { select: { id: true, title: true, isOpen: true, requisitionId: true } },
        interviews: { orderBy: { scheduledAt: 'desc' } },
      },
    });
    if (!row) throw new NotFoundException('Candidate not found');
    return row;
  }

  async createCandidate(ctx: AuthContext, dto: CreateCandidateDto, requestId?: string) {
    let companyId = resolveCompany(ctx, dto.companyId);
    if (dto.companyId) await this.assertCompany(ctx, dto.companyId);
    if (dto.openingId) {
      const opening = await this.prisma.hrJobOpening.findFirst({
        where: { id: dto.openingId, organizationId: ctx.organizationId },
        include: { requisition: { select: { companyId: true } } },
      });
      if (!opening) throw new BadRequestException('Job opening not found');
      if (!opening.isOpen) throw new BadRequestException('Job opening is closed');
      if (!dto.companyId) companyId = opening.requisition.companyId;
    }
    const cpf = normalizeCpf(dto.documentCpf);
    return this.prisma.$transaction(async (tx) => {
      const number = await this.docs.next(ctx.organizationId, companyId, 'HR_CANDIDATE', tx);
      const row = await tx.hrCandidate.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          number,
          openingId: dto.openingId,
          fullName: dto.fullName,
          email: dto.email,
          phone: dto.phone,
          documentCpf: cpf,
          notes: dto.notes,
          createdById: ctx.userId,
        },
        omit: { documentCpf: true },
      });
      await this.log(tx, ctx, 'hr.candidate.create', 'hr_candidate', row.id, { after: { number, openingId: dto.openingId } }, requestId);
      return row;
    });
  }

  async transitionCandidate(ctx: AuthContext, id: string, dto: TransitionCandidateDto, requestId?: string) {
    const cand = await this.getCandidate(ctx, id);
    assertTransition(HR_CANDIDATE_TRANSITIONS, cand.status, dto.toStatus, 'candidate');
    if (dto.toStatus === 'HIRED') {
      throw new BadRequestException('Use POST /hr/candidates/:id/convert-to-employee to hire a candidate');
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrCandidate.update({
        where: { id },
        data: {
          status: dto.toStatus,
          notes: dto.notes ? (cand.notes ? `${cand.notes}\n${dto.notes}` : dto.notes) : undefined,
        },
        omit: { documentCpf: true },
      });
      await this.log(tx, ctx, 'hr.candidate.transition', 'hr_candidate', id, { from: cand.status, to: dto.toStatus }, requestId);
      return row;
    });
  }

  async createInterview(ctx: AuthContext, candidateId: string, dto: CreateInterviewDto, requestId?: string) {
    const cand = await this.getCandidate(ctx, candidateId);
    if (['HIRED', 'REJECTED', 'WITHDRAWN'].includes(cand.status)) {
      throw new BadRequestException(`Candidate is ${cand.status}; interviews cannot be scheduled`);
    }
    if (dto.interviewerUserId) {
      const member = await this.prisma.organizationMembership.findFirst({
        where: { userId: dto.interviewerUserId, organizationId: ctx.organizationId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!member) throw new BadRequestException('Interviewer is not an active member of this organization');
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrInterview.create({
        data: {
          organizationId: ctx.organizationId,
          candidateId,
          scheduledAt: new Date(dto.scheduledAt),
          interviewerUserId: dto.interviewerUserId,
          score: dto.score,
          feedback: dto.feedback,
          outcome: dto.outcome,
        },
      });
      await this.log(tx, ctx, 'hr.interview.create', 'hr_interview', row.id, { candidateId, scheduledAt: row.scheduledAt }, requestId);
      return row;
    });
  }

  async updateInterview(ctx: AuthContext, id: string, dto: UpdateInterviewDto, requestId?: string) {
    const existing = await this.prisma.hrInterview.findFirst({ where: { id, organizationId: ctx.organizationId } });
    if (!existing) throw new NotFoundException('Interview not found');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hrInterview.update({
        where: { id },
        data: {
          scheduledAt: toDate(dto.scheduledAt),
          score: dto.score,
          feedback: dto.feedback,
          outcome: dto.outcome,
        },
      });
      await this.log(tx, ctx, 'hr.interview.update', 'hr_interview', id, { changedFields: Object.keys(dto) }, requestId);
      return row;
    });
  }

  async convertCandidate(ctx: AuthContext, id: string, dto: ConvertCandidateDto, requestId?: string) {
    const cand = await this.prisma.hrCandidate.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { opening: { include: { requisition: true } } },
    });
    if (!cand) throw new NotFoundException('Candidate not found');
    if (cand.convertedEmployeeId) throw new ConflictException('Candidate was already converted to an employee');
    if (cand.status !== 'OFFER') {
      throw new BadRequestException(`Candidate must be in OFFER status to be converted (current: ${cand.status})`);
    }
    if (dto.baseSalary !== undefined) this.assertCompensation(ctx);

    const requisition = cand.opening?.requisition ?? null;
    const departmentId = dto.departmentId ?? requisition?.departmentId ?? undefined;
    const jobRoleId = dto.jobRoleId ?? requisition?.jobRoleId ?? undefined;
    const positionId = dto.positionId ?? cand.opening?.positionId ?? undefined;
    const branchId = dto.branchId ?? requisition?.branchId ?? undefined;

    await this.assertBranch(this.prisma, ctx, branchId);
    await this.assertDepartment(this.prisma, ctx, departmentId);
    await this.assertJobRole(this.prisma, ctx, jobRoleId);
    await this.assertPosition(this.prisma, ctx, positionId);
    await this.assertSchedule(this.prisma, ctx, dto.workScheduleId);
    await this.assertManager(this.prisma, ctx, dto.managerId);
    if (cand.documentCpf) {
      const dup = await this.prisma.hrEmployee.findFirst({
        where: { organizationId: ctx.organizationId, documentCpf: cand.documentCpf },
        select: { id: true },
      });
      if (dup) throw new ConflictException('An employee with this CPF already exists');
    }

    const hiredAt = toDate(dto.hiredAt) ?? today();
    return this.prisma.$transaction(async (tx) => {
      // claim the candidate atomically so concurrent conversions cannot both succeed
      const claim = await tx.hrCandidate.updateMany({
        where: { id, organizationId: ctx.organizationId, convertedEmployeeId: null, status: 'OFFER' },
        data: { status: 'HIRED' },
      });
      if (claim.count !== 1) throw new ConflictException('Candidate was already converted to an employee');

      const number = await this.docs.next(ctx.organizationId, cand.companyId, 'HR_EMPLOYEE', tx);
      let emp;
      try {
        emp = await tx.hrEmployee.create({
          data: {
            organizationId: ctx.organizationId,
            companyId: cand.companyId,
            branchId,
            number,
            fullName: cand.fullName,
            email: cand.email,
            phone: cand.phone,
            documentCpf: cand.documentCpf,
            departmentId,
            jobRoleId,
            positionId,
            managerId: dto.managerId,
            workScheduleId: dto.workScheduleId,
            employmentType: dto.employmentType,
            employmentStatus: 'DRAFT',
            baseSalary: optDec(dto.baseSalary),
            currency: dto.currency,
            createdById: ctx.userId,
          },
        });
      } catch (e) {
        rethrowUnique(e, 'Employee already exists (duplicate CPF or number)');
      }
      await tx.hrCandidate.update({ where: { id }, data: { convertedEmployeeId: emp.id } });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.HR_EMPLOYEE_CREATED,
        aggregateType: 'hr_employee',
        aggregateId: emp.id,
        payload: { number: emp.number, status: emp.employmentStatus, candidateId: id },
        idempotencyKey: `hr.employee_created:${emp.id}`,
        tx,
      });
      if (dto.activate) {
        await this.doAdmit(tx, ctx, emp.id, positionId ?? null, hiredAt, `Converted from candidate ${cand.number}`, requestId);
      }
      if (requisition) await this.fillRequisitionIfComplete(tx, ctx, requisition.id);
      await this.log(
        tx,
        ctx,
        'hr.candidate.convert',
        'hr_candidate',
        id,
        { employeeId: emp.id, employeeNumber: emp.number, activated: !!dto.activate },
        requestId,
      );
      const employee = await tx.hrEmployee.findUniqueOrThrow({ where: { id: emp.id } });
      return { candidateId: id, employee: this.stripSalary(ctx, employee) };
    });
  }

  /* ───────────────────────── project allocations ───────────────────────── */

  async listAllocations(ctx: AuthContext, q: AllocationListQueryDto) {
    const { page, pageSize } = normalizePagination(q);
    const on = toDate(q.activeOn);
    const where: Prisma.HrEmployeeProjectAllocationWhereInput = {
      organizationId: ctx.organizationId,
      ...(q.employeeId ? { employeeId: q.employeeId } : {}),
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(on
        ? {
            AND: [
              { OR: [{ startDate: null }, { startDate: { lte: on } }] },
              { OR: [{ endDate: null }, { endDate: { gte: on } }] },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.hrEmployeeProjectAllocation.count({ where }),
      this.prisma.hrEmployeeProjectAllocation.findMany({
        where,
        orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { employee: { select: { id: true, number: true, fullName: true } } },
      }),
    ]);
    const projectIds = [...new Set(rows.map((r) => r.projectId))];
    const projects = projectIds.length
      ? await this.prisma.project.findMany({
          where: { id: { in: projectIds }, organizationId: ctx.organizationId },
          select: { id: true, number: true, name: true, status: true },
        })
      : [];
    const pm = new Map(projects.map((p) => [p.id, p]));
    return {
      data: rows.map((r) => ({ ...r, project: pm.get(r.projectId) ?? null })),
      meta: buildPagination(page, pageSize, total),
    };
  }

  private async computeAllocationLoad(
    tx: Tx | PrismaService,
    ctx: AuthContext,
    employeeId: string,
    pct: Prisma.Decimal,
    start: Date | null,
    end: Date | null,
    excludeId?: string,
  ) {
    const existing = await tx.hrEmployeeProjectAllocation.findMany({
      where: {
        organizationId: ctx.organizationId,
        employeeId,
        ...(excludeId ? { id: { not: excludeId } } : {}),
        AND: [
          ...(end ? [{ OR: [{ startDate: null }, { startDate: { lte: end } }] }] : []),
          ...(start ? [{ OR: [{ endDate: null }, { endDate: { gte: start } }] }] : []),
        ],
      },
      select: { startDate: true, endDate: true, allocationPct: true },
    });
    const peak = peakAllocation(
      existing.map((e) => ({ start: e.startDate, end: e.endDate, pct: e.allocationPct })),
      { start, end, pct },
    );
    if (peak.greaterThan(ALLOCATION_HARD_LIMIT_PCT)) {
      throw new BadRequestException(
        `Allocation would reach ${peak.toDecimalPlaces(2).toString()}% for this period (hard limit ${ALLOCATION_HARD_LIMIT_PCT}%)`,
      );
    }
    const warnings: string[] = [];
    if (peak.greaterThan(ALLOCATION_WARN_PCT)) {
      warnings.push(`Employee is over-allocated: ${peak.toDecimalPlaces(2).toString()}% (> ${ALLOCATION_WARN_PCT}%) in this period`);
    }
    return { peak, warnings };
  }

  async createAllocation(ctx: AuthContext, dto: CreateHrAllocationDto, requestId?: string) {
    assertDateRange(dto.startDate, dto.endDate, 'Allocation period');
    const emp = await this.findEmployee(ctx, dto.employeeId);
    if (emp.employmentStatus !== 'ACTIVE') {
      throw new BadRequestException(`Employee must be ACTIVE to be allocated (current: ${emp.employmentStatus})`);
    }
    const project = await this.prisma.project.findFirst({
      where: { id: dto.projectId, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true, status: true, companyId: true },
    });
    if (!project) throw new BadRequestException('Project not found');
    if (project.status === 'COMPLETED' || project.status === 'CANCELLED') {
      throw new BadRequestException(`Project is ${project.status}`);
    }
    const pct = d(dto.allocationPct ?? 100);
    const start = toDate(dto.startDate) ?? null;
    const end = toDate(dto.endDate) ?? null;

    return this.prisma.$transaction(async (tx) => {
      // serialise concurrent allocations of the same employee
      await tx.$queryRaw`SELECT id FROM hr_employees WHERE id = ${emp.id}::uuid FOR UPDATE`;
      const { warnings } = await this.computeAllocationLoad(tx, ctx, emp.id, pct, start, end);
      const row = await tx.hrEmployeeProjectAllocation.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: emp.companyId,
          employeeId: emp.id,
          projectId: dto.projectId,
          roleName: dto.roleName,
          allocationPct: pct,
          plannedHours: optDec(dto.plannedHours),
          startDate: start,
          endDate: end,
          notes: dto.notes,
          createdById: ctx.userId,
        },
      });

      // Optional: mirror into the Projects resource plan when the employee is a system user.
      let projectSynced = false;
      if (emp.userId) {
        const mirror = await tx.projectResourceAllocation.findFirst({
          where: {
            projectId: dto.projectId,
            userId: emp.userId,
            roleName: dto.roleName ?? null,
            organizationId: ctx.organizationId,
          },
          select: { id: true },
        });
        if (!mirror) {
          await tx.projectResourceAllocation.create({
            data: {
              organizationId: ctx.organizationId,
              companyId: project.companyId,
              projectId: dto.projectId,
              userId: emp.userId,
              roleName: dto.roleName,
              plannedHours: optDec(dto.plannedHours),
              startDate: start,
              endDate: end,
            },
          });
          projectSynced = true;
        }
      }

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.HR_ALLOCATION_CREATED,
        aggregateType: 'hr_employee_project_allocation',
        aggregateId: row.id,
        payload: { employeeId: emp.id, projectId: dto.projectId, allocationPct: pct.toString() },
        idempotencyKey: `hr.allocation_created:${row.id}`,
        tx,
      });
      await this.log(
        tx,
        ctx,
        'hr.allocation.create',
        'hr_employee_project_allocation',
        row.id,
        { employeeId: emp.id, projectId: dto.projectId, allocationPct: pct.toString(), projectSynced, warnings },
        requestId,
      );
      return { ...row, warnings, projectResourceSynced: projectSynced };
    });
  }

  async updateAllocation(ctx: AuthContext, id: string, dto: UpdateHrAllocationDto, requestId?: string) {
    const existing = await this.prisma.hrEmployeeProjectAllocation.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) throw new NotFoundException('Allocation not found');
    const start = dto.startDate !== undefined ? new Date(dto.startDate) : existing.startDate;
    const end = dto.endDate !== undefined ? new Date(dto.endDate) : existing.endDate;
    assertDateRange(start, end, 'Allocation period');
    const pct = dto.allocationPct !== undefined ? d(dto.allocationPct) : existing.allocationPct;

    const onlyClosing = Object.keys(dto).every((k) => k === 'endDate' || k === 'notes');
    const emp = await this.findEmployee(ctx, existing.employeeId);
    if (!onlyClosing && emp.employmentStatus !== 'ACTIVE') {
      throw new BadRequestException(`Employee must be ACTIVE to change allocation (current: ${emp.employmentStatus})`);
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM hr_employees WHERE id = ${emp.id}::uuid FOR UPDATE`;
      const { warnings } = await this.computeAllocationLoad(tx, ctx, emp.id, pct, start, end, id);
      const row = await tx.hrEmployeeProjectAllocation.update({
        where: { id },
        data: {
          roleName: dto.roleName,
          allocationPct: dto.allocationPct !== undefined ? pct : undefined,
          plannedHours: optDec(dto.plannedHours),
          startDate: toDate(dto.startDate),
          endDate: toDate(dto.endDate),
          notes: dto.notes,
        },
      });
      await this.log(
        tx,
        ctx,
        'hr.allocation.update',
        'hr_employee_project_allocation',
        id,
        { changedFields: Object.keys(dto), warnings },
        requestId,
      );
      return { ...row, warnings };
    });
  }
}
