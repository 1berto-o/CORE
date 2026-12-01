import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PERMISSIONS, PermissionCode } from '@core/contracts';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthContext } from '../auth/auth.types';
import { PurchasingService } from '../purchasing/purchasing.service';
import { HrService } from '../hr/hr.service';
import { ContractsService } from '../contracts/contracts.service';
import { ProjectsService } from '../projects/projects.service';
import { FinanceService } from '../finance/finance.service';
import { FinanceRecognitionService } from '../finance/finance-recognition.service';

export interface WorkflowServiceActionSpec {
  actionKey: string;
  module: string;
  label: string;
  requiredPermission: PermissionCode;
  description: string;
  idempotencyNote: string;
}

const uuidSchema = z.string().uuid();

export const WORKFLOW_SERVICE_ACTIONS: WorkflowServiceActionSpec[] = [
  {
    actionKey: 'purchasing.approve_order',
    module: 'PURCHASING',
    label: 'Aprovar Pedido de Compra',
    requiredPermission: PERMISSIONS.PURCHASE_ORDERS_APPROVE,
    description: 'Transiciona um pedido de compra para APPROVED no módulo de Compras.',
    idempotencyNote: 'Transição de estado valida máquina de estados e gera Outbox com idempotencyKey do pedido.',
  },
  {
    actionKey: 'purchasing.cancel_order',
    module: 'PURCHASING',
    label: 'Cancelar Pedido de Compra',
    requiredPermission: PERMISSIONS.PURCHASE_ORDERS_CANCEL,
    description: 'Cancela um pedido de compra via PurchasingService.',
    idempotencyNote: 'Transição de estado validada no serviço de Compras.',
  },
  {
    actionKey: 'hr.approve_leave',
    module: 'HR',
    label: 'Aprovar Ausência/Férias RH',
    requiredPermission: PERMISSIONS.HR_ABSENCES_APPROVE,
    description: 'Aprova uma solicitação de ausência/férias via HrService (respeitando sobreposição e anti-autoaprovação).',
    idempotencyNote: 'HrService valida status REQUESTED -> APPROVED e emite Outbox idempotente.',
  },
  {
    actionKey: 'hr.reject_leave',
    module: 'HR',
    label: 'Rejeitar Ausência/Férias RH',
    requiredPermission: PERMISSIONS.HR_ABSENCES_APPROVE,
    description: 'Rejeita uma solicitação de ausência/férias via HrService.',
    idempotencyNote: 'HrService valida transição REQUESTED -> REJECTED.',
  },
  {
    actionKey: 'contracts.approve_contract',
    module: 'CONTRACTS',
    label: 'Aprovar Contrato',
    requiredPermission: PERMISSIONS.CONTRACTS_APPROVALS_MANAGE,
    description: 'Aprova um contrato em revisão via ContractsService.',
    idempotencyNote: 'ContractsService valida máquina de estados e emite Outbox idempotente.',
  },
  {
    actionKey: 'contracts.activate_contract',
    module: 'CONTRACTS',
    label: 'Ativar Contrato',
    requiredPermission: PERMISSIONS.CONTRACTS_CONTRACTS_TRANSITION,
    description: 'Ativa um contrato aprovado via ContractsService (exigindo partes e vigência).',
    idempotencyNote: 'ContractsService valida pré-requisitos de ativação.',
  },
  {
    actionKey: 'contracts.approve_amendment',
    module: 'CONTRACTS',
    label: 'Aprovar Aditivo Contratual',
    requiredPermission: PERMISSIONS.CONTRACTS_AMENDMENTS_APPROVE,
    description: 'Aprova e aplica um aditivo em revisão via ContractsService.',
    idempotencyNote: 'Apenas aditivos IN_REVIEW são aplicados.',
  },
  {
    actionKey: 'contracts.reject_amendment',
    module: 'CONTRACTS',
    label: 'Rejeitar Aditivo Contratual',
    requiredPermission: PERMISSIONS.CONTRACTS_AMENDMENTS_APPROVE,
    description: 'Rejeita um aditivo contratual em revisão via ContractsService.',
    idempotencyNote: 'Apenas aditivos IN_REVIEW são rejeitados.',
  },
  {
    actionKey: 'projects.approve_change_request',
    module: 'PROJECTS',
    label: 'Aprovar Mudança de Escopo (Projeto)',
    requiredPermission: PERMISSIONS.PROJECTS_CHANGES_MANAGE,
    description: 'Aprova uma solicitação de mudança de projeto via ProjectsService.',
    idempotencyNote: 'Valida transição de ProjectChangeRequest.',
  },
  {
    actionKey: 'projects.reject_change_request',
    module: 'PROJECTS',
    label: 'Rejeitar Mudança de Escopo (Projeto)',
    requiredPermission: PERMISSIONS.PROJECTS_CHANGES_MANAGE,
    description: 'Rejeita uma solicitação de mudança de projeto via ProjectsService.',
    idempotencyNote: 'Valida transição de ProjectChangeRequest.',
  },
  {
    actionKey: 'projects.approve_project',
    module: 'PROJECTS',
    label: 'Aprovar Projeto',
    requiredPermission: PERMISSIONS.PROJECTS_PROJECTS_TRANSITION,
    description: 'Transiciona um projeto para APPROVED via ProjectsService.',
    idempotencyNote: 'Valida máquina de estados do projeto.',
  },
  {
    actionKey: 'finance.reverse_settlement',
    module: 'FINANCE',
    label: 'Estornar Liquidação Financeira',
    requiredPermission: PERMISSIONS.FINANCE_REVERSAL,
    description: 'Executa estorno transacional de liquidação via FinanceService.',
    idempotencyNote: 'FinanceService impede estorno duplicado via reversesId e idempotencyKey.',
  },
  {
    actionKey: 'finance.recognize_payable_receipt',
    module: 'FINANCE',
    label: 'Reconhecer Conta a Pagar (Recebimento)',
    requiredPermission: PERMISSIONS.PAYABLE_CREATE,
    description: 'Reconhece título a pagar a partir de recebimento de compras via FinanceRecognitionService.',
    idempotencyNote: 'Idempotente por goodsReceiptId.',
  },
  {
    actionKey: 'finance.recognize_receivable_shipment',
    module: 'FINANCE',
    label: 'Reconhecer Conta a Receber (Expedição)',
    requiredPermission: PERMISSIONS.RECEIVABLE_CREATE,
    description: 'Reconhece título a receber a partir de expedição via FinanceRecognitionService.',
    idempotencyNote: 'Idempotente por shipmentId.',
  },
];

