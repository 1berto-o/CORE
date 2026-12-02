import { SubscriptionStatusCode } from '@core/contracts';

export interface BillingSyncRequest {
  subscriptionId: string;
  organizationId: string;
  planCode: string;
  status: SubscriptionStatusCode;
  billingExternalRef?: string | null;
}

export interface BillingSyncResult {
  accepted: boolean;
  providerCode: string;
  externalRef: string | null;
  mode: 'CONTRACT_ONLY' | 'EXTERNAL_GATEWAY';
  note: string;
}

/**
 * Extension contract for future integration with external billing gateways
 * (e.g., Stripe, Pagar.me, Asaas). No fake payment processing is performed.
 */
export interface BillingProviderAdapter {
  readonly providerCode: string;
  syncSubscription(request: BillingSyncRequest): Promise<BillingSyncResult>;
}

export class ManualContractBillingAdapter implements BillingProviderAdapter {
  readonly providerCode = 'MANUAL_CONTRACT';

  async syncSubscription(request: BillingSyncRequest): Promise<BillingSyncResult> {
    return {
      accepted: true,
      providerCode: this.providerCode,
      externalRef: request.billingExternalRef ?? null,
      mode: 'CONTRACT_ONLY',
      note: 'Assinatura registrada em contrato administrativo; gateway financeiro externo não conectado nesta implantação.',
    };
  }
}
