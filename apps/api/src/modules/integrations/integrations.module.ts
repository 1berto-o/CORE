import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuditModule } from '../audit/audit.module';
import { OutboxModule } from '../outbox/outbox.module';
import { IntegrationAuthGuard } from './integration-auth.guard';
import { IntegrationRateLimitService } from './integration-rate-limit.service';
import { IntegrationsPublicController } from './integrations-public.controller';
import { IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';
import { WebhookDispatchService } from './webhook-dispatch.service';

@Module({
  imports: [JwtModule.register({}), AuditModule, OutboxModule],
  controllers: [IntegrationsPublicController, IntegrationsController],
  providers: [
    IntegrationsService,
    WebhookDispatchService,
    IntegrationRateLimitService,
    IntegrationAuthGuard,
  ],
  exports: [IntegrationsService, WebhookDispatchService],
})
export class IntegrationsModule {}
