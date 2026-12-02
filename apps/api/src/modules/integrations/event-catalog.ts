import { EVENT_TYPES } from '@core/contracts';

export interface EventCatalogEntry {
  eventType: string;
  version: string;
  domain: string;
  description: string;
  compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE' | 'VERSION_BUMP_ON_BREAKING';
  sensitiveFieldsExcluded: string[];
  requiredEnvelopeFields: string[];
  payloadSchema: Record<string, string>;
  examplePayload: Record<string, unknown>;
}

const REQUIRED_ENVELOPE = [
  'eventId',
  'eventType',
  'eventVersion',
  'occurredAt',
  'organizationId',
  'correlationId',
  'aggregateType',
  'aggregateId',
  'data',
];

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'secret',
  'secretHash',
  'secretCiphertext',
  'clientSecret',
  'refreshToken',
  'accessToken',
  'tokenHash',
  'privateKey',
  'csrfSecret',
]);

export const INTEGRATION_EVENT_CATALOG: EventCatalogEntry[] = [
  {
    eventType: EVENT_TYPES.QUOTATION_CREATED,
    version: 'v1',
    domain: 'commercial',
    description: 'Cotação comercial registrada para cliente.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['internalNotes', 'costMarginPrivate'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { quotationId: 'uuid', number: 'string', partnerId: 'uuid', total: 'number' },
    examplePayload: { quotationId: 'uuid', number: 'COT-00012', total: 1450.5 },
  },
  {
    eventType: EVENT_TYPES.SALES_ORDER_CONFIRMED,
    version: 'v1',
    domain: 'commercial',
    description: 'Pedido de venda confirmado e apto para faturamento, estoque e fiscal.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['customerInternalScore'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { salesOrderId: 'uuid', companyId: 'uuid', number: 'string', total: 'number' },
    examplePayload: { salesOrderId: 'uuid', number: 'PED-00105', total: 3980.0 },
  },
  {
    eventType: EVENT_TYPES.SALES_ORDER_CANCELLED,
    version: 'v1',
    domain: 'commercial',
    description: 'Pedido de venda cancelado.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { salesOrderId: 'uuid', reason: 'string' },
    examplePayload: { salesOrderId: 'uuid', reason: 'Solicitação do cliente' },
  },
  {
    eventType: EVENT_TYPES.INVENTORY_STOCK_ADJUSTED,
    version: 'v1',
    domain: 'inventory',
    description: 'Ajuste de saldo em estoque efetivado.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['unitCostInternal'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { warehouseId: 'uuid', catalogItemId: 'uuid', deltaQuantity: 'number' },
    examplePayload: { warehouseId: 'uuid', catalogItemId: 'uuid', deltaQuantity: 10 },
  },
  {
    eventType: EVENT_TYPES.INVENTORY_TRANSFER_DISPATCHED,
    version: 'v1',
    domain: 'inventory',
    description: 'Transferência de estoque despachada entre almoxarifados/filiais.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { transferId: 'uuid', sourceWarehouseId: 'uuid', targetWarehouseId: 'uuid' },
    examplePayload: { transferId: 'uuid', number: 'TRF-0004' },
  },
  {
    eventType: EVENT_TYPES.INVENTORY_TRANSFER_RECEIVED,
    version: 'v1',
    domain: 'inventory',
    description: 'Transferência de estoque recebida no destino.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { transferId: 'uuid', targetWarehouseId: 'uuid' },
    examplePayload: { transferId: 'uuid', status: 'RECEIVED' },
  },
  {
    eventType: EVENT_TYPES.PURCHASING_PO_APPROVED,
    version: 'v1',
    domain: 'purchasing',
    description: 'Pedido de compra aprovado.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { purchaseOrderId: 'uuid', number: 'string' },
    examplePayload: { purchaseOrderId: 'uuid', number: 'PC-00018' },
  },
  {
    eventType: EVENT_TYPES.PURCHASING_PO_RECEIVED,
    version: 'v1',
    domain: 'purchasing',
    description: 'Pedido de compra recebido no recebimento de mercadorias.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { purchaseOrderId: 'uuid', goodsReceiptId: 'uuid', companyId: 'uuid' },
    examplePayload: { purchaseOrderId: 'uuid', goodsReceiptId: 'uuid' },
  },
  {
    eventType: EVENT_TYPES.FULFILLMENT_SHIPMENT_CONFIRMED,
    version: 'v1',
    domain: 'fulfillment',
    description: 'Expedição confirmada com baixa de estoque e elegibilidade fiscal.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { shipmentId: 'uuid', salesOrderId: 'uuid', companyId: 'uuid' },
    examplePayload: { shipmentId: 'uuid', number: 'EXP-00021' },
  },
  {
    eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED,
    version: 'v1',
    domain: 'finance',
    description: 'Título a pagar reconhecido.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['bankCredentials'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { payableId: 'uuid', amount: 'number', dueDate: 'iso8601' },
    examplePayload: { payableId: 'uuid', amount: 850.0 },
  },
  {
    eventType: EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED,
    version: 'v1',
    domain: 'finance',
    description: 'Título a receber reconhecido.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['bankCredentials'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { receivableId: 'uuid', amount: 'number', dueDate: 'iso8601' },
    examplePayload: { receivableId: 'uuid', amount: 1920.0 },
  },
  {
    eventType: EVENT_TYPES.PRODUCTION_ORDER_RELEASED,
    version: 'v1',
    domain: 'production',
    description: 'Ordem de produção liberada para execução industrial.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { productionOrderId: 'uuid', number: 'string' },
    examplePayload: { productionOrderId: 'uuid', number: 'OP-00009' },
  },
  {
    eventType: EVENT_TYPES.PRODUCTION_ORDER_COMPLETED,
    version: 'v1',
    domain: 'production',
    description: 'Ordem de produção concluída.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { productionOrderId: 'uuid', producedQuantity: 'number' },
    examplePayload: { productionOrderId: 'uuid', producedQuantity: 100 },
  },
  {
    eventType: EVENT_TYPES.LOGISTICS_TRIP_STARTED,
    version: 'v1',
    domain: 'logistics',
    description: 'Viagem logística iniciada.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['driverPersonalDocument'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { tripId: 'uuid', loadId: 'uuid' },
    examplePayload: { tripId: 'uuid', status: 'IN_TRANSIT' },
  },
  {
    eventType: EVENT_TYPES.LOGISTICS_DELIVERY_CONFIRMED,
    version: 'v1',
    domain: 'logistics',
    description: 'Comprovante de entrega (POD) registrado.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { podId: 'uuid', tripId: 'uuid', deliveredAt: 'iso8601' },
    examplePayload: { podId: 'uuid', recipientName: 'Recebedor' },
  },
  {
    eventType: EVENT_TYPES.CRM_LEAD_CONVERTED,
    version: 'v1',
    domain: 'crm',
    description: 'Lead convertido em parceiro/oportunidade.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['personalPhone', 'personalEmail'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { leadId: 'uuid', opportunityId: 'uuid' },
    examplePayload: { leadId: 'uuid', opportunityId: 'uuid' },
  },
  {
    eventType: EVENT_TYPES.CRM_OPPORTUNITY_WON,
    version: 'v1',
    domain: 'crm',
    description: 'Oportunidade comercial marcada como ganha.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { opportunityId: 'uuid', amount: 'number' },
    examplePayload: { opportunityId: 'uuid', amount: 12000 },
  },
  {
    eventType: EVENT_TYPES.PROJECTS_TASK_COMPLETED,
    version: 'v1',
    domain: 'projects',
    description: 'Tarefa de projeto concluída.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { projectId: 'uuid', taskId: 'uuid' },
    examplePayload: { projectId: 'uuid', taskId: 'uuid' },
  },
  {
    eventType: EVENT_TYPES.CONTRACTS_CONTRACT_ACTIVATED,
    version: 'v1',
    domain: 'contracts',
    description: 'Contrato ativado e vigente.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { contractId: 'uuid', number: 'string' },
    examplePayload: { contractId: 'uuid', number: 'CTR-00010' },
  },
  {
    eventType: EVENT_TYPES.HR_EMPLOYEE_CREATED,
    version: 'v1',
    domain: 'hr',
    description: 'Colaborador cadastrado/admitido no módulo de RH.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['cpf', 'salary', 'bankAccount'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { employeeId: 'uuid', departmentId: 'uuid' },
    examplePayload: { employeeId: 'uuid', status: 'ACTIVE' },
  },
  {
    eventType: EVENT_TYPES.WORKFLOW_INSTANCE_COMPLETED,
    version: 'v1',
    domain: 'workflow',
    description: 'Instância de processo BPM concluída.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { instanceId: 'uuid', definitionCode: 'string' },
    examplePayload: { instanceId: 'uuid', status: 'COMPLETED' },
  },
  {
    eventType: EVENT_TYPES.ACCOUNTING_ENTRY_POSTED,
    version: 'v1',
    domain: 'accounting',
    description: 'Lançamento contábil efetivado no razão.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { entryId: 'uuid', companyId: 'uuid', totalAmount: 'number' },
    examplePayload: { entryId: 'uuid', totalAmount: 2500.0 },
  },
  {
    eventType: EVENT_TYPES.FISCAL_DOCUMENT_PREPARED,
    version: 'v1',
    domain: 'fiscal',
    description: 'Documento fiscal preparado internamente (pré-transmissão; sem autorização SEFAZ/prefeitura).',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['certificatePassword'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { documentId: 'uuid', companyId: 'uuid', model: 'string', totalValue: 'number' },
    examplePayload: { documentId: 'uuid', model: 'NFE', totalValue: 1890.0 },
  },
  {
    eventType: EVENT_TYPES.FISCAL_APURATION_COMPLETED,
    version: 'v1',
    domain: 'fiscal',
    description: 'Apuração tributária consolidada no período fiscal.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { apurationId: 'uuid', periodId: 'uuid', companyId: 'uuid' },
    examplePayload: { apurationId: 'uuid', taxType: 'ICMS' },
  },
  {
    eventType: EVENT_TYPES.FISCAL_OBLIGATION_CREATED,
    version: 'v1',
    domain: 'fiscal',
    description: 'Obrigação tributária acessória ou guia gerada no módulo fiscal.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: [],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { obligationId: 'uuid', companyId: 'uuid', dueDate: 'iso8601' },
    examplePayload: { obligationId: 'uuid', status: 'OPEN' },
  },
  {
    eventType: EVENT_TYPES.INTEGRATION_INBOUND_RECEIVED,
    version: 'v1',
    domain: 'integrations',
    description: 'Evento externo recebido e validado via API pública de entrada.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['signature', 'clientSecret'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { inboundEventId: 'uuid', sourceSystem: 'string', externalEventId: 'string' },
    examplePayload: { inboundEventId: 'uuid', sourceSystem: 'ERP_EXT', externalEventId: 'ext-101' },
  },
  {
    eventType: EVENT_TYPES.INTEGRATION_CONNECTOR_RUN_COMPLETED,
    version: 'v1',
    domain: 'integrations',
    description: 'Execução de conector de integração finalizada.',
    compatibilityPolicy: 'BACKWARD_COMPATIBLE_ADDITIVE',
    sensitiveFieldsExcluded: ['configSecret'],
    requiredEnvelopeFields: REQUIRED_ENVELOPE,
    payloadSchema: { connectorId: 'uuid', code: 'string', status: 'string' },
    examplePayload: { connectorId: 'uuid', code: 'INTERNAL_LOOPBACK', status: 'SUCCEEDED' },
  },
];

export const CATALOG_EVENT_TYPES = new Set(INTEGRATION_EVENT_CATALOG.map((e) => e.eventType));

// Internal delivery status events never recursively trigger outbound webhooks to avoid storms.
export const NON_WEBHOOK_TRIGGER_EVENTS = new Set<string>([
  EVENT_TYPES.INTEGRATION_WEBHOOK_DELIVERY_SUCCEEDED,
  EVENT_TYPES.INTEGRATION_WEBHOOK_DELIVERY_FAILED,
  EVENT_TYPES.INTEGRATION_WEBHOOK_DLQ_MOVED,
  EVENT_TYPES.INTEGRATION_WEBHOOK_DISABLED,
]);

export function redactSensitiveKeys(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => redactSensitiveKeys(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key) || /secret|password|token|privateKey/i.test(key)) {
        continue;
      }
      out[key] = redactSensitiveKeys(val, depth + 1);
    }
    return out;
  }
  return value;
}

