import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EVENT_TYPES, PERMISSIONS, PermissionCode } from '@core/contracts';
import {
  Prisma,
  WorkflowApprovalDecision,
  WorkflowInstanceStatus,
  WorkflowNodeType,
  WorkflowTaskStatus,
  WorkflowTimerStatus,
  WorkflowVersionStatus,
} from '@prisma/client';
import * as crypto from 'node:crypto';
import { DocumentNumberService } from '../../common/commercial/document-number.service';
import { buildPagination, normalizePagination, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { OutboxService } from '../outbox/outbox.service';
import {
  CommentWorkflowTaskDto,
  CreateWorkflowDefinitionDto,
  CreateWorkflowVersionDto,
  DecideWorkflowTaskDto,
  DelegateWorkflowTaskDto,
  StartWorkflowInstanceDto,
  UpdateWorkflowDraftDto,
  UpdateWorkflowTaskSlaDto,
  WorkflowInstanceQueryDto,
  WorkflowTaskQueryDto,
} from './dto/workflow.dto';
import { evaluateConditionExpression } from './workflow-expression';
import { WorkflowIntegrationsService } from './workflow-integrations.service';
import { GraphNodeInput, GraphTransitionInput, validateWorkflowGraph } from './workflow-validator';

const FORBIDDEN_CONTEXT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeJsonObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (FORBIDDEN_CONTEXT_KEYS.has(k)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = sanitizeJsonObject(v);
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item) ? sanitizeJsonObject(item) : item,
      );
    } else {
      out[k] = v;
    }
  }
  return out;
}

