import { PERMISSIONS } from '@core/contracts';
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthContext } from '../auth/auth.types';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AnalyticsProjectionService } from './analytics-projection.service';
import { AnalyticsService } from './analytics.service';
import {
  AnalyticsFilterQueryDto,
  AnalyticsReconcileRequestDto,
  AnalyticsSyncRequestDto,
} from './dto/analytics.dto';

@RequireModule('ANALYTICS')
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly projection: AnalyticsProjectionService,
  ) {}

  @Get('executive')
  @RequirePermissions(PERMISSIONS.ANALYTICS_DASHBOARD_READ)
  getExecutive(
    @CurrentUser() user: AuthContext,
    @Query() query: AnalyticsFilterQueryDto,
  ) {
    return this.analytics.getExecutiveDashboard(user, query);
  }

  @Get('domains/:domain')
  @RequirePermissions(PERMISSIONS.ANALYTICS_DASHBOARD_READ)
  getDomain(
    @CurrentUser() user: AuthContext,
    @Param('domain') domain: string,
    @Query() query: AnalyticsFilterQueryDto,
  ) {
    return this.analytics.getDomainAnalytics(user, domain.toUpperCase(), query);
  }

  @Get('reports')
  @RequirePermissions(PERMISSIONS.ANALYTICS_REPORTS_READ)
  getReport(
    @CurrentUser() user: AuthContext,
    @Query() query: AnalyticsFilterQueryDto,
  ) {
    return this.analytics.getAnalyticalReport(user, query);
  }

  @Get('drilldown')
  @RequirePermissions(PERMISSIONS.ANALYTICS_REPORTS_READ)
  getDrilldown(
    @CurrentUser() user: AuthContext,
    @Query() query: AnalyticsFilterQueryDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.analytics.getAuthorizedDrilldown(user, query, req.id);
  }

  @Get('export')
  @RequirePermissions(PERMISSIONS.ANALYTICS_EXPORTS_RUN)
  async exportCsv(
    @CurrentUser() user: AuthContext,
    @Query() query: AnalyticsFilterQueryDto,
    @Req() req: Request & { id?: string },
    @Res() res: Response,
  ) {
    const result = await this.analytics.exportCsvReport(user, query, req.id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('X-Analytics-Row-Count', String(result.rowCount));
    res.send(`\uFEFF${result.csv}`);
  }

  @Get('operations')
  @RequirePermissions(PERMISSIONS.ANALYTICS_OPERATIONS_MANAGE)
  getOperations(@CurrentUser() user: AuthContext) {
    return this.analytics.getOperationsStatus(user);
  }

  @Post('sync')
  @RequirePermissions(PERMISSIONS.ANALYTICS_OPERATIONS_MANAGE)
  sync(
    @CurrentUser() user: AuthContext,
    @Body() dto: AnalyticsSyncRequestDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.analytics.triggerSync(user, dto, req.id);
  }

  @Post('reconcile')
  @RequirePermissions(PERMISSIONS.ANALYTICS_OPERATIONS_MANAGE)
  reconcile(
    @CurrentUser() user: AuthContext,
    @Body() dto: AnalyticsReconcileRequestDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.analytics.triggerReconciliation(user, dto, req.id);
  }

  // --- Internal Worker HMAC Endpoints ---
  @Public()
  @Post('internal/events/:outboxEventId')
  internalProcessEvent(
    @Param('outboxEventId', ParseUUIDPipe) outboxEventId: string,
    @Headers('x-worker-ts') ts?: string,
    @Headers('x-worker-sig') sig?: string,
  ) {
    this.projection.verifyWorkerSignature(ts, sig, outboxEventId);
    return this.projection.processOutboxEvent(outboxEventId);
  }

  @Public()
  @Post('internal/sync-all')
  internalSyncAll(
    @Headers('x-worker-ts') ts?: string,
    @Headers('x-worker-sig') sig?: string,
  ) {
    this.projection.verifyWorkerSignature(ts, sig, 'analytics-sync-all');
    return this.projection.syncAllActiveOrganizations();
  }

  @Public()
  @Post('internal/reconcile/:organizationId')
  internalReconcileOrg(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Headers('x-worker-ts') ts?: string,
    @Headers('x-worker-sig') sig?: string,
  ) {
    this.projection.verifyWorkerSignature(ts, sig, organizationId);
    return this.projection.reconcileOrganization(organizationId, { autoFix: true });
  }
}
