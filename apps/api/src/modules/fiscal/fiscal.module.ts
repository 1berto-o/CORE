import { Module } from '@nestjs/common';
import { CommercialSharedModule } from '../../common/commercial/commercial.module';
import { AccountingModule } from '../accounting/accounting.module';
import { FiscalIntegrationService } from './fiscal-integration.service';
import { FiscalController } from './fiscal.controller';
import { FiscalService } from './fiscal.service';

@Module({
  imports: [CommercialSharedModule, AccountingModule],
  controllers: [FiscalController],
  providers: [FiscalService, FiscalIntegrationService],
  exports: [FiscalService, FiscalIntegrationService],
})
export class FiscalModule {}