@Injectable()
export class WorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbers: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly integrations: WorkflowIntegrationsService,
    private readonly config: ConfigService,
  ) {}

  /* ───────────────────────── worker auth ───────────────────────── */

  verifyWorkerSignature(timestampHeader?: string, signatureHeader?: string, payload = '') {
    if (!timestampHeader || !signatureHeader) {
      throw new UnauthorizedException('Missing worker authentication headers');
    }
    const ts = Number(timestampHeader);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60_000) {
      throw new UnauthorizedException('Expired worker request timestamp');
    }
    const secret = this.config.get<string>('JWT_ACCESS_SECRET') || '';
    if (!secret) {
      throw new UnauthorizedException('Worker authentication secret not configured');
    }
    const expected = crypto.createHmac('sha256', secret).update(`${timestampHeader}:${payload}`).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signatureHeader, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid worker signature');
    }
  }

  private async buildUserAuthContext(organizationId: string, userId?: string | null): Promise<AuthContext> {
    if (!userId) {
      return {
        userId: '00000000-0000-0000-0000-000000000000',
        email: 'system@core.local',
        name: 'System',
        sessionId: 'system-worker',
        organizationId,
        permissions: [],
      };
    }
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { organizationId, userId, status: 'ACTIVE' },
      include: {
        user: { select: { email: true, name: true } },
      },
    });
    if (!membership) {
      return {
        userId,
        email: 'unknown@core.local',
        name: 'Unknown',
        sessionId: 'system-worker',
        organizationId,
        permissions: [],
      };
    }
    const userRoles = await this.prisma.userRole.findMany({
      where: { organizationId, userId },
      include: {
        role: { include: { rolePermissions: { include: { permission: true } } } },
      },
    });
    const permissions = Array.from(
      new Set(
        userRoles.flatMap((ur) => ur.role.rolePermissions.map((rp) => rp.permission.code as PermissionCode)),
      ),
    );
    return {
      userId,
      email: membership.user.email,
      name: membership.user.name,
      sessionId: 'system-worker',
      organizationId,
      permissions,
    };
  }

  private async getUserRolesInOrg(organizationId: string, userId: string): Promise<string[]> {
    const rows = await this.prisma.userRole.findMany({
      where: { organizationId, userId },
      include: { role: { select: { code: true } } },
    });
    return rows.map((r) => r.role.code);
  }

  private async resolveUsersByRole(
    tx: Prisma.TransactionClient,
    organizationId: string,
    roleCode: string,
  ): Promise<string[]> {
    const rows = await tx.userRole.findMany({
      where: {
        organizationId,
        role: { code: roleCode },
        user: { status: 'ACTIVE', deletedAt: null },
      },
      select: { userId: true },
      take: 25,
    });
    return Array.from(new Set(rows.map((r) => r.userId)));
  }

  private async assertOrgCompany(
    tx: Prisma.TransactionClient,
    organizationId: string,
    companyId?: string | null,
  ): Promise<string> {
    if (companyId) {
      const c = await tx.company.findFirst({
        where: { id: companyId, organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!c) throw new BadRequestException('Company not found in organization');
      return c.id;
    }
    const first = await tx.company.findFirst({
      where: { organizationId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!first) throw new BadRequestException('No active company found for organization');
    return first.id;
  }

  private async assertOrgUser(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
  ) {
    const m = await tx.organizationMembership.findFirst({
      where: { organizationId, userId, status: 'ACTIVE' },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!m) throw new NotFoundException('User not found or inactive in organization');
    return m.user;
  }

  /* ───────────────────────── definitions & versioning ───────────────────────── */

  async listDefinitions(ctx: AuthContext, query: PaginationQueryDto & { category?: string; activeOnly?: string }) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.WorkflowDefinitionWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.category ? { category: query.category } : {}),
      ...(query.activeOnly === 'true' ? { isActive: true } : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.workflowDefinition.count({ where }),
      this.prisma.workflowDefinition.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { updatedAt: 'desc' },
        include: {
          versions: {
            orderBy: { version: 'desc' },
            select: {
              id: true,
              version: true,
              status: true,
              preventSelfApproval: true,
              defaultSlaMinutes: true,
              escalationRoleCode: true,
              publishedAt: true,
              createdAt: true,
            },
          },
          _count: { select: { instances: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getDefinition(ctx: AuthContext, id: string) {
    const def = await this.prisma.workflowDefinition.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          include: {
            nodes: true,
            transitions: {
              include: {
                fromNode: { select: { nodeKey: true } },
                toNode: { select: { nodeKey: true } },
              },
            },
          },
        },
      },
    });
    if (!def) throw new NotFoundException('Workflow definition not found');
    return def;
  }

  async createDefinition(ctx: AuthContext, dto: CreateWorkflowDefinitionDto, requestId?: string) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.workflowDefinition.findUnique({
      where: { organizationId_code: { organizationId: ctx.organizationId, code } },
    });
    if (existing) throw new ConflictException(`Workflow code ${code} already exists`);

    const nodes: GraphNodeInput[] =
      dto.nodes && dto.nodes.length > 0
        ? dto.nodes
        : [
            { nodeKey: 'start', nodeType: 'START', label: 'Início', posX: 80, posY: 160, configJson: {} },
            {
              nodeKey: 'task_1',
              nodeType: 'APPROVAL',
              label: 'Aprovação Inicial',
              posX: 320,
              posY: 160,
              configJson: { assigneeRoleCode: 'org_admin', slaMinutes: dto.defaultSlaMinutes ?? 1440 },
            },
            { nodeKey: 'end', nodeType: 'END', label: 'Fim', posX: 580, posY: 160, configJson: {} },
          ];
    const transitions: GraphTransitionInput[] =
      dto.transitions && dto.transitions.length > 0
        ? dto.transitions
        : [
            { edgeKey: 'e_start_task', fromNodeKey: 'start', toNodeKey: 'task_1', label: 'Iniciar' },
            { edgeKey: 'e_task_end', fromNodeKey: 'task_1', toNodeKey: 'end', label: 'Concluir' },
          ];

    return this.prisma.$transaction(async (tx) => {
      if (dto.companyId) await this.assertOrgCompany(tx, ctx.organizationId, dto.companyId);
      if (dto.ownerUserId) await this.assertOrgUser(tx, ctx.organizationId, dto.ownerUserId);

      const def = await tx.workflowDefinition.create({
        data: {
          organizationId: ctx.organizationId,
          companyId: dto.companyId ?? null,
          code,
          name: dto.name,
          description: dto.description,
          category: dto.category,
          businessModule: dto.businessModule,
          ownerUserId: dto.ownerUserId ?? ctx.userId,
          latestVersion: 1,
          createdById: ctx.userId,
        },
      });

      const ver = await tx.workflowVersion.create({
        data: {
          organizationId: ctx.organizationId,
          definitionId: def.id,
          version: 1,
          status: WorkflowVersionStatus.DRAFT,
          preventSelfApproval: dto.preventSelfApproval ?? true,
          defaultSlaMinutes: dto.defaultSlaMinutes ?? 1440,
          escalationRoleCode: dto.escalationRoleCode ?? 'org_admin',
          graphJson: sanitizeJsonObject({ nodes, transitions }) as Prisma.InputJsonValue,
          createdById: ctx.userId,
        },
      });

      await this.persistVersionGraph(tx, ver.id, nodes, transitions);

      await this.audit.record({
        ctx,
        action: 'workflow.definition.create',
        resourceType: 'workflow_definition',
        resourceId: def.id,
        changes: { after: { code, name: dto.name, version: 1 } },
        requestId,
        tx,
      });

      return tx.workflowDefinition.findUniqueOrThrow({
        where: { id: def.id },
        include: { versions: { include: { nodes: true, transitions: true } } },
      });
    });
  }

  private async persistVersionGraph(
    tx: Prisma.TransactionClient,
    versionId: string,
    nodes: GraphNodeInput[],
    transitions: GraphTransitionInput[],
  ) {
    await tx.workflowTransition.deleteMany({ where: { versionId } });
    await tx.workflowNode.deleteMany({ where: { versionId } });

    const keyToId = new Map<string, string>();
    for (const n of nodes) {
      const created = await tx.workflowNode.create({
        data: {
          versionId,
          nodeKey: n.nodeKey,
          nodeType: n.nodeType,
          label: n.label,
          posX: Math.round(n.posX ?? 100),
          posY: Math.round(n.posY ?? 100),
          configJson: sanitizeJsonObject(n.configJson ?? {}) as Prisma.InputJsonValue,
        },
      });
      keyToId.set(n.nodeKey, created.id);
    }

    for (const e of transitions) {
      const fromId = keyToId.get(e.fromNodeKey);
      const toId = keyToId.get(e.toNodeKey);
      if (!fromId || !toId) continue;
      await tx.workflowTransition.create({
        data: {
          versionId,
          edgeKey: e.edgeKey,
          fromNodeId: fromId,
          toNodeId: toId,
          label: e.label ?? null,
          conditionExpr:
            e.conditionExpr !== undefined && e.conditionExpr !== null
              ? (e.conditionExpr as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          isDefault: Boolean(e.isDefault),
          priority: e.priority ?? 0,
        },
      });
    }
  }

  async updateDraftVersion(
    ctx: AuthContext,
    definitionId: string,
    versionId: string,
    dto: UpdateWorkflowDraftDto,
    requestId?: string,
  ) {
    const version = await this.prisma.workflowVersion.findFirst({
      where: { id: versionId, definitionId, organizationId: ctx.organizationId },
    });
    if (!version) throw new NotFoundException('Workflow version not found');
    if (version.status !== 'DRAFT') {
      throw new ConflictException(
        'Published or archived workflow versions are immutable; create a new draft version to edit',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.ownerUserId) await this.assertOrgUser(tx, ctx.organizationId, dto.ownerUserId);

      if (dto.name || dto.description !== undefined || dto.category !== undefined || dto.businessModule !== undefined || dto.ownerUserId) {
        await tx.workflowDefinition.update({
          where: { id: definitionId },
          data: {
            ...(dto.name ? { name: dto.name } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.category !== undefined ? { category: dto.category } : {}),
            ...(dto.businessModule !== undefined ? { businessModule: dto.businessModule } : {}),
            ...(dto.ownerUserId ? { ownerUserId: dto.ownerUserId } : {}),
          },
        });
      }

      await tx.workflowVersion.update({
        where: { id: versionId },
        data: {
          ...(dto.preventSelfApproval !== undefined ? { preventSelfApproval: dto.preventSelfApproval } : {}),
          ...(dto.defaultSlaMinutes !== undefined ? { defaultSlaMinutes: dto.defaultSlaMinutes } : {}),
          ...(dto.escalationRoleCode !== undefined ? { escalationRoleCode: dto.escalationRoleCode } : {}),
          graphJson: sanitizeJsonObject({
            nodes: dto.nodes,
            transitions: dto.transitions,
          }) as Prisma.InputJsonValue,
        },
      });

      await this.persistVersionGraph(tx, versionId, dto.nodes, dto.transitions);

      await this.audit.record({
        ctx,
        action: 'workflow.version.update_draft',
        resourceType: 'workflow_version',
        resourceId: versionId,
        changes: { after: { nodeCount: dto.nodes.length, transitionCount: dto.transitions.length } },
        requestId,
        tx,
      });

      return this.getVersionDetails(tx, versionId);
    });
  }

  private async getVersionDetails(tx: Prisma.TransactionClient, versionId: string) {
    return tx.workflowVersion.findUniqueOrThrow({
      where: { id: versionId },
      include: {
        nodes: true,
        transitions: {
          include: {
            fromNode: { select: { nodeKey: true } },
            toNode: { select: { nodeKey: true } },
          },
        },
      },
    });
  }

  async createNewVersion(
    ctx: AuthContext,
    definitionId: string,
    dto: CreateWorkflowVersionDto,
    requestId?: string,
  ) {
    const def = await this.prisma.workflowDefinition.findFirst({
      where: { id: definitionId, organizationId: ctx.organizationId },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          include: {
            nodes: true,
            transitions: {
              include: {
                fromNode: { select: { nodeKey: true } },
                toNode: { select: { nodeKey: true } },
              },
            },
          },
        },
      },
    });
    if (!def) throw new NotFoundException('Workflow definition not found');

    const source =
      (dto.sourceVersionId && def.versions.find((v) => v.id === dto.sourceVersionId)) ||
      (def.publishedVersionId && def.versions.find((v) => v.id === def.publishedVersionId)) ||
      def.versions[0];
    if (!source) throw new BadRequestException('No source version available');

    const nextVersionNum = def.latestVersion + 1;
    const nodes: GraphNodeInput[] = source.nodes.map((n) => ({
      nodeKey: n.nodeKey,
      nodeType: n.nodeType,
      label: n.label,
      posX: n.posX,
      posY: n.posY,
      configJson: (n.configJson as Record<string, unknown>) || {},
    }));
    const transitions: GraphTransitionInput[] = source.transitions.map((t) => ({
      edgeKey: t.edgeKey,
      fromNodeKey: t.fromNode.nodeKey,
      toNodeKey: t.toNode.nodeKey,
      label: t.label,
      conditionExpr: t.conditionExpr as GraphTransitionInput['conditionExpr'],
      isDefault: t.isDefault,
      priority: t.priority,
    }));

    return this.prisma.$transaction(async (tx) => {
      await tx.workflowDefinition.update({
        where: { id: def.id },
        data: { latestVersion: nextVersionNum },
      });

      const created = await tx.workflowVersion.create({
        data: {
          organizationId: ctx.organizationId,
          definitionId: def.id,
          version: nextVersionNum,
          status: WorkflowVersionStatus.DRAFT,
          preventSelfApproval: source.preventSelfApproval,
          defaultSlaMinutes: source.defaultSlaMinutes,
          escalationRoleCode: source.escalationRoleCode,
          graphJson: sanitizeJsonObject({ nodes, transitions }) as Prisma.InputJsonValue,
          createdById: ctx.userId,
        },
      });
      await this.persistVersionGraph(tx, created.id, nodes, transitions);

      await this.audit.record({
        ctx,
        action: 'workflow.version.create',
        resourceType: 'workflow_version',
        resourceId: created.id,
        changes: { after: { version: nextVersionNum, sourceVersion: source.version } },
        requestId,
        tx,
      });

      return this.getVersionDetails(tx, created.id);
    });
  }

  async validateVersion(ctx: AuthContext, definitionId: string, versionId: string) {
    const version = await this.prisma.workflowVersion.findFirst({
      where: { id: versionId, definitionId, organizationId: ctx.organizationId },
      include: {
        nodes: true,
        transitions: {
          include: {
            fromNode: { select: { nodeKey: true } },
            toNode: { select: { nodeKey: true } },
          },
        },
      },
    });
    if (!version) throw new NotFoundException('Workflow version not found');

    const nodes: GraphNodeInput[] = version.nodes.map((n) => ({
      nodeKey: n.nodeKey,
      nodeType: n.nodeType,
      label: n.label,
      posX: n.posX,
      posY: n.posY,
      configJson: (n.configJson as Record<string, unknown>) || {},
    }));
    const transitions: GraphTransitionInput[] = version.transitions.map((t) => ({
      edgeKey: t.edgeKey,
      fromNodeKey: t.fromNode.nodeKey,
      toNodeKey: t.toNode.nodeKey,
      label: t.label,
      conditionExpr: t.conditionExpr as GraphTransitionInput['conditionExpr'],
      isDefault: t.isDefault,
      priority: t.priority,
    }));

    return validateWorkflowGraph(nodes, transitions);
  }

  async publishVersion(ctx: AuthContext, definitionId: string, versionId: string, requestId?: string) {
    const version = await this.prisma.workflowVersion.findFirst({
      where: { id: versionId, definitionId, organizationId: ctx.organizationId },
      include: {
        definition: true,
        nodes: true,
        transitions: {
          include: {
            fromNode: { select: { nodeKey: true } },
            toNode: { select: { nodeKey: true } },
          },
        },
      },
    });
    if (!version) throw new NotFoundException('Workflow version not found');
    if (version.status === 'PUBLISHED') return this.getVersionDetails(this.prisma, version.id);
    if (version.status === 'ARCHIVED') {
      throw new ConflictException('Archived workflow versions cannot be re-published; clone a new draft version');
    }

    const validation = await this.validateVersion(ctx, definitionId, versionId);
    if (!validation.valid) {
      throw new BadRequestException({
        message: 'Workflow graph validation failed',
        validationErrors: validation.errors,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.workflowVersion.updateMany({
        where: { definitionId, status: WorkflowVersionStatus.PUBLISHED },
        data: { status: WorkflowVersionStatus.ARCHIVED },
      });

      const published = await tx.workflowVersion.update({
        where: { id: versionId },
        data: {
          status: WorkflowVersionStatus.PUBLISHED,
          publishedAt: new Date(),
          publishedById: ctx.userId,
        },
      });

      await tx.workflowDefinition.update({
        where: { id: definitionId },
        data: { publishedVersionId: versionId, isActive: true },
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.WORKFLOW_DEFINITION_PUBLISHED,
        aggregateType: 'workflow_definition',
        aggregateId: definitionId,
        payload: {
          code: version.definition.code,
          versionId: published.id,
          version: published.version,
        },
        idempotencyKey: `workflow.definition_published:${versionId}`,
        tx,
      });

      await this.audit.record({
        ctx,
        action: 'workflow.version.publish',
        resourceType: 'workflow_version',
        resourceId: versionId,
        changes: { after: { status: 'PUBLISHED', version: published.version } },
        requestId,
        tx,
      });

      return this.getVersionDetails(tx, versionId);
    });
  }

  /* ───────────────────────── instances & execution engine ───────────────────────── */

  async startInstance(ctx: AuthContext, dto: StartWorkflowInstanceDto, requestId?: string) {
    if (dto.idempotencyKey) {
      const existing = await this.prisma.workflowInstance.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existing) {
        if (existing.organizationId !== ctx.organizationId) {
          throw new ConflictException('Idempotency key already bound to another tenant');
        }
        return this.getInstance(ctx, existing.id);
      }
    }

    const def = await this.prisma.workflowDefinition.findFirst({
      where: {
        organizationId: ctx.organizationId,
        ...(dto.definitionId ? { id: dto.definitionId } : {}),
        ...(dto.definitionCode ? { code: dto.definitionCode.trim().toUpperCase() } : {}),
      },
      include: {
        versions: {
          where: { status: WorkflowVersionStatus.PUBLISHED },
          take: 1,
          include: { nodes: true },
        },
      },
    });
    if (!def) throw new NotFoundException('Workflow definition not found');
    if (!def.isActive) throw new BadRequestException('Workflow definition is inactive');

    const version =
      (def.publishedVersionId
        ? await this.prisma.workflowVersion.findFirst({
            where: { id: def.publishedVersionId, organizationId: ctx.organizationId },
            include: { nodes: true },
          })
        : null) || def.versions[0];

    if (!version || version.status !== 'PUBLISHED') {
      throw new BadRequestException('Workflow definition does not have a published version');
    }

    const startNode = version.nodes.find((n) => n.nodeType === 'START');
    if (!startNode) throw new BadRequestException('Published version has no START node');

    const instance = await this.prisma.$transaction(async (tx) => {
      const companyId = await this.assertOrgCompany(tx, ctx.organizationId, dto.companyId ?? ctx.companyId);
      if (dto.branchId) {
        const b = await tx.branch.findFirst({
          where: { id: dto.branchId, organizationId: ctx.organizationId, companyId },
        });
        if (!b) throw new BadRequestException('Branch not found for company');
      }

      const number = await this.numbers.next(ctx.organizationId, companyId, 'WORKFLOW_INSTANCE', tx);
      const baseContext = sanitizeJsonObject({
        ...(dto.context ?? {}),
        businessModule: dto.businessModule ?? def.businessModule ?? null,
        businessEntityType: dto.businessEntityType ?? null,
        businessEntityId: dto.businessEntityId ?? null,
        initiatorUserId: ctx.userId,
      });

      const created = await tx.workflowInstance.create({
        data: {
          organizationId: ctx.organizationId,
          companyId,
          branchId: dto.branchId ?? ctx.branchId ?? null,
          number,
          definitionId: def.id,
          versionId: version.id,
          businessModule: dto.businessModule ?? def.businessModule ?? null,
          businessEntityType: dto.businessEntityType ?? null,
          businessEntityId: dto.businessEntityId ?? null,
          status: WorkflowInstanceStatus.RUNNING,
          initiatorUserId: ctx.userId,
          currentNodeKeys: [startNode.nodeKey],
          contextJson: baseContext as Prisma.InputJsonValue,
          idempotencyKey: dto.idempotencyKey ?? null,
        },
      });

      await tx.workflowToken.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: created.id,
          nodeKey: startNode.nodeKey,
          status: 'ACTIVE',
        },
      });

      await tx.workflowExecutionLog.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: created.id,
          nodeKey: startNode.nodeKey,
          eventType: 'INSTANCE_STARTED',
          actorUserId: ctx.userId,
          message: `Instância ${number} iniciada (v${version.version})`,
          dataJson: { definitionCode: def.code, version: version.version } as Prisma.InputJsonValue,
        },
      });

      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.WORKFLOW_INSTANCE_STARTED,
        aggregateType: 'workflow_instance',
        aggregateId: created.id,
        payload: {
          number,
          definitionId: def.id,
          definitionCode: def.code,
          versionId: version.id,
          businessModule: created.businessModule,
          businessEntityId: created.businessEntityId,
        },
        idempotencyKey: `workflow.instance_started:${created.id}`,
        tx,
      });

      await this.audit.record({
        ctx,
        action: 'workflow.instance.start',
        resourceType: 'workflow_instance',
        resourceId: created.id,
        changes: { after: { number, definitionCode: def.code, version: version.version } },
        requestId,
        tx,
      });

      return created;
    });

    await this.advanceInstanceTokens(instance.id, ctx, requestId);
    return this.getInstance(ctx, instance.id);
  }

  private async createNotificationsForTarget(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      instanceId: string;
      taskId?: string | null;
      kind: string;
      title: string;
      message: string;
      userIds: string[];
    },
  ) {
    const uniqueUsers = Array.from(new Set(params.userIds.filter(Boolean)));
    for (const userId of uniqueUsers) {
      await tx.workflowNotification.create({
        data: {
          organizationId: params.organizationId,
          userId,
          instanceId: params.instanceId,
          taskId: params.taskId ?? null,
          kind: params.kind,
          title: params.title,
          message: params.message,
        },
      });
    }
  }

  async advanceInstanceTokens(instanceId: string, actorCtx: AuthContext, requestId?: string): Promise<void> {
    const MAX_STEPS = 80;
    for (let step = 0; step < MAX_STEPS; step++) {
      const outcome = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM workflow_instances WHERE id = ${instanceId}::uuid FOR UPDATE`;

        const instance = await tx.workflowInstance.findUnique({
          where: { id: instanceId },
          include: {
            definition: { select: { id: true, code: true, name: true } },
            version: {
              include: {
                nodes: true,
                transitions: {
                  include: {
                    fromNode: { select: { nodeKey: true } },
                    toNode: { select: { nodeKey: true } },
                  },
                },
              },
            },
          },
        });
        if (!instance) return { action: 'DONE' as const };
        if (['COMPLETED', 'CANCELLED', 'FAILED', 'SUSPENDED'].includes(instance.status)) {
          return { action: 'DONE' as const };
        }

        const activeToken = await tx.workflowToken.findFirst({
          where: { instanceId, status: 'ACTIVE' },
          orderBy: { createdAt: 'asc' },
        });

        if (!activeToken) {
          const waitingTokens = await tx.workflowToken.findMany({
            where: { instanceId, status: 'WAITING' },
            select: { nodeKey: true },
          });
          if (waitingTokens.length > 0) {
            await tx.workflowInstance.update({
              where: { id: instanceId },
              data: {
                status: WorkflowInstanceStatus.WAITING,
                currentNodeKeys: Array.from(new Set(waitingTokens.map((t) => t.nodeKey))),
                versionLock: { increment: 1 },
              },
            });
          } else {
            await this.finalizeInstanceCompleted(tx, instance, actorCtx, requestId);
          }
          return { action: 'DONE' as const };
        }

        const node = instance.version.nodes.find((n) => n.nodeKey === activeToken.nodeKey);
        if (!node) {
          await this.failInstanceInTx(
            tx,
            instance,
            activeToken.id,
            activeToken.nodeKey,
            'MISSING_NODE',
            `Nó ${activeToken.nodeKey} não encontrado na versão publicada`,
          );
          return { action: 'DONE' as const };
        }

        const outgoing = instance.version.transitions
          .filter((t) => t.fromNode.nodeKey === node.nodeKey)
          .sort((a, b) => Number(a.isDefault) - Number(b.isDefault) || a.priority - b.priority || a.edgeKey.localeCompare(b.edgeKey));
        const incoming = instance.version.transitions.filter((t) => t.toNode.nodeKey === node.nodeKey);
        const cfg = (node.configJson as Record<string, unknown>) || {};
        const contextObj = (instance.contextJson as Record<string, unknown>) || {};

        if (node.nodeType === 'START') {
          await tx.workflowToken.update({
            where: { id: activeToken.id },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
          await tx.workflowExecutionLog.create({
            data: {
              organizationId: instance.organizationId,
              instanceId,
              nodeKey: node.nodeKey,
              eventType: 'NODE_EXECUTED',
              actorUserId: actorCtx.userId,
              message: `Nó inicial "${node.label}" executado`,
            },
          });
          for (const edge of outgoing) {
            await tx.workflowToken.create({
              data: {
                organizationId: instance.organizationId,
                instanceId,
                nodeKey: edge.toNode.nodeKey,
                status: 'ACTIVE',
                arrivedFromEdge: edge.edgeKey,
              },
            });
          }
          return { action: 'CONTINUE' as const };
        }

        if (node.nodeType === 'END') {
          await tx.workflowToken.update({
            where: { id: activeToken.id },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
          await tx.workflowExecutionLog.create({
            data: {
              organizationId: instance.organizationId,
              instanceId,
              nodeKey: node.nodeKey,
              eventType: 'NODE_EXECUTED',
              actorUserId: actorCtx.userId,
              message: `Nó final "${node.label}" atingido`,
            },
          });
          return { action: 'CONTINUE' as const };
        }

        if (node.nodeType === 'USER_TASK' || node.nodeType === 'APPROVAL') {
          const existingTask = await tx.workflowTask.findFirst({
            where: { instanceId, tokenId: activeToken.id },
          });
          if (!existingTask) {
            let assigneeUserId: string | null =
              typeof cfg.assigneeUserId === 'string' && cfg.assigneeUserId ? cfg.assigneeUserId : null;
            if (cfg.assigneeType === 'INITIATOR') {
              assigneeUserId = instance.initiatorUserId ?? null;
            }
            const assigneeRoleCode =
              typeof cfg.assigneeRoleCode === 'string' && cfg.assigneeRoleCode ? cfg.assigneeRoleCode : null;

            const slaMinutes =
              Number(cfg.slaMinutes ?? 0) > 0
                ? Number(cfg.slaMinutes)
                : (instance.version.defaultSlaMinutes ?? 1440);
            const now = Date.now();
            const dueAt = new Date(now + slaMinutes * 60_000);
            const escMin = Number(cfg.escalationMinutes ?? 0);
            const escalationAt =
              escMin > 0
                ? new Date(now + escMin * 60_000)
                : instance.version.escalationRoleCode
                  ? dueAt
                  : null;

            const taskNum = await this.numbers.next(instance.organizationId, instance.companyId, 'WORKFLOW_TASK', tx);
            const task = await tx.workflowTask.create({
              data: {
                organizationId: instance.organizationId,
                companyId: instance.companyId,
                number: taskNum,
                instanceId,
                tokenId: activeToken.id,
                nodeKey: node.nodeKey,
                taskType: node.nodeType,
                title: (typeof cfg.title === 'string' && cfg.title) || node.label,
                description:
                  (typeof cfg.description === 'string' && cfg.description) ||
                  `${instance.definition.name} (${instance.number})`,
                assigneeUserId,
                assigneeRoleCode,
                priority: (typeof cfg.priority === 'string' && cfg.priority) || 'MEDIUM',
                status: WorkflowTaskStatus.PENDING,
                dueAt,
                slaMinutes,
                escalationAt,
              },
            });

            const targetUserIds = assigneeUserId
              ? [assigneeUserId]
              : assigneeRoleCode
                ? await this.resolveUsersByRole(tx, instance.organizationId, assigneeRoleCode)
                : [];
            await this.createNotificationsForTarget(tx, {
              organizationId: instance.organizationId,
              instanceId,
              taskId: task.id,
              kind: node.nodeType === 'APPROVAL' ? 'APPROVAL_PENDING' : 'TASK_ASSIGNED',
              title: `${node.nodeType === 'APPROVAL' ? 'Aprovação pendente' : 'Nova tarefa'}: ${task.title}`,
              message: `Instância ${instance.number} (${instance.definition.name}) aguarda sua ação na etapa "${node.label}".`,
              userIds: targetUserIds,
            });

            await tx.workflowExecutionLog.create({
              data: {
                organizationId: instance.organizationId,
                instanceId,
                nodeKey: node.nodeKey,
                taskId: task.id,
                eventType: 'TASK_ASSIGNED',
                actorUserId: actorCtx.userId,
                message: `Tarefa ${taskNum} (${node.label}) criada`,
                dataJson: { assigneeUserId, assigneeRoleCode, dueAt: dueAt.toISOString() } as Prisma.InputJsonValue,
              },
            });

            await this.outbox.enqueue({
              organizationId: instance.organizationId,
              eventType: EVENT_TYPES.WORKFLOW_TASK_ASSIGNED,
              aggregateType: 'workflow_task',
              aggregateId: task.id,
              payload: {
                taskId: task.id,
                taskNumber: taskNum,
                instanceId,
                assigneeUserId,
                assigneeRoleCode,
              },
              idempotencyKey: `workflow.task_assigned:${task.id}`,
              tx,
            });
          }

          await tx.workflowToken.update({
            where: { id: activeToken.id },
            data: { status: 'WAITING' },
          });
          return { action: 'CONTINUE' as const };
        }

        if (node.nodeType === 'EXCLUSIVE_GATEWAY') {
          let chosen: (typeof outgoing)[number] | undefined;
          for (const edge of outgoing) {
            if (edge.isDefault) continue;
            if (edge.conditionExpr === null || edge.conditionExpr === undefined) {
              chosen = edge;
              break;
            }
            if (evaluateConditionExpression(edge.conditionExpr as never, contextObj)) {
              chosen = edge;
              break;
            }
          }
          if (!chosen) {
            chosen = outgoing.find((e) => e.isDefault);
          }
          if (!chosen) {
            await this.failInstanceInTx(
              tx,
              instance,
              activeToken.id,
              node.nodeKey,
              'GATEWAY_NO_MATCH',
              `Nenhuma condição do gateway "${node.label}" foi satisfeita e não há saída padrão`,
            );
            return { action: 'DONE' as const };
          }

          await tx.workflowToken.update({
            where: { id: activeToken.id },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
          await tx.workflowToken.create({
            data: {
              organizationId: instance.organizationId,
              instanceId,
              nodeKey: chosen.toNode.nodeKey,
              status: 'ACTIVE',
              arrivedFromEdge: chosen.edgeKey,
            },
          });
          await tx.workflowExecutionLog.create({
            data: {
              organizationId: instance.organizationId,
              instanceId,
              nodeKey: node.nodeKey,
              eventType: 'GATEWAY_ROUTED',
              actorUserId: actorCtx.userId,
              message: `Gateway "${node.label}" selecionou "${chosen.label || chosen.edgeKey}" -> ${chosen.toNode.nodeKey}`,
            },
          });
          return { action: 'CONTINUE' as const };
        }

        if (node.nodeType === 'PARALLEL_GATEWAY') {
          if (incoming.length >= 2) {
            await tx.workflowToken.update({
              where: { id: activeToken.id },
              data: { status: 'WAITING' },
            });
            const waitingHere = await tx.workflowToken.findMany({
              where: { instanceId, nodeKey: node.nodeKey, status: 'WAITING' },
              orderBy: { createdAt: 'asc' },
            });

            const expectedEdges = new Set(incoming.map((e) => e.edgeKey));
            const matchedTokenIds: string[] = [];
            const seenEdges = new Set<string>();
            for (const wt of waitingHere) {
              if (wt.arrivedFromEdge && expectedEdges.has(wt.arrivedFromEdge) && !seenEdges.has(wt.arrivedFromEdge)) {
                seenEdges.add(wt.arrivedFromEdge);
                matchedTokenIds.push(wt.id);
              }
            }
            const readyToJoin =
              seenEdges.size >= expectedEdges.size ||
              (waitingHere.length >= incoming.length && matchedTokenIds.length === 0);

            if (readyToJoin) {
              const consumeIds =
                matchedTokenIds.length >= incoming.length
                  ? matchedTokenIds
                  : waitingHere.slice(0, incoming.length).map((t) => t.id);

              await tx.workflowToken.updateMany({
                where: { id: { in: consumeIds } },
                data: { status: 'COMPLETED', completedAt: new Date() },
              });
              for (const edge of outgoing) {
                await tx.workflowToken.create({
                  data: {
                    organizationId: instance.organizationId,
                    instanceId,
                    nodeKey: edge.toNode.nodeKey,
                    status: 'ACTIVE',
                    arrivedFromEdge: edge.edgeKey,
                    branchGroupKey: node.nodeKey,
                  },
                });
              }
              await tx.workflowExecutionLog.create({
                data: {
                  organizationId: instance.organizationId,
                  instanceId,
                  nodeKey: node.nodeKey,
                  eventType: 'PARALLEL_JOIN_COMPLETED',
                  actorUserId: actorCtx.userId,
                  message: `Sincronização paralela "${node.label}" concluída (${consumeIds.length} ramos)`,
                },
              });
            } else {
              await tx.workflowExecutionLog.create({
                data: {
                  organizationId: instance.organizationId,
                  instanceId,
                  nodeKey: node.nodeKey,
                  eventType: 'PARALLEL_JOIN_WAITING',
                  actorUserId: actorCtx.userId,
                  message: `Ramo paralelo chegou em "${node.label}" (${waitingHere.length}/${incoming.length})`,
                },
              });
            }
            return { action: 'CONTINUE' as const };
          }

          // Pure split / fork
          await tx.workflowToken.update({
            where: { id: activeToken.id },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
          for (const edge of outgoing) {
            await tx.workflowToken.create({
              data: {
                organizationId: instance.organizationId,
                instanceId,
                nodeKey: edge.toNode.nodeKey,
                status: 'ACTIVE',
                arrivedFromEdge: edge.edgeKey,
                branchGroupKey: node.nodeKey,
              },
            });
          }
          await tx.workflowExecutionLog.create({
            data: {
              organizationId: instance.organizationId,
              instanceId,
              nodeKey: node.nodeKey,
              eventType: 'PARALLEL_SPLIT',
              actorUserId: actorCtx.userId,
              message: `Gateway paralelo "${node.label}" abriu ${outgoing.length} ramos`,
            },
          });
          return { action: 'CONTINUE' as const };
        }

        if (node.nodeType === 'TIMER') {
          const existingTimer = await tx.workflowTimer.findFirst({
            where: { instanceId, tokenId: activeToken.id },
          });
          if (!existingTimer) {
            const delayMs =
              Math.max(0, Number(cfg.delayMinutes ?? 0) * 60_000) +
              Math.max(0, Number(cfg.delaySeconds ?? 0) * 1000);
            const fireAt =
              typeof cfg.fireAt === 'string' && cfg.fireAt.trim()
                ? new Date(cfg.fireAt)
                : new Date(Date.now() + Math.max(1000, delayMs));

            const timer = await tx.workflowTimer.create({
              data: {
                organizationId: instance.organizationId,
                instanceId,
                tokenId: activeToken.id,
                nodeKey: node.nodeKey,
                status: WorkflowTimerStatus.PENDING,
                fireAt,
                idempotencyKey: `wf-timer:${instanceId}:${activeToken.id}:${node.nodeKey}`,
              },
            });

            await this.outbox.enqueue({
              organizationId: instance.organizationId,
              eventType: EVENT_TYPES.WORKFLOW_TIMER_SCHEDULED,
              aggregateType: 'workflow_timer',
              aggregateId: timer.id,
              payload: {
                timerId: timer.id,
                instanceId,
                nodeKey: node.nodeKey,
                fireAt: fireAt.toISOString(),
                delayMs: Math.max(0, fireAt.getTime() - Date.now()),
              },
              idempotencyKey: `workflow.timer_scheduled:${timer.id}`,
              tx,
            });

            await tx.workflowExecutionLog.create({
              data: {
                organizationId: instance.organizationId,
                instanceId,
                nodeKey: node.nodeKey,
                eventType: 'TIMER_SCHEDULED',
                actorUserId: actorCtx.userId,
                message: `Timer "${node.label}" agendado para ${fireAt.toISOString()}`,
              },
            });
          }

          await tx.workflowToken.update({
            where: { id: activeToken.id },
            data: { status: 'WAITING' },
          });
          return { action: 'CONTINUE' as const };
        }

        if (node.nodeType === 'NOTIFICATION') {
          const targetUsers: string[] = [];
          if (typeof cfg.recipientUserId === 'string' && cfg.recipientUserId) targetUsers.push(cfg.recipientUserId);
          if (cfg.recipientType === 'INITIATOR' && instance.initiatorUserId) {
            targetUsers.push(instance.initiatorUserId);
          }
          if (typeof cfg.recipientRoleCode === 'string' && cfg.recipientRoleCode) {
            targetUsers.push(...(await this.resolveUsersByRole(tx, instance.organizationId, cfg.recipientRoleCode)));
          }
          await this.createNotificationsForTarget(tx, {
            organizationId: instance.organizationId,
            instanceId,
            kind: 'WORKFLOW_NOTIFICATION',
            title: (typeof cfg.title === 'string' && cfg.title) || node.label,
            message:
              (typeof cfg.message === 'string' && cfg.message) ||
              `Notificação automática do fluxo ${instance.definition.name} (${instance.number}).`,
            userIds: targetUsers,
          });
          await tx.workflowToken.update({
            where: { id: activeToken.id },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
          for (const edge of outgoing) {
            await tx.workflowToken.create({
              data: {
                organizationId: instance.organizationId,
                instanceId,
                nodeKey: edge.toNode.nodeKey,
                status: 'ACTIVE',
                arrivedFromEdge: edge.edgeKey,
              },
            });
          }
          await tx.workflowExecutionLog.create({
            data: {
              organizationId: instance.organizationId,
              instanceId,
              nodeKey: node.nodeKey,
              eventType: 'NOTIFICATION_SENT',
              actorUserId: actorCtx.userId,
              message: `Notificação "${node.label}" enviada para ${targetUsers.length} destinatário(s)`,
            },
          });
          return { action: 'CONTINUE' as const };
        }

        if (node.nodeType === 'SERVICE_TASK') {
          return {
            action: 'SERVICE_TASK' as const,
            serviceTask: {
              tokenId: activeToken.id,
              nodeKey: node.nodeKey,
              label: node.label,
              config: cfg,
              outgoing: outgoing.map((e) => ({ edgeKey: e.edgeKey, toNodeKey: e.toNode.nodeKey })),
              entityId:
                (typeof cfg.entityId === 'string' && cfg.entityId) ||
                (typeof contextObj.businessEntityId === 'string' && contextObj.businessEntityId) ||
                instance.businessEntityId ||
                undefined,
              notes:
                (typeof cfg.notes === 'string' && cfg.notes) ||
                (typeof contextObj.approvalJustification === 'string' && contextObj.approvalJustification) ||
                `Workflow ${instance.number}`,
              organizationId: instance.organizationId,
              initiatorUserId: instance.initiatorUserId,
              instanceNumber: instance.number,
            },
          };
        }

        return { action: 'DONE' as const };
      });

      if (outcome.action === 'DONE') break;
      if (outcome.action === 'CONTINUE') continue;

      if (outcome.action === 'SERVICE_TASK') {
        const st = outcome.serviceTask;
        const actionKey = typeof st.config.actionKey === 'string' ? st.config.actionKey : '';
        let execResult: { actionKey: string; module: string; entityId: string; status: string } | null = null;
        let execError: string | null = null;
        try {
          execResult = await this.integrations.executeAction(
            actorCtx,
            actionKey,
            { entityId: st.entityId, reason: st.notes, notes: st.notes },
            requestId,
          );
        } catch (err) {
          execError = err instanceof Error ? err.message : String(err);
        }

        await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM workflow_instances WHERE id = ${instanceId}::uuid FOR UPDATE`;
          const instance = await tx.workflowInstance.findUnique({ where: { id: instanceId } });
          if (!instance) return;

          if (execError) {
            await this.failInstanceInTx(
              tx,
              instance,
              st.tokenId,
              st.nodeKey,
              'SERVICE_TASK_FAILED',
              execError,
              { actionKey, entityId: st.entityId },
            );
            return;
          }

          const currentCtx = (instance.contextJson as Record<string, unknown>) || {};
          const mergedCtx = sanitizeJsonObject({
            ...currentCtx,
            lastServiceAction: actionKey,
            lastServiceResult: execResult,
          });

          await tx.workflowInstance.update({
            where: { id: instanceId },
            data: {
              contextJson: mergedCtx as Prisma.InputJsonValue,
              versionLock: { increment: 1 },
            },
          });
          await tx.workflowToken.update({
            where: { id: st.tokenId },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
          for (const edge of st.outgoing) {
            await tx.workflowToken.create({
              data: {
                organizationId: instance.organizationId,
                instanceId,
                nodeKey: edge.toNodeKey,
                status: 'ACTIVE',
                arrivedFromEdge: edge.edgeKey,
              },
            });
          }
          await tx.workflowExecutionLog.create({
            data: {
              organizationId: instance.organizationId,
              instanceId,
              nodeKey: st.nodeKey,
              eventType: 'SERVICE_TASK_EXECUTED',
              actorUserId: actorCtx.userId,
              message: `Integração "${actionKey}" executada com sucesso (${execResult?.status})`,
              dataJson: execResult as unknown as Prisma.InputJsonValue,
            },
          });
        });

        if (execError) break;
      }
    }
  }

  private async failInstanceInTx(
    tx: Prisma.TransactionClient,
    instance: { id: string; organizationId: string; number: string; initiatorUserId: string | null },
    tokenId: string,
    nodeKey: string,
    errorCode: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    await tx.workflowToken.update({
      where: { id: tokenId },
      data: { status: 'FAILED', completedAt: new Date() },
    });
    await tx.workflowExecutionError.create({
      data: {
        organizationId: instance.organizationId,
        instanceId: instance.id,
        nodeKey,
        errorCode,
        message,
        detailsJson: sanitizeJsonObject(details ?? {}) as Prisma.InputJsonValue,
      },
    });
    await tx.workflowInstance.update({
      where: { id: instance.id },
      data: { status: WorkflowInstanceStatus.FAILED, versionLock: { increment: 1 } },
    });
    await tx.workflowExecutionLog.create({
      data: {
        organizationId: instance.organizationId,
        instanceId: instance.id,
        nodeKey,
        eventType: 'EXECUTION_FAILED',
        message,
        dataJson: { errorCode } as Prisma.InputJsonValue,
      },
    });
    await this.outbox.enqueue({
      organizationId: instance.organizationId,
      eventType: EVENT_TYPES.WORKFLOW_INSTANCE_FAILED,
      aggregateType: 'workflow_instance',
      aggregateId: instance.id,
      payload: { number: instance.number, nodeKey, errorCode, message },
      idempotencyKey: `workflow.instance_failed:${instance.id}:${tokenId}`,
      tx,
    });
    if (instance.initiatorUserId) {
      await this.createNotificationsForTarget(tx, {
        organizationId: instance.organizationId,
        instanceId: instance.id,
        kind: 'INSTANCE_FAILED',
        title: `Falha no processo ${instance.number}`,
        message,
        userIds: [instance.initiatorUserId],
      });
    }
  }

  private async finalizeInstanceCompleted(
    tx: Prisma.TransactionClient,
    instance: { id: string; organizationId: string; number: string; initiatorUserId: string | null },
    actorCtx: AuthContext,
    requestId?: string,
  ) {
    await tx.workflowInstance.update({
      where: { id: instance.id },
      data: {
        status: WorkflowInstanceStatus.COMPLETED,
        completedAt: new Date(),
        currentNodeKeys: [],
        versionLock: { increment: 1 },
      },
    });
    await tx.workflowExecutionLog.create({
      data: {
        organizationId: instance.organizationId,
        instanceId: instance.id,
        eventType: 'INSTANCE_COMPLETED',
        actorUserId: actorCtx.userId,
        message: `Processo ${instance.number} concluído`,
      },
    });
    await this.outbox.enqueue({
      organizationId: instance.organizationId,
      eventType: EVENT_TYPES.WORKFLOW_INSTANCE_COMPLETED,
      aggregateType: 'workflow_instance',
      aggregateId: instance.id,
      payload: { number: instance.number },
      idempotencyKey: `workflow.instance_completed:${instance.id}`,
      tx,
    });
    await this.audit.record({
      ctx: actorCtx,
      action: 'workflow.instance.complete',
      resourceType: 'workflow_instance',
      resourceId: instance.id,
      changes: { after: { status: 'COMPLETED' } },
      requestId,
      tx,
    });
    if (instance.initiatorUserId) {
      await this.createNotificationsForTarget(tx, {
        organizationId: instance.organizationId,
        instanceId: instance.id,
        kind: 'INSTANCE_COMPLETED',
        title: `Processo ${instance.number} concluído`,
        message: `A execução do processo ${instance.number} foi concluída.`,
        userIds: [instance.initiatorUserId],
      });
    }
  }

  async listInstances(ctx: AuthContext, query: WorkflowInstanceQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.WorkflowInstanceWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.definitionId ? { definitionId: query.definitionId } : {}),
      ...(query.businessModule ? { businessModule: query.businessModule } : {}),
      ...(query.initiatorUserId ? { initiatorUserId: query.initiatorUserId } : {}),
      ...(query.category ? { definition: { category: query.category } } : {}),
      ...(query.from || query.to
        ? {
            startedAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { number: { contains: query.search, mode: 'insensitive' } },
              { definition: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [total, data] = await this.prisma.$transaction([
      this.prisma.workflowInstance.count({ where }),
      this.prisma.workflowInstance.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { startedAt: 'desc' },
        include: {
          definition: { select: { code: true, name: true, category: true, businessModule: true } },
          version: { select: { version: true } },
          _count: { select: { tasks: true, approvals: true, errors: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getInstance(ctx: AuthContext, id: string) {
    const inst = await this.prisma.workflowInstance.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        definition: { select: { id: true, code: true, name: true, category: true, businessModule: true } },
        version: {
          include: {
            nodes: true,
            transitions: {
              include: {
                fromNode: { select: { nodeKey: true } },
                toNode: { select: { nodeKey: true } },
              },
            },
          },
        },
        tokens: { orderBy: { createdAt: 'asc' } },
        tasks: {
          orderBy: { createdAt: 'asc' },
          include: {
            approval: true,
            comments: { orderBy: { createdAt: 'asc' } },
          },
        },
        approvals: { orderBy: { decidedAt: 'asc' } },
        timers: { orderBy: { createdAt: 'asc' } },
        logs: { orderBy: { createdAt: 'asc' } },
        errors: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!inst) throw new NotFoundException('Workflow instance not found');
    return inst;
  }

  async suspendInstance(ctx: AuthContext, id: string, reason?: string, requestId?: string) {
    const inst = await this.prisma.workflowInstance.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!inst) throw new NotFoundException('Workflow instance not found');
    if (!['RUNNING', 'WAITING'].includes(inst.status)) {
      throw new ConflictException(`Cannot suspend instance in status ${inst.status}`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.workflowInstance.update({
        where: { id },
        data: { status: WorkflowInstanceStatus.SUSPENDED, versionLock: { increment: 1 } },
      });
      await tx.workflowExecutionLog.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: id,
          eventType: 'INSTANCE_SUSPENDED',
          actorUserId: ctx.userId,
          message: reason || 'Processo suspenso manualmente',
        },
      });
      await this.audit.record({
        ctx,
        action: 'workflow.instance.suspend',
        resourceType: 'workflow_instance',
        resourceId: id,
        changes: { after: { status: 'SUSPENDED', reason } },
        requestId,
        tx,
      });
    });
    return this.getInstance(ctx, id);
  }

  async resumeInstance(ctx: AuthContext, id: string, reason?: string, requestId?: string) {
    const inst = await this.prisma.workflowInstance.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!inst) throw new NotFoundException('Workflow instance not found');
    if (inst.status !== 'SUSPENDED') {
      throw new ConflictException(`Only SUSPENDED instances can be resumed (current: ${inst.status})`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.workflowInstance.update({
        where: { id },
        data: { status: WorkflowInstanceStatus.RUNNING, versionLock: { increment: 1 } },
      });
      await tx.workflowExecutionLog.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: id,
          eventType: 'INSTANCE_RESUMED',
          actorUserId: ctx.userId,
          message: reason || 'Processo retomado',
        },
      });
      await this.audit.record({
        ctx,
        action: 'workflow.instance.resume',
        resourceType: 'workflow_instance',
        resourceId: id,
        changes: { after: { status: 'RUNNING', reason } },
        requestId,
        tx,
      });
    });
    await this.advanceInstanceTokens(id, ctx, requestId);
    return this.getInstance(ctx, id);
  }

  async cancelInstance(ctx: AuthContext, id: string, reason?: string, requestId?: string) {
    const inst = await this.prisma.workflowInstance.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!inst) throw new NotFoundException('Workflow instance not found');
    if (['COMPLETED', 'CANCELLED'].includes(inst.status)) {
      throw new ConflictException(`Instance already ${inst.status}`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.workflowToken.updateMany({
        where: { instanceId: id, status: { in: ['ACTIVE', 'WAITING'] } },
        data: { status: 'CANCELLED', completedAt: new Date() },
      });
      await tx.workflowTask.updateMany({
        where: { instanceId: id, status: { in: ['PENDING', 'CLAIMED'] } },
        data: { status: WorkflowTaskStatus.CANCELLED, completedAt: new Date(), completedByUserId: ctx.userId },
      });
      await tx.workflowTimer.updateMany({
        where: { instanceId: id, status: WorkflowTimerStatus.PENDING },
        data: { status: WorkflowTimerStatus.CANCELLED },
      });
      await tx.workflowInstance.update({
        where: { id },
        data: {
          status: WorkflowInstanceStatus.CANCELLED,
          completedAt: new Date(),
          currentNodeKeys: [],
          versionLock: { increment: 1 },
        },
      });
      await tx.workflowExecutionLog.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: id,
          eventType: 'INSTANCE_CANCELLED',
          actorUserId: ctx.userId,
          message: reason || 'Processo cancelado',
        },
      });
      await this.outbox.enqueue({
        organizationId: ctx.organizationId,
        eventType: EVENT_TYPES.WORKFLOW_INSTANCE_CANCELLED,
        aggregateType: 'workflow_instance',
        aggregateId: id,
        payload: { number: inst.number, reason },
        idempotencyKey: `workflow.instance_cancelled:${id}`,
        tx,
      });
      await this.audit.record({
        ctx,
        action: 'workflow.instance.cancel',
        resourceType: 'workflow_instance',
        resourceId: id,
        changes: { after: { status: 'CANCELLED', reason } },
        requestId,
        tx,
      });
    });
    return this.getInstance(ctx, id);
  }

  async retryFailedInstance(ctx: AuthContext, id: string, requestId?: string) {
    const inst = await this.prisma.workflowInstance.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!inst) throw new NotFoundException('Workflow instance not found');
    if (inst.status !== 'FAILED') throw new ConflictException('Only FAILED instances can be retried');

    await this.prisma.$transaction(async (tx) => {
      await tx.workflowToken.updateMany({
        where: { instanceId: id, status: 'FAILED' },
        data: { status: 'ACTIVE', completedAt: null },
      });
      await tx.workflowExecutionError.updateMany({
        where: { instanceId: id, resolvedAt: null },
        data: { resolvedAt: new Date() },
      });
      await tx.workflowInstance.update({
        where: { id },
        data: { status: WorkflowInstanceStatus.RUNNING, versionLock: { increment: 1 } },
      });
      await tx.workflowExecutionLog.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: id,
          eventType: 'INSTANCE_RETRIED',
          actorUserId: ctx.userId,
          message: 'Reexecução manual solicitada após falha',
        },
      });
    });
    await this.advanceInstanceTokens(id, ctx, requestId);
    return this.getInstance(ctx, id);
  }

  /* ───────────────────────── tasks & approvals ───────────────────────── */

  async listTasks(ctx: AuthContext, query: WorkflowTaskQueryDto) {
    const { page, pageSize } = normalizePagination(query);
    const roles = await this.getUserRolesInOrg(ctx.organizationId, ctx.userId);
    const isAdmin = ctx.permissions.includes(PERMISSIONS.WORKFLOW_ADMIN);
    const scope = query.scope || 'mine';

    const andConditions: Prisma.WorkflowTaskWhereInput[] = [];

    if (query.search) {
      andConditions.push({
        OR: [
          { number: { contains: query.search, mode: 'insensitive' } },
          { title: { contains: query.search, mode: 'insensitive' } },
          { instance: { number: { contains: query.search, mode: 'insensitive' } } },
          { instance: { definition: { name: { contains: query.search, mode: 'insensitive' } } } },
        ],
      });
    }

    if (scope === 'mine') {
      andConditions.push({
        OR: [{ assigneeUserId: ctx.userId }, { claimedByUserId: ctx.userId }],
      });
    } else if (scope === 'group') {
      andConditions.push({ assigneeUserId: null });
      if (!isAdmin) {
        andConditions.push({ assigneeRoleCode: { in: roles.length > 0 ? roles : ['__none__'] } });
      }
    } else if (!isAdmin) {
      andConditions.push({
        OR: [
          { assigneeUserId: ctx.userId },
          { claimedByUserId: ctx.userId },
          { assigneeRoleCode: { in: roles.length > 0 ? roles : ['__none__'] } },
        ],
      });
    }

    const where: Prisma.WorkflowTaskWhereInput = {
      organizationId: ctx.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.overdue === 'true'
        ? {
            dueAt: { lt: new Date() },
            status: { in: [WorkflowTaskStatus.PENDING, WorkflowTaskStatus.CLAIMED] },
          }
        : {}),
      ...(scope === 'approvals' ? { taskType: WorkflowNodeType.APPROVAL } : {}),
      ...(andConditions.length > 0 ? { AND: andConditions } : {}),
    };

    const [total, data] = await this.prisma.$transaction([
      this.prisma.workflowTask.count({ where }),
      this.prisma.workflowTask.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy:
          query.overdue === 'true' ? [{ dueAt: 'asc' }, { createdAt: 'desc' }] : [{ createdAt: 'desc' }],
        include: {
          instance: {
            select: {
              id: true,
              number: true,
              status: true,
              initiatorUserId: true,
              businessModule: true,
              businessEntityType: true,
              businessEntityId: true,
              definition: { select: { code: true, name: true } },
            },
          },
          approval: true,
          _count: { select: { comments: true } },
        },
      }),
    ]);
    return { data, meta: buildPagination(page, pageSize, total) };
  }

  async getTask(ctx: AuthContext, id: string) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        instance: {
          include: {
            definition: { select: { id: true, code: true, name: true } },
            version: { select: { id: true, version: true, preventSelfApproval: true } },
          },
        },
        approval: true,
        comments: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!task) throw new NotFoundException('Workflow task not found');
    await this.assertCanAccessTask(ctx, task);
    return task;
  }

  private async assertCanAccessTask(
    ctx: AuthContext,
    task: { assigneeUserId: string | null; claimedByUserId: string | null; assigneeRoleCode: string | null },
  ) {
    if (ctx.permissions.includes(PERMISSIONS.WORKFLOW_ADMIN)) return;
    if (task.assigneeUserId === ctx.userId || task.claimedByUserId === ctx.userId) return;
    if (task.assigneeRoleCode && !task.assigneeUserId) {
      const roles = await this.getUserRolesInOrg(ctx.organizationId, ctx.userId);
      if (roles.includes(task.assigneeRoleCode)) return;
    }
    throw new ForbiddenException('You are not authorized to access or act on this workflow task');
  }

  async claimTask(ctx: AuthContext, taskId: string, requestId?: string) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id: taskId, organizationId: ctx.organizationId },
    });
    if (!task) throw new NotFoundException('Workflow task not found');
    await this.assertCanAccessTask(ctx, task);
    if (task.status !== 'PENDING') {
      throw new ConflictException(`Task cannot be claimed in status ${task.status}`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.workflowTask.updateMany({
        where: { id: taskId, organizationId: ctx.organizationId, version: task.version, status: 'PENDING' },
        data: {
          status: WorkflowTaskStatus.CLAIMED,
          claimedByUserId: ctx.userId,
          claimedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw new ConflictException('Task was modified concurrently');

      await tx.workflowExecutionLog.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: task.instanceId,
          nodeKey: task.nodeKey,
          taskId,
          eventType: 'TASK_CLAIMED',
          actorUserId: ctx.userId,
          message: `Tarefa ${task.number} assumida pelo usuário`,
        },
      });
      await this.audit.record({
        ctx,
        action: 'workflow.task.claim',
        resourceType: 'workflow_task',
        resourceId: taskId,
        changes: { after: { claimedByUserId: ctx.userId } },
        requestId,
        tx,
      });
      return tx.workflowTask.findUniqueOrThrow({ where: { id: taskId } });
    });
    return updated;
  }

  async delegateTask(ctx: AuthContext, taskId: string, dto: DelegateWorkflowTaskDto, requestId?: string) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id: taskId, organizationId: ctx.organizationId },
    });
    if (!task) throw new NotFoundException('Workflow task not found');
    await this.assertCanAccessTask(ctx, task);
    if (!['PENDING', 'CLAIMED'].includes(task.status)) {
      throw new ConflictException(`Task cannot be delegated in status ${task.status}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const targetUser = await this.assertOrgUser(tx, ctx.organizationId, dto.targetUserId);
      const res = await tx.workflowTask.updateMany({
        where: { id: taskId, organizationId: ctx.organizationId, version: task.version },
        data: {
          assigneeUserId: dto.targetUserId,
          claimedByUserId: null,
          claimedAt: null,
          status: WorkflowTaskStatus.PENDING,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw new ConflictException('Task was modified concurrently');

      await this.createNotificationsForTarget(tx, {
        organizationId: ctx.organizationId,
        instanceId: task.instanceId,
        taskId,
        kind: 'TASK_DELEGATED',
        title: `Tarefa delegada: ${task.title}`,
        message: `A tarefa ${task.number} foi delegada para você (${targetUser.name}).${dto.reason ? ` Motivo: ${dto.reason}` : ''}`,
        userIds: [dto.targetUserId],
      });

      await tx.workflowExecutionLog.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: task.instanceId,
          nodeKey: task.nodeKey,
          taskId,
          eventType: 'TASK_DELEGATED',
          actorUserId: ctx.userId,
          message: `Tarefa ${task.number} delegada para ${targetUser.email}`,
          dataJson: { targetUserId: dto.targetUserId, reason: dto.reason ?? null } as Prisma.InputJsonValue,
        },
      });

      await this.audit.record({
        ctx,
        action: 'workflow.task.delegate',
        resourceType: 'workflow_task',
        resourceId: taskId,
        changes: { after: { assigneeUserId: dto.targetUserId, reason: dto.reason } },
        requestId,
        tx,
      });
      return tx.workflowTask.findUniqueOrThrow({ where: { id: taskId } });
    });
  }

  async decideTask(ctx: AuthContext, taskId: string, dto: DecideWorkflowTaskDto, requestId?: string) {
    const decisionNormalized = dto.decision;
    if (!['APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'COMPLETED'].includes(decisionNormalized)) {
      throw new BadRequestException(`Invalid task decision: ${decisionNormalized}`);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM workflow_tasks WHERE id = ${taskId}::uuid FOR UPDATE`;

      const task = await tx.workflowTask.findFirst({
        where: { id: taskId, organizationId: ctx.organizationId },
        include: {
          instance: {
            include: {
              version: {
                include: {
                  nodes: true,
                  transitions: {
                    include: {
                      fromNode: { select: { nodeKey: true } },
                      toNode: { select: { nodeKey: true, nodeType: true } },
                    },
                  },
                },
              },
            },
          },
        },
      });
      if (!task) throw new NotFoundException('Workflow task not found');
      await this.assertCanAccessTask(ctx, task);

      if (dto.version !== undefined && dto.version !== task.version) {
        throw new ConflictException('Stale task version; reload before deciding');
      }
      if (!['PENDING', 'CLAIMED'].includes(task.status)) {
        throw new ConflictException(`Task already finalized (${task.status})`);
      }
      if (['COMPLETED', 'CANCELLED', 'SUSPENDED'].includes(task.instance.status)) {
        throw new ConflictException(`Instance is ${task.instance.status}`);
      }
      if (task.claimedByUserId && task.claimedByUserId !== ctx.userId && !ctx.permissions.includes(PERMISSIONS.WORKFLOW_ADMIN)) {
        throw new ForbiddenException('Task is claimed by another user');
      }

      if (task.taskType === 'APPROVAL') {
        if (task.instance.version.preventSelfApproval && task.instance.initiatorUserId === ctx.userId) {
          throw new ForbiddenException('Segregação de funções: o iniciador não pode aprovar a própria solicitação');
        }
        if (!ctx.permissions.includes(PERMISSIONS.WORKFLOW_APPROVALS_DECIDE) && !ctx.permissions.includes(PERMISSIONS.WORKFLOW_ADMIN)) {
          throw new ForbiddenException(`Missing permissions: ${PERMISSIONS.WORKFLOW_APPROVALS_DECIDE}`);
        }
        if (decisionNormalized === 'COMPLETED') {
          throw new BadRequestException('Approval tasks require APPROVED, REJECTED or CHANGES_REQUESTED');
        }
      }

      const finalStatus =
        decisionNormalized === 'REJECTED' ? WorkflowTaskStatus.REJECTED : WorkflowTaskStatus.COMPLETED;

      const updatedCount = await tx.workflowTask.updateMany({
        where: { id: taskId, version: task.version, status: { in: ['PENDING', 'CLAIMED'] } },
        data: {
          status: finalStatus,
          completedByUserId: ctx.userId,
          completedAt: new Date(),
          outcome: decisionNormalized,
          version: { increment: 1 },
        },
      });
      if (updatedCount.count === 0) {
        throw new ConflictException('Concurrent task completion detected');
      }

      if (task.taskType === 'APPROVAL') {
        await tx.workflowApproval.create({
          data: {
            organizationId: ctx.organizationId,
            instanceId: task.instanceId,
            taskId,
            decidedByUserId: ctx.userId,
            decision: decisionNormalized as WorkflowApprovalDecision,
            justification: dto.justification ?? null,
            taskVersion: task.version,
            payloadJson: sanitizeJsonObject(dto.payload ?? {}) as Prisma.InputJsonValue,
          },
        });
      }

      const curCtx = (task.instance.contextJson as Record<string, unknown>) || {};
      const nextCtx = sanitizeJsonObject({
        ...curCtx,
        ...(dto.payload ?? {}),
        lastTaskId: taskId,
        lastDecision: decisionNormalized,
        approved: decisionNormalized === 'APPROVED',
        approvalJustification: dto.justification ?? null,
      });

      await tx.workflowInstance.update({
        where: { id: task.instanceId },
        data: {
          contextJson: nextCtx as Prisma.InputJsonValue,
          status: WorkflowInstanceStatus.RUNNING,
          versionLock: { increment: 1 },
        },
      });

      await tx.workflowExecutionLog.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: task.instanceId,
          nodeKey: task.nodeKey,
          taskId,
          eventType: task.taskType === 'APPROVAL' ? `APPROVAL_${decisionNormalized}` : 'TASK_COMPLETED',
          actorUserId: ctx.userId,
          message: `Tarefa ${task.number} finalizada com decisão ${decisionNormalized}`,
          dataJson: { justification: dto.justification ?? null } as Prisma.InputJsonValue,
        },
      });

      if (task.taskType === 'APPROVAL') {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.WORKFLOW_APPROVAL_DECIDED,
          aggregateType: 'workflow_task',
          aggregateId: taskId,
          payload: {
            taskId,
            instanceId: task.instanceId,
            decision: decisionNormalized,
            decidedByUserId: ctx.userId,
            justification: dto.justification ?? null,
          },
          idempotencyKey: `workflow.approval_decided:${taskId}`,
          tx,
        });
      } else {
        await this.outbox.enqueue({
          organizationId: ctx.organizationId,
          eventType: EVENT_TYPES.WORKFLOW_TASK_COMPLETED,
          aggregateType: 'workflow_task',
          aggregateId: taskId,
          payload: { taskId, instanceId: task.instanceId, outcome: decisionNormalized },
          idempotencyKey: `workflow.task_completed:${taskId}`,
          tx,
        });
      }

      await this.audit.record({
        ctx,
        action: task.taskType === 'APPROVAL' ? 'workflow.approval.decide' : 'workflow.task.complete',
        resourceType: 'workflow_task',
        resourceId: taskId,
        changes: { after: { decision: decisionNormalized, justification: dto.justification } },
        requestId,
        tx,
      });

      if (task.instance.initiatorUserId && task.instance.initiatorUserId !== ctx.userId) {
        await this.createNotificationsForTarget(tx, {
          organizationId: ctx.organizationId,
          instanceId: task.instanceId,
          taskId,
          kind: decisionNormalized === 'REJECTED' ? 'APPROVAL_REJECTED' : 'TASK_COMPLETED',
          title: `Decisão em ${task.title}: ${decisionNormalized}`,
          message: `Processo ${task.instance.number}: decisão "${decisionNormalized}" registrada.${dto.justification ? ` Justificativa: ${dto.justification}` : ''}`,
          userIds: [task.instance.initiatorUserId],
        });
      }

      const outgoing = task.instance.version.transitions.filter((t) => t.fromNode.nodeKey === task.nodeKey);
      const hasGatewayNext = outgoing.some((t) => t.toNode.nodeType === 'EXCLUSIVE_GATEWAY');

      if (decisionNormalized === 'REJECTED' && !hasGatewayNext) {
        if (task.tokenId) {
          await tx.workflowToken.update({
            where: { id: task.tokenId },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
        }
        await tx.workflowToken.updateMany({
          where: { instanceId: task.instanceId, status: { in: ['ACTIVE', 'WAITING'] } },
          data: { status: 'CANCELLED', completedAt: new Date() },
        });
        await tx.workflowTask.updateMany({
          where: { instanceId: task.instanceId, status: { in: ['PENDING', 'CLAIMED'] }, id: { not: taskId } },
          data: { status: WorkflowTaskStatus.CANCELLED, completedAt: new Date() },
        });
        await tx.workflowInstance.update({
          where: { id: task.instanceId },
          data: {
            status: WorkflowInstanceStatus.CANCELLED,
            completedAt: new Date(),
            currentNodeKeys: [],
          },
        });
        await tx.workflowExecutionLog.create({
          data: {
            organizationId: ctx.organizationId,
            instanceId: task.instanceId,
            nodeKey: task.nodeKey,
            eventType: 'INSTANCE_CANCELLED_ON_REJECTION',
            actorUserId: ctx.userId,
            message: `Processo ${task.instance.number} encerrado por rejeição na etapa "${task.title}"`,
          },
        });
        return { instanceId: task.instanceId, advance: false };
      }

      // Advance token along outgoing transition(s)
      if (task.tokenId) {
        await tx.workflowToken.update({
          where: { id: task.tokenId },
          data: { status: 'COMPLETED', completedAt: new Date() },
        });
      }
      for (const edge of outgoing) {
        await tx.workflowToken.create({
          data: {
            organizationId: ctx.organizationId,
            instanceId: task.instanceId,
            nodeKey: edge.toNode.nodeKey,
            status: 'ACTIVE',
            arrivedFromEdge: edge.edgeKey,
          },
        });
      }
      return { instanceId: task.instanceId, advance: true };
    });

    if (result.advance) {
      await this.advanceInstanceTokens(result.instanceId, ctx, requestId);
    }
    return this.getTask(ctx, taskId);
  }

  async addTaskComment(ctx: AuthContext, taskId: string, dto: CommentWorkflowTaskDto) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id: taskId, organizationId: ctx.organizationId },
    });
    if (!task) throw new NotFoundException('Workflow task not found');
    await this.assertCanAccessTask(ctx, task);
    return this.prisma.workflowTaskComment.create({
      data: {
        organizationId: ctx.organizationId,
        taskId,
        authorUserId: ctx.userId,
        body: dto.body,
      },
    });
  }

  async updateTaskSla(ctx: AuthContext, taskId: string, dto: UpdateWorkflowTaskSlaDto, requestId?: string) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id: taskId, organizationId: ctx.organizationId },
    });
    if (!task) throw new NotFoundException('Workflow task not found');
    if (!['PENDING', 'CLAIMED'].includes(task.status)) {
      throw new ConflictException('Only open tasks can have SLA updated');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.workflowTask.update({
        where: { id: taskId },
        data: {
          ...(dto.dueAt ? { dueAt: new Date(dto.dueAt) } : {}),
          ...(dto.escalationAt ? { escalationAt: new Date(dto.escalationAt), escalatedAt: null } : {}),
          version: { increment: 1 },
        },
      });
      await tx.workflowExecutionLog.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: task.instanceId,
          nodeKey: task.nodeKey,
          taskId,
          eventType: 'TASK_SLA_UPDATED',
          actorUserId: ctx.userId,
          message: `Prazo/SLA alterado: ${dto.reason}`,
          dataJson: {
            previousDueAt: task.dueAt?.toISOString() ?? null,
            newDueAt: updated.dueAt?.toISOString() ?? null,
            reason: dto.reason,
          } as Prisma.InputJsonValue,
        },
      });
      await this.audit.record({
        ctx,
        action: 'workflow.task.sla_update',
        resourceType: 'workflow_task',
        resourceId: taskId,
        changes: { after: dto },
        requestId,
        tx,
      });
      return updated;
    });
  }

  /* ───────────────────────── timers & escalations (worker / recovery) ───────────────────────── */

  async fireTimer(timerId: string): Promise<{ fired: boolean; timerId: string; skipped?: boolean }> {
    const claimed = await this.prisma.$transaction(async (tx) => {
      const timer = await tx.workflowTimer.findUnique({
        where: { id: timerId },
        include: {
          instance: {
            include: {
              version: {
                include: {
                  transitions: {
                    include: {
                      fromNode: { select: { nodeKey: true } },
                      toNode: { select: { nodeKey: true } },
                    },
                  },
                },
              },
            },
          },
        },
      });
      if (!timer) throw new NotFoundException('Workflow timer not found');
      if (timer.status !== 'PENDING') return { skipped: true, timer };
      if (['CANCELLED', 'COMPLETED', 'SUSPENDED'].includes(timer.instance.status)) {
        return { skipped: true, timer };
      }

      const res = await tx.workflowTimer.updateMany({
        where: { id: timerId, status: WorkflowTimerStatus.PENDING },
        data: { status: WorkflowTimerStatus.FIRED, firedAt: new Date(), attempts: { increment: 1 } },
      });
      if (res.count === 0) return { skipped: true, timer };

      await tx.workflowToken.update({
        where: { id: timer.tokenId },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });

      const outgoing = timer.instance.version.transitions.filter((t) => t.fromNode.nodeKey === timer.nodeKey);
      for (const edge of outgoing) {
        await tx.workflowToken.create({
          data: {
            organizationId: timer.organizationId,
            instanceId: timer.instanceId,
            nodeKey: edge.toNode.nodeKey,
            status: 'ACTIVE',
            arrivedFromEdge: edge.edgeKey,
          },
        });
      }

      await tx.workflowInstance.update({
        where: { id: timer.instanceId },
        data: { status: WorkflowInstanceStatus.RUNNING, versionLock: { increment: 1 } },
      });

      await tx.workflowExecutionLog.create({
        data: {
          organizationId: timer.organizationId,
          instanceId: timer.instanceId,
          nodeKey: timer.nodeKey,
          eventType: 'TIMER_FIRED',
          message: `Timer disparado em ${timer.nodeKey}`,
        },
      });

      await this.outbox.enqueue({
        organizationId: timer.organizationId,
        eventType: EVENT_TYPES.WORKFLOW_TIMER_FIRED,
        aggregateType: 'workflow_timer',
        aggregateId: timer.id,
        payload: { timerId: timer.id, instanceId: timer.instanceId, nodeKey: timer.nodeKey },
        idempotencyKey: `workflow.timer_fired:${timer.id}`,
        tx,
      });

      return { skipped: false, timer };
    });

    if (claimed.skipped) {
      return { fired: false, timerId, skipped: true };
    }

    const lastApproval = await this.prisma.workflowApproval.findFirst({
      where: { instanceId: claimed.timer.instanceId },
      orderBy: { decidedAt: 'desc' },
      select: { decidedByUserId: true },
    });
    const actorUserId = lastApproval?.decidedByUserId ?? claimed.timer.instance.initiatorUserId;
    const actorCtx = await this.buildUserAuthContext(claimed.timer.organizationId, actorUserId);
    await this.advanceInstanceTokens(claimed.timer.instanceId, actorCtx);
    return { fired: true, timerId };
  }

  async processDueTimers(organizationId?: string) {
    const due = await this.prisma.workflowTimer.findMany({
      where: {
        status: WorkflowTimerStatus.PENDING,
        fireAt: { lte: new Date() },
        ...(organizationId ? { organizationId } : {}),
      },
      orderBy: { fireAt: 'asc' },
      take: 50,
    });
    const results = [];
    for (const t of due) {
      results.push(await this.fireTimer(t.id));
    }
    return { processed: results.length, results };
  }

  async processOverdueEscalations(organizationId?: string) {
    const now = new Date();
    const candidates = await this.prisma.workflowTask.findMany({
      where: {
        status: { in: [WorkflowTaskStatus.PENDING, WorkflowTaskStatus.CLAIMED] },
        escalationAt: { lte: now },
        escalatedAt: null,
        ...(organizationId ? { organizationId } : {}),
      },
      include: {
        instance: {
          include: {
            version: { select: { escalationRoleCode: true } },
            definition: { select: { name: true } },
          },
        },
      },
      take: 50,
    });

    let escalatedCount = 0;
    for (const task of candidates) {
      const done = await this.prisma.$transaction(async (tx) => {
        const res = await tx.workflowTask.updateMany({
          where: { id: task.id, escalatedAt: null, status: { in: ['PENDING', 'CLAIMED'] } },
          data: { escalatedAt: now, version: { increment: 1 } },
        });
        if (res.count === 0) return false;

        const roleCode = task.instance.version.escalationRoleCode || 'org_admin';
        const targets = await this.resolveUsersByRole(tx, task.organizationId, roleCode);
        const escalatedToUserId = targets[0] ?? null;
        if (escalatedToUserId) {
          await tx.workflowTask.update({
            where: { id: task.id },
            data: { escalatedToUserId },
          });
        }

        await this.createNotificationsForTarget(tx, {
          organizationId: task.organizationId,
          instanceId: task.instanceId,
          taskId: task.id,
          kind: 'SLA_ESCALATED',
          title: `SLA vencido — escalonamento: ${task.title}`,
          message: `A tarefa ${task.number} do processo ${task.instance.number} (${task.instance.definition.name}) atingiu o prazo de escalonamento.`,
          userIds: [...targets, ...(task.assigneeUserId ? [task.assigneeUserId] : [])],
        });

        await tx.workflowExecutionLog.create({
          data: {
            organizationId: task.organizationId,
            instanceId: task.instanceId,
            nodeKey: task.nodeKey,
            taskId: task.id,
            eventType: 'TASK_ESCALATED',
            message: `Tarefa ${task.number} escalonada para papel ${roleCode}`,
            dataJson: { escalatedToUserId, roleCode } as Prisma.InputJsonValue,
          },
        });

        await this.outbox.enqueue({
          organizationId: task.organizationId,
          eventType: EVENT_TYPES.WORKFLOW_TASK_ESCALATED,
          aggregateType: 'workflow_task',
          aggregateId: task.id,
          payload: { taskId: task.id, instanceId: task.instanceId, escalatedToUserId, roleCode },
          idempotencyKey: `workflow.task_escalated:${task.id}`,
          tx,
        });
        return true;
      });
      if (done) escalatedCount++;
    }
    return { escalatedCount };
  }

  /* ───────────────────────── notifications inbox ───────────────────────── */

  async listNotifications(ctx: AuthContext, query: PaginationQueryDto & { unreadOnly?: string }) {
    const { page, pageSize } = normalizePagination(query);
    const where: Prisma.WorkflowNotificationWhereInput = {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      ...(query.unreadOnly === 'true' ? { isRead: false } : {}),
    };
    const [total, unreadCount, data] = await this.prisma.$transaction([
      this.prisma.workflowNotification.count({ where }),
      this.prisma.workflowNotification.count({
        where: { organizationId: ctx.organizationId, userId: ctx.userId, isRead: false },
      }),
      this.prisma.workflowNotification.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return { data, unreadCount, meta: buildPagination(page, pageSize, total) };
  }

  async markNotificationRead(ctx: AuthContext, id: string) {
    const n = await this.prisma.workflowNotification.findFirst({
      where: { id, organizationId: ctx.organizationId, userId: ctx.userId },
    });
    if (!n) throw new NotFoundException('Notification not found');
    return this.prisma.workflowNotification.update({
      where: { id },
      data: { isRead: true, readAt: n.readAt ?? new Date() },
    });
  }

  async markAllNotificationsRead(ctx: AuthContext) {
    const res = await this.prisma.workflowNotification.updateMany({
      where: { organizationId: ctx.organizationId, userId: ctx.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updated: res.count };
  }

  /* ───────────────────────── dashboard & reports ───────────────────────── */

  async getDashboard(
    ctx: AuthContext,
    filters: { from?: string; to?: string; businessModule?: string; category?: string; status?: string },
  ) {
    const now = new Date();
    const instWhere: Prisma.WorkflowInstanceWhereInput = {
      organizationId: ctx.organizationId,
      ...(filters.businessModule ? { businessModule: filters.businessModule } : {}),
      ...(filters.status ? { status: filters.status as WorkflowInstanceStatus } : {}),
      ...(filters.category ? { definition: { category: filters.category } } : {}),
      ...(filters.from || filters.to
        ? {
            startedAt: {
              ...(filters.from ? { gte: new Date(filters.from) } : {}),
              ...(filters.to ? { lte: new Date(filters.to) } : {}),
            },
          }
        : {}),
    };

    const [instances, tasks, recentLogs] = await Promise.all([
      this.prisma.workflowInstance.findMany({
        where: instWhere,
        select: {
          id: true,
          status: true,
          businessModule: true,
          startedAt: true,
          completedAt: true,
          definition: { select: { category: true, name: true } },
        },
      }),
      this.prisma.workflowTask.findMany({
        where: {
          organizationId: ctx.organizationId,
          ...(filters.from || filters.to
            ? {
                createdAt: {
                  ...(filters.from ? { gte: new Date(filters.from) } : {}),
                  ...(filters.to ? { lte: new Date(filters.to) } : {}),
                },
              }
            : {}),
        },
        select: {
          id: true,
          status: true,
          taskType: true,
          nodeKey: true,
          dueAt: true,
          completedAt: true,
          createdAt: true,
          escalatedAt: true,
        },
      }),
      this.prisma.workflowExecutionLog.findMany({
        where: { organizationId: ctx.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 15,
        include: { instance: { select: { number: true } } },
      }),
    ]);

    const statusCounts: Record<string, number> = {
      RUNNING: 0,
      WAITING: 0,
      COMPLETED: 0,
      SUSPENDED: 0,
      FAILED: 0,
      CANCELLED: 0,
    };
    const byCategory: Record<string, number> = {};
    const byModule: Record<string, number> = {};
    let totalDurationMs = 0;
    let completedCount = 0;

    for (const i of instances) {
      statusCounts[i.status] = (statusCounts[i.status] ?? 0) + 1;
      const cat = i.definition.category || 'GERAL';
      byCategory[cat] = (byCategory[cat] ?? 0) + 1;
      const mod = i.businessModule || 'CORE';
      byModule[mod] = (byModule[mod] ?? 0) + 1;
      if (i.completedAt) {
        completedCount++;
        totalDurationMs += Math.max(0, i.completedAt.getTime() - i.startedAt.getTime());
      }
    }

    let pendingTasks = 0;
    let overdueTasks = 0;
    let pendingApprovals = 0;
    let slaMet = 0;
    let slaBreached = 0;
    const bottlenecks: Record<string, { nodeKey: string; openCount: number; overdueCount: number }> = {};

    for (const t of tasks) {
      const isOpen = t.status === 'PENDING' || t.status === 'CLAIMED';
      if (isOpen) {
        pendingTasks++;
        if (t.taskType === 'APPROVAL') pendingApprovals++;
        const isOverdue = Boolean(t.dueAt && t.dueAt < now);
        if (isOverdue) {
          overdueTasks++;
          slaBreached++;
        }
        if (!bottlenecks[t.nodeKey]) {
          bottlenecks[t.nodeKey] = { nodeKey: t.nodeKey, openCount: 0, overdueCount: 0 };
        }
        bottlenecks[t.nodeKey].openCount++;
        if (isOverdue) bottlenecks[t.nodeKey].overdueCount++;
      } else if (t.dueAt && t.completedAt) {
        if (t.completedAt <= t.dueAt) slaMet++;
        else slaBreached++;
      }
    }

    return {
      kpis: {
        totalInstances: instances.length,
        inProgress: statusCounts.RUNNING + statusCounts.WAITING,
        completed: statusCounts.COMPLETED,
        suspended: statusCounts.SUSPENDED,
        failed: statusCounts.FAILED,
        cancelled: statusCounts.CANCELLED,
        pendingTasks,
        overdueTasks,
        pendingApprovals,
        avgDurationMinutes: completedCount > 0 ? Math.round((totalDurationMs / completedCount / 60_000) * 10) / 10 : 0,
        slaMet,
        slaBreached,
      },
      byCategory: Object.entries(byCategory).map(([category, count]) => ({ category, count })),
      byModule: Object.entries(byModule).map(([module, count]) => ({ module, count })),
      bottlenecks: Object.values(bottlenecks).sort((a, b) => b.openCount - a.openCount),
      recentActivity: recentLogs,
    };
  }
}
