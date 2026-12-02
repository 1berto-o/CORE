import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import {
  CommentWorkflowTaskDto,
  CreateWorkflowDefinitionDto,
  CreateWorkflowVersionDto,
  DecideWorkflowTaskDto,
  DelegateWorkflowTaskDto,
  InstanceLifecycleDto,
  StartWorkflowInstanceDto,
  UpdateWorkflowDraftDto,
  UpdateWorkflowTaskSlaDto,
  WorkflowInstanceQueryDto,
  WorkflowTaskQueryDto,
} from './dto/workflow.dto';
import { WorkflowIntegrationsService } from './workflow-integrations.service';
import { WorkflowService } from './workflow.service';

@ApiTags('workflows')
@ApiBearerAuth()
@RequireModule('WORKFLOW')
@Controller('workflows')
export class WorkflowController {
  constructor(
    private readonly service: WorkflowService,
    private readonly integrations: WorkflowIntegrationsService,
  ) {}

  /* ───── Dashboard, Reports & Service Catalog ───── */

  @Get('dashboard')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DASHBOARD_READ)
  getDashboard(
    @CurrentUser() ctx: AuthContext,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('businessModule') businessModule?: string,
    @Query('category') category?: string,
    @Query('status') status?: string,
  ) {
    return this.service.getDashboard(ctx, { from, to, businessModule, category, status });
  }

  @Get('reports/summary')
  @RequirePermissions(PERMISSIONS.WORKFLOW_REPORTS_READ)
  getReports(
    @CurrentUser() ctx: AuthContext,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('businessModule') businessModule?: string,
    @Query('category') category?: string,
    @Query('status') status?: string,
  ) {
    return this.service.getDashboard(ctx, { from, to, businessModule, category, status });
  }

  @Get('integrations/catalog')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITIONS_READ)
  listIntegrationCatalog() {
    return this.integrations.listCatalog();
  }

  /* ───── Definitions & Versions ───── */

  @Get('definitions')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITIONS_READ)
  listDefinitions(
    @CurrentUser() ctx: AuthContext,
    @Query() query: PaginationQueryDto & { category?: string; activeOnly?: string },
  ) {
    return this.service.listDefinitions(ctx, query);
  }

  @Get('definitions/:id')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITIONS_READ)
  getDefinition(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getDefinition(ctx, id);
  }

  @Post('definitions')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITIONS_CREATE)
  createDefinition(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateWorkflowDefinitionDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.createDefinition(ctx, dto, requestId);
  }

  @Put('definitions/:id/versions/:versionId')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITIONS_UPDATE)
  updateDraftVersion(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body() dto: UpdateWorkflowDraftDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.updateDraftVersion(ctx, id, versionId, dto, requestId);
  }

  @Post('definitions/:id/versions')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITIONS_CREATE)
  createNewVersion(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateWorkflowVersionDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.createNewVersion(ctx, id, dto, requestId);
  }

  @Post('definitions/:id/versions/:versionId/validate')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITIONS_READ)
  validateVersion(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ) {
    return this.service.validateVersion(ctx, id, versionId);
  }

  @Post('definitions/:id/versions/:versionId/publish')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITIONS_PUBLISH)
  publishVersion(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.publishVersion(ctx, id, versionId, requestId);
  }

  /* ───── Instances ───── */

  @Get('instances')
  @RequirePermissions(PERMISSIONS.WORKFLOW_INSTANCES_READ)
  listInstances(@CurrentUser() ctx: AuthContext, @Query() query: WorkflowInstanceQueryDto) {
    return this.service.listInstances(ctx, query);
  }

  @Get('instances/:id')
  @RequirePermissions(PERMISSIONS.WORKFLOW_INSTANCES_READ)
  getInstance(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getInstance(ctx, id);
  }

  @Post('instances')
  @RequirePermissions(PERMISSIONS.WORKFLOW_INSTANCES_START)
  startInstance(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: StartWorkflowInstanceDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.startInstance(ctx, dto, requestId);
  }

  @Post('instances/:id/suspend')
  @RequirePermissions(PERMISSIONS.WORKFLOW_INSTANCES_SUSPEND)
  suspendInstance(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InstanceLifecycleDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.suspendInstance(ctx, id, dto.reason, requestId);
  }

  @Post('instances/:id/resume')
  @RequirePermissions(PERMISSIONS.WORKFLOW_INSTANCES_SUSPEND)
  resumeInstance(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InstanceLifecycleDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.resumeInstance(ctx, id, dto.reason, requestId);
  }

  @Post('instances/:id/cancel')
  @RequirePermissions(PERMISSIONS.WORKFLOW_INSTANCES_CANCEL)
  cancelInstance(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InstanceLifecycleDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.cancelInstance(ctx, id, dto.reason, requestId);
  }

  @Post('instances/:id/retry')
  @RequirePermissions(PERMISSIONS.WORKFLOW_ADMIN)
  retryInstance(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.retryFailedInstance(ctx, id, requestId);
  }

  /* ───── Tasks & Approvals ───── */

  @Get('tasks')
  @RequirePermissions(PERMISSIONS.WORKFLOW_TASKS_READ)
  listTasks(@CurrentUser() ctx: AuthContext, @Query() query: WorkflowTaskQueryDto) {
    return this.service.listTasks(ctx, query);
  }

  @Get('tasks/:id')
  @RequirePermissions(PERMISSIONS.WORKFLOW_TASKS_READ)
  getTask(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getTask(ctx, id);
  }

  @Post('tasks/:id/claim')
  @RequirePermissions(PERMISSIONS.WORKFLOW_TASKS_CLAIM)
  claimTask(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.claimTask(ctx, id, requestId);
  }

  @Post('tasks/:id/delegate')
  @RequirePermissions(PERMISSIONS.WORKFLOW_TASKS_DELEGATE)
  delegateTask(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DelegateWorkflowTaskDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.delegateTask(ctx, id, dto, requestId);
  }

  @Post('tasks/:id/decide')
  @RequirePermissions(PERMISSIONS.WORKFLOW_TASKS_COMPLETE)
  decideTask(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideWorkflowTaskDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.decideTask(ctx, id, dto, requestId);
  }

  @Post('tasks/:id/comments')
  @RequirePermissions(PERMISSIONS.WORKFLOW_TASKS_READ)
  addTaskComment(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CommentWorkflowTaskDto,
  ) {
    return this.service.addTaskComment(ctx, id, dto);
  }

  @Patch('tasks/:id/sla')
  @RequirePermissions(PERMISSIONS.WORKFLOW_ADMIN)
  updateTaskSla(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWorkflowTaskSlaDto,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.service.updateTaskSla(ctx, id, dto, requestId);
  }

  /* ───── Notifications Inbox ───── */

  @Get('notifications')
  @RequirePermissions(PERMISSIONS.WORKFLOW_NOTIFICATIONS_READ)
  listNotifications(
    @CurrentUser() ctx: AuthContext,
    @Query() query: PaginationQueryDto & { unreadOnly?: string },
  ) {
    return this.service.listNotifications(ctx, query);
  }

  @Post('notifications/:id/read')
  @RequirePermissions(PERMISSIONS.WORKFLOW_NOTIFICATIONS_READ)
  markNotificationRead(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.markNotificationRead(ctx, id);
  }

  @Post('notifications/read-all')
  @RequirePermissions(PERMISSIONS.WORKFLOW_NOTIFICATIONS_READ)
  markAllNotificationsRead(@CurrentUser() ctx: AuthContext) {
    return this.service.markAllNotificationsRead(ctx);
  }

  /* ───── Admin / Worker Timer & Escalation Processing ───── */

  @Post('timers/process-due')
  @RequirePermissions(PERMISSIONS.WORKFLOW_ADMIN)
  processDueTimers(@CurrentUser() ctx: AuthContext) {
    return this.service.processDueTimers(ctx.organizationId);
  }

  @Post('escalations/process-due')
  @RequirePermissions(PERMISSIONS.WORKFLOW_ADMIN)
  processOverdueEscalations(@CurrentUser() ctx: AuthContext) {
    return this.service.processOverdueEscalations(ctx.organizationId);
  }

  @Public()
  @Post('internal/timers/:timerId/fire')
  fireTimerInternal(
    @Param('timerId', ParseUUIDPipe) timerId: string,
    @Headers('x-worker-timestamp') ts?: string,
    @Headers('x-worker-signature') sig?: string,
  ) {
    this.service.verifyWorkerSignature(ts, sig, timerId);
    return this.service.fireTimer(timerId);
  }

  @Public()
  @Post('internal/escalations/run')
  runEscalationsInternal(
    @Headers('x-worker-timestamp') ts?: string,
    @Headers('x-worker-signature') sig?: string,
  ) {
    this.service.verifyWorkerSignature(ts, sig, 'escalations');
    return this.service.processOverdueEscalations();
  }
}
