import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsProjectionService } from './analytics-projection.service';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsProjectionService, AnalyticsService],
  exports: [AnalyticsProjectionService, AnalyticsService],
})
export class AnalyticsModule {}
