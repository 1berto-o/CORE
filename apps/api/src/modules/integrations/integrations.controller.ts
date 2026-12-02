import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import {
  CreateConnectorDto,
  CreateCredentialDto,
  CreateIntegrationAppDto,
  CreateWebhookEndpointDto,
  ListApiLogsQueryDto,
  ListDeliveriesQueryDto,
  ReprocessDeliveryDto,
  RotateCredentialDto,
  UpdateAppStatusDto,
  UpdateCredentialStatusDto,
  UpdateIntegrationAppDto,
  UpdateWebhookEndpointDto,
  UpdateWebhookStatusDto,
} from './dto/integrations.dto';
import { IntegrationsService } from './integrations.service';
import { WebhookDispatchService } from './webhook-dispatch.service';

@ApiTags('Integrations Admin')
@ApiCookieAuth('core_access')
@RequireModule('INTEGRATIONS')
@Controller('integrations')
export class IntegrationsController {
  constructor(
    private readonly integrations: IntegrationsService,
    private readonly webhooks: WebhookDispatchService,
  ) {}

  @Get('dashboard')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_DASHBOARD_READ)
  @ApiOperation({ summary: 'Indicadores consolidados da plataforma de integrações' })
  getDashboard(@CurrentUser() user: AuthContext) {
    return this.integrations.getDashboard(user);
  }

  @Get('catalog')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_CATALOG_READ)
  @ApiOperation({ summary: 'Catálogo versionado de eventos públicos e escopos' })
  getCatalog() {
    return this.integrations.getCatalog();
  }

  // --- Applications & Credentials ---
  @Get('apps')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_APPS_READ)
  listApps(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.integrations.listApps(user, query);
  }

  @Post('apps')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_APPS_MANAGE)
  createApp(
    @CurrentUser() user: AuthContext,
    @Body() dto: CreateIntegrationAppDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.createApp(user, dto, req.id);
  }

  @Patch('apps/:id')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_APPS_MANAGE)
  updateApp(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIntegrationAppDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.updateApp(user, id, dto, req.id);
  }

  @Post('apps/:id/status')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_APPS_MANAGE)
  updateAppStatus(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAppStatusDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.updateAppStatus(user, id, dto, req.id);
  }

  @Get('apps/:id/credentials')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_APPS_READ)
  listCredentials(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.integrations.listCredentials(user, id);
  }

  @Post('apps/:id/credentials')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_APPS_MANAGE)
  createCredential(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateCredentialDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.createCredential(user, id, dto, req.id);
  }

  @Post('credentials/:id/rotate')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_APPS_MANAGE)
  rotateCredential(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RotateCredentialDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.rotateCredential(user, id, dto, req.id);
  }

  @Post('credentials/:id/status')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_APPS_MANAGE)
  updateCredentialStatus(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCredentialStatusDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.updateCredentialStatus(user, id, dto, req.id);
  }

  // --- Webhooks & Deliveries ---
  @Get('webhooks')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_WEBHOOKS_READ)
  listWebhooks(@CurrentUser() user: AuthContext) {
    return this.webhooks.listWebhooks(user);
  }

  @Post('webhooks')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_WEBHOOKS_MANAGE)
  createWebhook(
    @CurrentUser() user: AuthContext,
    @Body() dto: CreateWebhookEndpointDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.webhooks.createWebhook(user, dto, req.id);
  }

  @Patch('webhooks/:id')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_WEBHOOKS_MANAGE)
  updateWebhook(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWebhookEndpointDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.webhooks.updateWebhook(user, id, dto, req.id);
  }

  @Post('webhooks/:id/status')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_WEBHOOKS_MANAGE)
  updateWebhookStatus(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWebhookStatusDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.webhooks.updateWebhookStatus(user, id, dto, req.id);
  }

  @Post('webhooks/:id/rotate-secret')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_WEBHOOKS_MANAGE)
  rotateWebhookSecret(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { id?: string },
  ) {
    return this.webhooks.rotateWebhookSecret(user, id, req.id);
  }

  @Post('webhooks/:id/test')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_WEBHOOKS_MANAGE)
  testWebhook(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { id?: string },
  ) {
    return this.webhooks.sendTestPing(user, id, req.id);
  }

  @Get('deliveries')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_WEBHOOKS_READ)
  listDeliveries(@CurrentUser() user: AuthContext, @Query() query: ListDeliveriesQueryDto) {
    return this.webhooks.listDeliveries(user, query);
  }

  @Get('deliveries/:id')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_WEBHOOKS_READ)
  getDelivery(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.webhooks.getDeliveryDetail(user, id);
  }

  @Post('deliveries/:id/reprocess')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_WEBHOOKS_MANAGE)
  reprocessDelivery(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReprocessDeliveryDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.webhooks.reprocessDelivery(user, id, dto, req.id);
  }

  // --- Inbound & API Access Logs ---
  @Get('inbound')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_LOGS_READ)
  listInbound(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.webhooks.listInboundEvents(user, query);
  }

  @Get('logs')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_LOGS_READ)
  listApiLogs(@CurrentUser() user: AuthContext, @Query() query: ListApiLogsQueryDto) {
    return this.integrations.listApiLogs(user, query);
  }

  // --- Connectors Foundation ---
  @Get('connectors')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_CONNECTORS_READ)
  listConnectors(@CurrentUser() user: AuthContext) {
    return this.integrations.listConnectors(user);
  }

  @Post('connectors')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_CONNECTORS_MANAGE)
  createConnector(
    @CurrentUser() user: AuthContext,
    @Body() dto: CreateConnectorDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.createConnector(user, dto, req.id);
  }

  @Post('connectors/provision-demo')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_CONNECTORS_MANAGE)
  provisionDemoConnector(
    @CurrentUser() user: AuthContext,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.provisionDemoLoopbackConnector(user, req.id);
  }

  @Post('connectors/:id/run')
  @RequirePermissions(PERMISSIONS.INTEGRATIONS_CONNECTORS_MANAGE)
  runConnector(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.runConnector(user, id, req.id);
  }

  // --- Internal Worker HMAC Endpoints ---
  @Public()
  @Post('internal/fanout/:outboxEventId')
  internalFanout(
    @Param('outboxEventId', ParseUUIDPipe) outboxEventId: string,
    @Headers('x-worker-ts') ts?: string,
    @Headers('x-worker-sig') sig?: string,
  ) {
    this.webhooks.verifyWorkerSignature(ts, sig, outboxEventId);
    return this.webhooks.fanoutOutboxEvent(outboxEventId);
  }

  @Public()
  @Post('internal/deliver/:deliveryId')
  internalDeliver(
    @Param('deliveryId', ParseUUIDPipe) deliveryId: string,
    @Headers('x-worker-ts') ts?: string,
    @Headers('x-worker-sig') sig?: string,
  ) {
    this.webhooks.verifyWorkerSignature(ts, sig, deliveryId);
    return this.webhooks.deliverById(deliveryId);
  }

  @Public()
  @Get('internal/pending-deliveries')
  internalPendingDeliveries(
    @Headers('x-worker-ts') ts?: string,
    @Headers('x-worker-sig') sig?: string,
  ) {
    this.webhooks.verifyWorkerSignature(ts, sig, 'pending-deliveries');
    return this.webhooks.listPendingDeliveryIds(50);
  }
}
