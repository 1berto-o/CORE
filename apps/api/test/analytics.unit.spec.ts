import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import { EVENT_TYPES } from '@core/contracts';
import * as crypto from 'node:crypto';
import { resolveDomainsForOutboxEvent } from '../src/modules/analytics/analytics.constants';
import { AnalyticsProjectionService } from '../src/modules/analytics/analytics-projection.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Analytics unit tests (event routing & worker HMAC verification)', () => {
  test('resolveDomainsForOutboxEvent maps operational events cleanly and skips analytics telemetry', () => {
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.SALES_ORDER_CONFIRMED)).toEqual(['COMMERCIAL']);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.CRM_OPPORTUNITY_WON)).toEqual([
      'CRM',
      'COMMERCIAL',
    ]);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.PURCHASING_PO_RECEIVED)).toEqual([
      'PURCHASING',
      'INVENTORY',
    ]);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.FINANCE_PAYMENT_POSTED)).toEqual(['FINANCE']);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.ACCOUNTING_ENTRY_POSTED)).toEqual([
      'ACCOUNTING',
    ]);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED)).toEqual([
      'PRODUCTION',
      'INVENTORY',
    ]);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.LOGISTICS_FREIGHT_COST_READY)).toEqual([
      'LOGISTICS',
      'FINANCE',
    ]);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.PROJECTS_TIMESHEET_APPROVED)).toEqual([
      'PROJECTS',
    ]);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.CONTRACTS_OBLIGATION_OVERDUE)).toEqual([
      'CONTRACTS',
    ]);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.HR_EMPLOYEE_ADMITTED)).toEqual(['HR']);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.FISCAL_APURATION_COMPLETED)).toEqual([
      'FISCAL',
    ]);

    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.ANALYTICS_PROJECTION_UPDATED)).toEqual([]);
    expect(resolveDomainsForOutboxEvent(EVENT_TYPES.AUDIT_RECORDED)).toEqual([]);
  });

  test('verifyWorkerSignature validates HMAC-SHA256 and rejects missing, tampered or expired signatures', () => {
    const secret = 'unit-test-analytics-worker-secret-32chars';
    const config = {
      get: (key: string) => {
        if (key === 'worker.internalSecret') return secret;
        if (key === 'app.nodeEnv') return 'production';
        return undefined;
      },
    } as unknown as ConfigService;

    const service = new AnalyticsProjectionService({} as PrismaService, config);
    const subject = 'analytics-sync-all';
    const nowTs = String(Date.now());
    const validSig = crypto
      .createHmac('sha256', secret)
      .update(`${nowTs}:${subject}`)
      .digest('hex');

    expect(() => service.verifyWorkerSignature(nowTs, validSig, subject)).not.toThrow();
    expect(() => service.verifyWorkerSignature(undefined, validSig, subject)).toThrow(
      UnauthorizedException,
    );
    expect(() => service.verifyWorkerSignature(nowTs, 'tampered', subject)).toThrow(
      UnauthorizedException,
    );

    const expiredTs = String(Date.now() - 10 * 60_000);
    const expiredSig = crypto
      .createHmac('sha256', secret)
      .update(`${expiredTs}:${subject}`)
      .digest('hex');
    expect(() => service.verifyWorkerSignature(expiredTs, expiredSig, subject)).toThrow(
      UnauthorizedException,
    );
  });
});
