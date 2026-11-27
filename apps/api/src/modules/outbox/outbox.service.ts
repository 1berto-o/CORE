import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  constructor(private readonly prisma: PrismaService) {}

  async enqueue(params: {
    organizationId?: string | null;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    tx?: Prisma.TransactionClient;
  }) {
    const client = params.tx ?? this.prisma;
    try {
      return await client.outboxEvent.create({
        data: {
          organizationId: params.organizationId ?? null,
          eventType: params.eventType,
          aggregateType: params.aggregateType,
          aggregateId: params.aggregateId,
          payload: params.payload as Prisma.InputJsonValue,
          idempotencyKey: params.idempotencyKey,
        },
      });
    } catch (err: unknown) {
      // Idempotent: unique key conflict is OK
      if (typeof err === 'object' && err && 'code' in err && (err as { code: string }).code === 'P2002') {
        this.logger.debug(`Outbox idempotent hit: ${params.idempotencyKey}`);
        return null;
      }
      throw err;
    }
  }
}
