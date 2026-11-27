import { Module } from '@nestjs/common';
import { EngineeringService } from './engineering.service';
import { MrpService } from './mrp.service';
import { ProductionController } from './production.controller';
import { ProductionOrdersService } from './production-orders.service';

@Module({
  controllers: [ProductionController],
  providers: [EngineeringService, ProductionOrdersService, MrpService],
  exports: [EngineeringService, ProductionOrdersService, MrpService],
})
export class ProductionModule {}
