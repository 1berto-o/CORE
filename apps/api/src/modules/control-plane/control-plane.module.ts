import { Global, Module } from '@nestjs/common';
import { ControlPlaneController } from './control-plane.controller';
import { ControlPlaneService } from './control-plane.service';
import { EntitlementService } from './entitlement.service';

@Global()
@Module({
  controllers: [ControlPlaneController],
  providers: [ControlPlaneService, EntitlementService],
  exports: [ControlPlaneService, EntitlementService],
})
export class ControlPlaneModule {}