@Injectable()
export class WorkflowIntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purchasing: PurchasingService,
    private readonly hr: HrService,
    private readonly contracts: ContractsService,
    private readonly projects: ProjectsService,
    private readonly finance: FinanceService,
    private readonly financeRecognition: FinanceRecognitionService,
  ) {}

  listCatalog() {
    return WORKFLOW_SERVICE_ACTIONS;
  }

  async executeAction(
    ctx: AuthContext,
    actionKey: string,
    params: {
      entityId?: string;
      reason?: string;
      notes?: string;
    },
    requestId?: string,
  ): Promise<{ actionKey: string; module: string; entityId: string; status: string }> {
    const spec = WORKFLOW_SERVICE_ACTIONS.find((a) => a.actionKey === actionKey);
    if (!spec) {
      throw new BadRequestException(`Workflow service action not registered: ${actionKey}`);
    }
    if (!ctx.permissions.includes(spec.requiredPermission)) {
      throw new ForbiddenException(
        `Missing required domain permission (${spec.requiredPermission}) to execute ${actionKey}`,
      );
    }

    const parsedId = uuidSchema.safeParse(params.entityId);
    if (!parsedId.success) {
      throw new BadRequestException(`Service task "${actionKey}" requires a valid businessEntityId UUID`);
    }
    const entityId = parsedId.data;
    const reason = params.reason || params.notes || `Executed by workflow (${actionKey})`;

    switch (actionKey) {
      case 'purchasing.approve_order':
        await this.purchasing.transitionOrder(ctx, entityId, 'APPROVED', requestId);
        return { actionKey, module: spec.module, entityId, status: 'APPROVED' };

      case 'purchasing.cancel_order':
        await this.purchasing.transitionOrder(ctx, entityId, 'CANCELLED', requestId);
        return { actionKey, module: spec.module, entityId, status: 'CANCELLED' };

      case 'hr.approve_leave':
        await this.hr.approveLeaveRequest(ctx, entityId, { notes: reason }, requestId);
        return { actionKey, module: spec.module, entityId, status: 'APPROVED' };

      case 'hr.reject_leave':
        await this.hr.rejectLeaveRequest(ctx, entityId, { notes: reason }, requestId);
        return { actionKey, module: spec.module, entityId, status: 'REJECTED' };

      case 'contracts.approve_contract':
        await this.contracts.transitionContract(ctx, entityId, { toStatus: 'APPROVED', reason }, requestId);
        return { actionKey, module: spec.module, entityId, status: 'APPROVED' };

      case 'contracts.activate_contract':
        await this.contracts.transitionContract(ctx, entityId, { toStatus: 'ACTIVE', reason }, requestId);
        return { actionKey, module: spec.module, entityId, status: 'ACTIVE' };

      case 'contracts.approve_amendment':
        await this.contracts.approveAmendment(ctx, entityId, requestId);
        return { actionKey, module: spec.module, entityId, status: 'APPLIED' };

      case 'contracts.reject_amendment':
        await this.contracts.rejectAmendment(ctx, entityId, { reason }, requestId);
        return { actionKey, module: spec.module, entityId, status: 'REJECTED' };

      case 'projects.approve_change_request':
        await this.projects.transitionChangeRequest(ctx, entityId, { toStatus: 'APPROVED' }, requestId);
        return { actionKey, module: spec.module, entityId, status: 'APPROVED' };

      case 'projects.reject_change_request':
        await this.projects.transitionChangeRequest(ctx, entityId, { toStatus: 'REJECTED' }, requestId);
        return { actionKey, module: spec.module, entityId, status: 'REJECTED' };

      case 'projects.approve_project':
        await this.projects.transitionProject(ctx, entityId, { toStatus: 'APPROVED', reason }, requestId);
        return { actionKey, module: spec.module, entityId, status: 'APPROVED' };

      case 'finance.reverse_settlement':
        await this.finance.reverseSettlement(ctx, entityId, { reason }, requestId);
        return { actionKey, module: spec.module, entityId, status: 'REVERSED' };

      case 'finance.recognize_payable_receipt': {
        const receipt = await this.prisma.goodsReceipt.findFirst({
          where: { id: entityId, organizationId: ctx.organizationId },
          select: { id: true },
        });
        if (!receipt) throw new NotFoundException('Goods receipt not found for organization');
        await this.financeRecognition.recognizePayableFromGoodsReceipt(entityId);
        return { actionKey, module: spec.module, entityId, status: 'RECOGNIZED' };
      }

      case 'finance.recognize_receivable_shipment': {
        const shipment = await this.prisma.shipment.findFirst({
          where: { id: entityId, organizationId: ctx.organizationId },
          select: { id: true },
        });
        if (!shipment) throw new NotFoundException('Shipment not found for organization');
        await this.financeRecognition.recognizeReceivableFromShipment(entityId);
        return { actionKey, module: spec.module, entityId, status: 'RECOGNIZED' };
      }

      default:
        throw new BadRequestException(`Unsupported service action: ${actionKey}`);
    }
  }
}
