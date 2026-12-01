import { Module } from '@nestjs/common';
import { PurchasingModule } from '../purchasing/purchasing.module';
import { HrModule } from '../hr/hr.module';
import { ContractsModule } from '../contracts/contracts.module';
import { ProjectsModule } from '../projects/projects.module';
import { FinanceModule } from '../finance/finance.module';
import { WorkflowController } from './workflow.controller';
import { WorkflowIntegrationsService } from './workflow-integrations.service';
import { WorkflowService } from './workflow.service';

@Module({
  imports: [PurchasingModule, HrModule, ContractsModule, ProjectsModule, FinanceModule],
  controllers: [WorkflowController],
  providers: [WorkflowService, WorkflowIntegrationsService],
  exports: [WorkflowService, WorkflowIntegrationsService],
})
export class WorkflowModule {}
