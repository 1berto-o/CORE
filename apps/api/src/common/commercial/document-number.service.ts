import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as crypto from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';

export type DocType =
  | 'QUOTATION'
  | 'SALES_ORDER'
  | 'PURCHASE_ORDER'
  | 'PURCHASE_REQUEST'
  | 'GOODS_RECEIPT'
  | 'STOCK_TRANSFER'
  | 'INVENTORY_COUNT'
  | 'PICK_LIST'
  | 'SHIPMENT'
  | 'PAYABLE'
  | 'RECEIVABLE'
  | 'FINANCE_SETTLEMENT'
  | 'FINANCE_TRANSFER'
  | 'BOM'
  | 'ROUTING'
  | 'PRODUCTION_ORDER'
  | 'MRP_RUN'
  | 'FREIGHT_QUOTE'
  | 'LOGISTICS_LOAD'
  | 'LOGISTICS_TRIP'
  | 'LOGISTICS_OCCURRENCE'
  | 'PROOF_OF_DELIVERY'
  | 'REVERSE_LOGISTICS'
  | 'CRM_LEAD'
  | 'CRM_OPPORTUNITY'
  | 'CRM_ACTIVITY'
  | 'PROJECT'
  | 'PROJECT_TASK'
  | 'CONTRACT'
  | 'CONTRACT_AMENDMENT'
  | 'HR_EMPLOYEE'
  | 'HR_LEAVE'
  | 'HR_REQUISITION'
  | 'HR_CANDIDATE'
  | 'WORKFLOW_INSTANCE'
  | 'WORKFLOW_TASK'
  | 'ACCOUNTING_ENTRY'
  | 'ACCOUNTING_REVERSAL'
  | 'ACCOUNTING_CLOSING'
  | 'FISCAL_DOCUMENT'
  | 'FISCAL_OBLIGATION';

const PREFIX: Record<DocType, string> = {
  QUOTATION: 'ORC',
  SALES_ORDER: 'PV',
  PURCHASE_ORDER: 'PC',
  PURCHASE_REQUEST: 'SC',
  GOODS_RECEIPT: 'RM',
  STOCK_TRANSFER: 'TR',
  INVENTORY_COUNT: 'INV',
  PICK_LIST: 'SEP',
  SHIPMENT: 'EXP',
  PAYABLE: 'CP',
  RECEIVABLE: 'CR',
  FINANCE_SETTLEMENT: 'LQ',
  FINANCE_TRANSFER: 'TF',
  BOM: 'BOM',
  ROUTING: 'ROT',
  PRODUCTION_ORDER: 'OP',
  MRP_RUN: 'MRP',
  FREIGHT_QUOTE: 'CF',
  LOGISTICS_LOAD: 'CG',
  LOGISTICS_TRIP: 'VI',
  LOGISTICS_OCCURRENCE: 'OC',
  PROOF_OF_DELIVERY: 'CE',
  REVERSE_LOGISTICS: 'LR',
  CRM_LEAD: 'LD',
  CRM_OPPORTUNITY: 'OP',
  CRM_ACTIVITY: 'AT',
  PROJECT: 'PRJ',
  PROJECT_TASK: 'TSK',
  CONTRACT: 'CTR',
  CONTRACT_AMENDMENT: 'ADT',
  HR_EMPLOYEE: 'COL',
  HR_LEAVE: 'AUS',
  HR_REQUISITION: 'VAG',
  HR_CANDIDATE: 'CND',
  WORKFLOW_INSTANCE: 'WF',
  WORKFLOW_TASK: 'WT',
  ACCOUNTING_ENTRY: 'LCT',
  ACCOUNTING_REVERSAL: 'EST',
  ACCOUNTING_CLOSING: 'ENC',
  FISCAL_DOCUMENT: 'DF',
  FISCAL_OBLIGATION: 'OBR',
};

@Injectable()
export class DocumentNumberService {
  constructor(private readonly prisma: PrismaService) {}

  async next(
    organizationId: string,
    companyId: string,
    docType: DocType,
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    const client = tx ?? this.prisma;
    const prefix = PREFIX[docType];
    const seqId = crypto.randomUUID();
    const rows = await client.$queryRaw<Array<{ next_number: number; prefix: string }>>`
      INSERT INTO document_sequences (
        id, organization_id, company_id, doc_type, prefix, next_number, updated_at
      )
      VALUES (
        ${seqId}::uuid, ${organizationId}::uuid, ${companyId}::uuid, ${docType}, ${prefix}, 2, NOW()
      )
      ON CONFLICT (organization_id, company_id, doc_type)
      DO UPDATE SET
        next_number = document_sequences.next_number + 1,
        updated_at = NOW()
      RETURNING next_number - 1 AS next_number, prefix
    `;
    const row = rows[0];
    return `${row.prefix}-${String(row.next_number).padStart(6, '0')}`;
  }
}
