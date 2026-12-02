import { Module } from '@nestjs/common';
import { CommercialSharedModule } from '../../common/commercial/commercial.module';
import { AccountingIntegrationService } from './accounting-integration.service';
import { AccountingController } from './accounting.controller';
import { AccountingService } from './accounting.service';

@Module({
  imports: [CommercialSharedModule],
  controllers: [AccountingController],
  providers: [AccountingService, AccountingIntegrationService],
  exports: [AccountingService, AccountingIntegrationService],
})
export class AccountingModule {}
