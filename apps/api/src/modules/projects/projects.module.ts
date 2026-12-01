import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

/**
 * Uses PrismaService / DocumentNumberService / AuditService / OutboxService (all global modules).
 * Intentionally does NOT import ContractsModule: ProjectContractLink is the join (Prisma only).
 */
@Module({
  controllers: [ProjectsController],
  providers: [ProjectsService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
