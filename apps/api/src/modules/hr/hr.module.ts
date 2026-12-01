import { Module } from '@nestjs/common';
import { HrController } from './hr.controller';
import { HrService } from './hr.service';

/**
 * Uses PrismaService / DocumentNumberService / AuditService / OutboxService (all global modules).
 * Intentionally does NOT import ProjectsModule: project references are validated via Prisma only.
 */
@Module({
  controllers: [HrController],
  providers: [HrService],
  exports: [HrService],
})
export class HrModule {}