export function buildExternalEventEnvelope(params: {
  eventId: string;
  eventType: string;
  occurredAt: Date | string;
  organizationId: string;
  correlationId: string;
  aggregateType: string;
  aggregateId: string;
  payload: unknown;
}) {
  const entry = INTEGRATION_EVENT_CATALOG.find((e) => e.eventType === params.eventType);
  return {
    eventId: params.eventId,
    eventType: params.eventType,
    eventVersion: entry?.version || 'v1',
    occurredAt:
      params.occurredAt instanceof Date ? params.occurredAt.toISOString() : String(params.occurredAt),
    organizationId: params.organizationId,
    correlationId: params.correlationId,
    aggregateType: params.aggregateType,
    aggregateId: params.aggregateId,
    data: redactSensitiveKeys(params.payload ?? {}),
  };
}

export function validateCatalogCompatibility(catalog = INTEGRATION_EVENT_CATALOG) {
  const seen = new Set<string>();
  const issues: string[] = [];
  for (const item of catalog) {
    const key = `${item.eventType}:${item.version}`;
    if (seen.has(key)) {
      issues.push(`Duplicate versioned event key: ${key}`);
    }
    seen.add(key);
    if (!/^v\d+$/.test(item.version)) {
      issues.push(`Invalid version format for ${item.eventType}: ${item.version}`);
    }
    for (const reqField of REQUIRED_ENVELOPE) {
      if (!item.requiredEnvelopeFields.includes(reqField)) {
        issues.push(`Missing required envelope field ${reqField} in ${item.eventType}`);
      }
    }
  }
  return { valid: issues.length === 0, issues, count: catalog.length };
}
