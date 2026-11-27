import { Module } from '@nestjs/common';
import { FinanceLedgerService } from '../../common/finance/finance-ledger.service';
import { FinanceController } from './finance.controller';
import { FinanceRecognitionService } from './finance-recognition.service';
import { FinanceService } from './finance.service';

@Module({
  controllers: [FinanceController],
  providers: [FinanceService, FinanceRecognitionService, FinanceLedgerService],
  exports: [FinanceService, FinanceRecognitionService, FinanceLedgerService],
})
export class FinanceModule {}
