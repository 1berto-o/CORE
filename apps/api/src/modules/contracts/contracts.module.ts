import { Module } from '@nestjs/common';
import { ContractsController } from './contracts.controller';
import { ContractsService } from './contracts.service';

/**
 * Uses PrismaService / DocumentNumberService / AuditService / OutboxService (all global modules).
 * Intentionally does NOT import ProjectsModule: ProjectContractLink is the join (Prisma only).
 */
@Module({
  controllers: [ContractsController],
  providers: [ContractsService],
  exports: [ContractsService],
})
export class ContractsModule {}
