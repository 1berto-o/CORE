import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequirePlatformAdmin } from '../../common/decorators/require-platform-admin.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { ControlPlaneService } from './control-plane.service';
import {
  CreatePlatformPlanDto,
  CreateSubscriptionDto,
  IssueLicenseDto,
  ListInstallationsQueryDto,
  ListLicensesQueryDto,
  ListSubscriptionsQueryDto,
  RegisterInstallationDto,
  RevokeLicenseDto,
  SyncInstallationHeartbeatDto,
  TransitionInstallationDto,
  UpdatePlatformModuleDto,
  UpdatePlatformPlanDto,
  UpdateSubscriptionDto,
  VerifyLicenseEnvelopeDto,
} from './dto/control-plane.dto';

@Controller('control-plane')
export class ControlPlaneController {
  constructor(private readonly service: ControlPlaneService) {}

  // =========================================================================
  // Tenant-Scoped Self-Service View (ORG_ADMIN reads only its own org)
  // =========================================================================

  @Get('tenant/summary')
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_TENANT_READ)
  getTenantSummary(@CurrentUser() ctx: AuthContext) {
    return this.service.getTenantOverview(ctx);
  }

  @Post('tenant/licenses/verify')
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_TENANT_READ)
  verifyTenantLicense(@CurrentUser() ctx: AuthContext, @Body() dto: VerifyLicenseEnvelopeDto) {
    return this.service.verifyTenantLicense(ctx, dto);
  }

  // =========================================================================
  // Platform Admin Global Control Plane Operations
  // =========================================================================

  @Get('overview')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_DASHBOARD_READ)
  getOverview() {
    return this.service.getOverview();
  }

  @Get('organizations')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_SUBSCRIPTIONS_READ)
  listOrganizations(@Query() query: PaginationQueryDto) {
    return this.service.listOrganizationsForControlPlane(query);
  }

  @Get('modules')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_CATALOG_READ)
  listModules() {
    return this.service.listModules();
  }

  @Get('modules/:code')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_CATALOG_READ)
  getModule(@Param('code') code: string) {
    return this.service.getModule(code);
  }

  @Patch('modules/:code')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_CATALOG_MANAGE)
  updateModule(
    @CurrentUser() ctx: AuthContext,
    @Param('code') code: string,
    @Body() dto: UpdatePlatformModuleDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.updateModule(ctx, code, dto, req.id);
  }

  @Get('plans')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_PLANS_READ)
  listPlans() {
    return this.service.listPlans();
  }

  @Post('plans')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_PLANS_MANAGE)
  createPlan(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreatePlatformPlanDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.createPlan(ctx, dto, req.id);
  }

  @Patch('plans/:code')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_PLANS_MANAGE)
  updatePlan(
    @CurrentUser() ctx: AuthContext,
    @Param('code') code: string,
    @Body() dto: UpdatePlatformPlanDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.updatePlan(ctx, code, dto, req.id);
  }

  @Get('subscriptions')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_SUBSCRIPTIONS_READ)
  listSubscriptions(@Query() query: ListSubscriptionsQueryDto) {
    return this.service.listSubscriptions(query);
  }

  @Get('subscriptions/:id')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_SUBSCRIPTIONS_READ)
  getSubscription(@Param('id') id: string) {
    return this.service.getSubscription(id);
  }

  @Post('subscriptions')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_SUBSCRIPTIONS_MANAGE)
  createSubscription(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateSubscriptionDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.createSubscription(ctx, dto, req.id);
  }

  @Patch('subscriptions/:id')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_SUBSCRIPTIONS_MANAGE)
  updateSubscription(
    @CurrentUser() ctx: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateSubscriptionDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.updateSubscription(ctx, id, dto, req.id);
  }

  @Get('licenses')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_LICENSES_READ)
  listLicenses(@Query() query: ListLicensesQueryDto) {
    return this.service.listLicenses(query);
  }

  @Post('licenses/issue')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_LICENSES_MANAGE)
  issueLicense(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: IssueLicenseDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.issueLicense(ctx, dto, req.id);
  }

  @Post('licenses/verify')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_LICENSES_READ)
  verifyLicense(@CurrentUser() ctx: AuthContext, @Body() dto: VerifyLicenseEnvelopeDto) {
    return this.service.verifyLicense(dto, { actorCtx: ctx });
  }

  @Post('licenses/:id/revoke')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_LICENSES_MANAGE)
  revokeLicense(
    @CurrentUser() ctx: AuthContext,
    @Param('id') id: string,
    @Body() dto: RevokeLicenseDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.revokeLicense(ctx, id, dto, req.id);
  }

  @Get('installations')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_INSTALLATIONS_READ)
  listInstallations(@Query() query: ListInstallationsQueryDto) {
    return this.service.listInstallations(query);
  }

  @Get('installations/:id')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_INSTALLATIONS_READ)
  getInstallation(@Param('id') id: string) {
    return this.service.getInstallation(id);
  }

  @Post('installations')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_INSTALLATIONS_MANAGE)
  registerInstallation(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: RegisterInstallationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.registerInstallation(ctx, dto, req.id);
  }

  @Post('installations/:id/transition')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_INSTALLATIONS_MANAGE)
  transitionInstallation(
    @CurrentUser() ctx: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionInstallationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.transitionInstallation(ctx, id, dto, req.id);
  }

  @Post('installations/:id/sync')
  @RequirePlatformAdmin()
  @RequirePermissions(PERMISSIONS.CONTROL_PLANE_INSTALLATIONS_MANAGE)
  syncInstallation(
    @CurrentUser() ctx: AuthContext,
    @Param('id') id: string,
    @Body() dto: SyncInstallationHeartbeatDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.syncInstallation(ctx, id, dto, req.id);
  }
}
