import { Module } from '@nestjs/common';
import { LogisticsController } from './logistics.controller';
import { LogisticsMastersService } from './logistics-masters.service';
import { LogisticsOperationsService } from './logistics-operations.service';

@Module({
  controllers: [LogisticsController],
  providers: [LogisticsMastersService, LogisticsOperationsService],
  exports: [LogisticsMastersService, LogisticsOperationsService],
})
export class LogisticsModule {}
