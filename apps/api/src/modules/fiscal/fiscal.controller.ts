import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthContext } from '../auth/auth.types';
import {
  CalculateTaxDto,
  CancelFiscalDocumentDto,
  CreateApurationAdjustmentDto,
  CreateFiscalDocumentDto,
  CreateFiscalPeriodDto,
  CreateReturnDocumentDto,
  CreateTaxRuleDto,
  CreateTaxRuleVersionDto,
  FiscalCompanyQueryDto,
  FiscalDocumentQueryDto,
  FiscalIntegrationQueryDto,
  FiscalPeriodQueryDto,
  GenerateAccessoryReportDto,
  GenerateObligationDto,
  ImportReferenceTableDto,
  PeriodReasonDto,
  PostApurationAccountingDto,
  PrepareFromSourceDto,
  ReferenceTableQueryDto,
  ResolveDivergenceDto,
  RunFiscalApurationDto,
  TaxRuleQueryDto,
  UpsertCatalogFiscalDto,
  UpsertCompanyFiscalProfileDto,
  VoidFiscalDocumentDto,
} from './dto/fiscal.dto';
import { FiscalIntegrationService } from './fiscal-integration.service';
import { FiscalService } from './fiscal.service';

@ApiTags('fiscal')
@ApiCookieAuth()
@RequireModule('FISCAL')
@Controller('fiscal')
export class FiscalController {
  constructor(
    private readonly fiscal: FiscalService,
    private readonly integrations: FiscalIntegrationService,
  ) {}

  /* ── Dashboard & Conference Reports ─────────────────────────── */

  @Get('dashboard')
  @RequirePermissions(PERMISSIONS.FISCAL_DASHBOARD_READ)
  getDashboard(@CurrentUser() ctx: AuthContext, @Query() query: FiscalCompanyQueryDto) {
    return this.fiscal.getDashboard(ctx, query.companyId);
  }

  @Get('reports/conference')
  @RequirePermissions(PERMISSIONS.FISCAL_REPORTS_READ)
  getConferenceReport(
    @CurrentUser() ctx: AuthContext,
    @Query('companyId') companyId?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.fiscal.getConferenceReport(ctx, companyId, periodId);
  }

  /* ── Reference Tables (NCM, CEST, CFOP, CST, CSOSN, LC116, ClassTrib) */

  @Get('reference-tables')
  @RequirePermissions(PERMISSIONS.FISCAL_TABLES_READ)
  listReferenceTables(@CurrentUser() ctx: AuthContext, @Query() query: ReferenceTableQueryDto) {
    return this.fiscal.listReferenceTables(ctx, query);
  }

  @Get('reference-items')
  @RequirePermissions(PERMISSIONS.FISCAL_TABLES_READ)
  listReferenceItems(@CurrentUser() ctx: AuthContext, @Query() query: ReferenceTableQueryDto) {
    return this.fiscal.listReferenceItems(ctx, query);
  }

  @Post('reference-tables/import')
  @RequirePermissions(PERMISSIONS.FISCAL_TABLES_MANAGE)
  importReferenceTable(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: ImportReferenceTableDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.importReferenceTable(ctx, dto, req.id);
  }

  /* ── Company & Catalog Fiscal Profiles ──────────────────────── */

  @Get('company-profiles')
  @RequirePermissions(PERMISSIONS.FISCAL_PROFILES_READ)
  listCompanyProfiles(@CurrentUser() ctx: AuthContext) {
    return this.fiscal.listCompanyProfiles(ctx);
  }

  @Get('company-profile')
  @RequirePermissions(PERMISSIONS.FISCAL_PROFILES_READ)
  getCompanyProfile(@CurrentUser() ctx: AuthContext, @Query() query: FiscalCompanyQueryDto) {
    return this.fiscal.getCompanyProfile(ctx, query.companyId);
  }

  @Put('company-profile')
  @RequirePermissions(PERMISSIONS.FISCAL_PROFILES_MANAGE)
  upsertCompanyProfile(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: UpsertCompanyFiscalProfileDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.upsertCompanyProfile(ctx, dto, req.id);
  }

  @Get('catalog-profiles')
  @RequirePermissions(PERMISSIONS.FISCAL_PROFILES_READ)
  listCatalogProfiles(@CurrentUser() ctx: AuthContext, @Query('search') search?: string) {
    return this.fiscal.listCatalogFiscalProfiles(ctx, search);
  }

  @Put('catalog-profiles/:catalogItemId')
  @RequirePermissions(PERMISSIONS.FISCAL_CATALOG_MANAGE)
  upsertCatalogProfile(
    @CurrentUser() ctx: AuthContext,
    @Param('catalogItemId', ParseUUIDPipe) catalogItemId: string,
    @Body() dto: UpsertCatalogFiscalDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.upsertCatalogFiscalProfile(ctx, catalogItemId, dto, req.id);
  }

  /* ── Versioned Tax Rules & Engine ───────────────────────────── */

  @Get('rules')
  @RequirePermissions(PERMISSIONS.FISCAL_RULES_READ)
  listTaxRules(@CurrentUser() ctx: AuthContext, @Query() query: TaxRuleQueryDto) {
    return this.fiscal.listTaxRules(ctx, query);
  }

  @Get('rules/:id')
  @RequirePermissions(PERMISSIONS.FISCAL_RULES_READ)
  getTaxRule(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.fiscal.getTaxRule(ctx, id);
  }

  @Post('rules')
  @RequirePermissions(PERMISSIONS.FISCAL_RULES_MANAGE)
  createTaxRule(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateTaxRuleDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.createTaxRule(ctx, dto, req.id);
  }

  @Post('rules/:id/versions')
  @RequirePermissions(PERMISSIONS.FISCAL_RULES_MANAGE)
  createTaxRuleVersion(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateTaxRuleVersionDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.createTaxRuleVersion(ctx, id, dto, req.id);
  }

  @Delete('rules/:id')
  @RequirePermissions(PERMISSIONS.FISCAL_RULES_MANAGE)
  deactivateTaxRule(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.deactivateTaxRule(ctx, id, req.id);
  }

  @Post('calculate')
  @RequirePermissions(PERMISSIONS.FISCAL_CALCULATE)
  calculateTaxes(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CalculateTaxDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.calculateTaxes(ctx, dto, req.id);
  }

  /* ── Fiscal Periods ─────────────────────────────────────────── */

  @Get('periods')
  @RequirePermissions(PERMISSIONS.FISCAL_PERIODS_READ)
  listPeriods(@CurrentUser() ctx: AuthContext, @Query() query: FiscalPeriodQueryDto) {
    return this.fiscal.listPeriods(ctx, query);
  }

  @Post('periods')
  @RequirePermissions(PERMISSIONS.FISCAL_PERIODS_MANAGE)
  createPeriod(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateFiscalPeriodDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.createPeriod(ctx, dto, req.id);
  }

  @Post('periods/:id/close')
  @RequirePermissions(PERMISSIONS.FISCAL_PERIODS_CLOSE)
  closePeriod(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PeriodReasonDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.closePeriod(ctx, id, dto, req.id);
  }

  @Post('periods/:id/reopen')
  @RequirePermissions(PERMISSIONS.FISCAL_PERIODS_REOPEN)
  reopenPeriod(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PeriodReasonDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.reopenPeriod(ctx, id, dto, req.id);
  }

  /* ── Fiscal Documents ───────────────────────────────────────── */

  @Get('documents')
  @RequirePermissions(PERMISSIONS.FISCAL_DOCUMENTS_READ)
  listDocuments(@CurrentUser() ctx: AuthContext, @Query() query: FiscalDocumentQueryDto) {
    return this.fiscal.listDocuments(ctx, query);
  }

  @Get('documents/:id')
  @RequirePermissions(PERMISSIONS.FISCAL_DOCUMENTS_READ)
  getDocument(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.fiscal.getDocument(ctx, id);
  }

  @Post('documents')
  @RequirePermissions(PERMISSIONS.FISCAL_DOCUMENTS_CREATE)
  createDocument(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateFiscalDocumentDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.createDocument(ctx, dto, req.id);
  }

  @Post('documents/from-source')
  @RequirePermissions(PERMISSIONS.FISCAL_DOCUMENTS_CREATE)
  prepareFromSource(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: PrepareFromSourceDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.prepareFromSource(ctx, dto, req.id);
  }

  @Post('documents/:id/prepare')
  @RequirePermissions(PERMISSIONS.FISCAL_DOCUMENTS_PREPARE)
  prepareDocument(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.prepareDocument(ctx, id, req.id);
  }

  @Post('documents/:id/cancel')
  @RequirePermissions(PERMISSIONS.FISCAL_DOCUMENTS_CANCEL)
  cancelDocument(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelFiscalDocumentDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.cancelDocument(ctx, id, dto, req.id);
  }

  @Post('documents/:id/void')
  @RequirePermissions(PERMISSIONS.FISCAL_DOCUMENTS_VOID)
  voidDocument(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidFiscalDocumentDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.voidDocument(ctx, id, dto, req.id);
  }

  @Post('documents/:id/return')
  @RequirePermissions(PERMISSIONS.FISCAL_DOCUMENTS_CREATE)
  createReturnDocument(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateReturnDocumentDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.createReturnDocument(ctx, id, dto, req.id);
  }

  /* ── Apurations, Adjustments, Obligations & Accounting ──────── */

  @Get('apurations')
  @RequirePermissions(PERMISSIONS.FISCAL_APURATION_READ)
  listApurations(
    @CurrentUser() ctx: AuthContext,
    @Query('companyId') companyId?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.fiscal.listApurations(ctx, companyId, periodId);
  }

  @Get('apurations/:id')
  @RequirePermissions(PERMISSIONS.FISCAL_APURATION_READ)
  getApuration(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.fiscal.getApuration(ctx, id);
  }

  @Post('apurations/run')
  @RequirePermissions(PERMISSIONS.FISCAL_APURATION_RUN)
  runApuration(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: RunFiscalApurationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.runApuration(ctx, dto, req.id);
  }

  @Post('apurations/:id/adjustments')
  @RequirePermissions(PERMISSIONS.FISCAL_APURATION_ADJUST)
  addApurationAdjustment(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateApurationAdjustmentDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.addApurationAdjustment(ctx, id, dto, req.id);
  }

  @Post('apurations/:id/obligations')
  @RequirePermissions(PERMISSIONS.FISCAL_OBLIGATIONS_MANAGE)
  generateTaxObligation(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GenerateObligationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.generateTaxObligation(ctx, id, dto, req.id);
  }

  @Get('apurations/:id/accounting-summary')
  @RequirePermissions(PERMISSIONS.FISCAL_APURATION_READ)
  getApurationAccountingSummary(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.fiscal.getApurationAccountingSummary(ctx, id);
  }

  @Post('apurations/:id/post-accounting')
  @RequirePermissions(PERMISSIONS.FISCAL_APURATION_ADJUST)
  postApurationToAccounting(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PostApurationAccountingDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.postApurationToAccounting(ctx, id, dto, req.id);
  }

  @Get('obligations')
  @RequirePermissions(PERMISSIONS.FISCAL_OBLIGATIONS_READ)
  listObligations(@CurrentUser() ctx: AuthContext, @Query() query: FiscalCompanyQueryDto) {
    return this.fiscal.listObligations(ctx, query.companyId);
  }

  /* ── Divergences & Accessory Reports ────────────────────────── */

  @Get('divergences')
  @RequirePermissions(PERMISSIONS.FISCAL_REPORTS_READ)
  listDivergences(
    @CurrentUser() ctx: AuthContext,
    @Query('companyId') companyId?: string,
    @Query('status') status?: string,
  ) {
    return this.fiscal.listDivergences(ctx, companyId, status);
  }

  @Post('divergences/:id/resolve')
  @RequirePermissions(PERMISSIONS.FISCAL_APURATION_ADJUST)
  resolveDivergence(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDivergenceDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.resolveDivergence(ctx, id, dto, req.id);
  }

  @Get('accessory-reports')
  @RequirePermissions(PERMISSIONS.FISCAL_OBLIGATIONS_READ)
  listAccessoryReports(
    @CurrentUser() ctx: AuthContext,
    @Query('companyId') companyId?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.fiscal.listAccessoryReports(ctx, companyId, periodId);
  }

  @Post('accessory-reports/generate')
  @RequirePermissions(PERMISSIONS.FISCAL_OBLIGATIONS_MANAGE)
  generateAccessoryReport(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: GenerateAccessoryReportDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.fiscal.generateAccessoryReport(ctx, dto, req.id);
  }

  /* ── Outbox Integrations & Internal Worker ──────────────────── */

  @Get('integrations')
  @RequirePermissions(PERMISSIONS.FISCAL_INTEGRATIONS_READ)
  listIntegrations(@CurrentUser() ctx: AuthContext, @Query() query: FiscalIntegrationQueryDto) {
    return this.integrations.listIntegrations(ctx, query);
  }

  @Post('integrations/:id/reprocess')
  @RequirePermissions(PERMISSIONS.FISCAL_INTEGRATIONS_MANAGE)
  reprocessIntegration(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PeriodReasonDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.reprocessIntegration(ctx, id, dto.reason, req.id);
  }

  @Post('integrations/:id/ignore')
  @RequirePermissions(PERMISSIONS.FISCAL_INTEGRATIONS_MANAGE)
  ignoreIntegration(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PeriodReasonDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.ignoreIntegration(ctx, id, dto.reason, req.id);
  }

  @Public()
  @Post('internal/process-event/:outboxEventId')
  processInternalEvent(
    @Param('outboxEventId', ParseUUIDPipe) outboxEventId: string,
    @Headers('x-worker-ts') ts?: string,
    @Headers('x-worker-sig') sig?: string,
  ) {
    this.integrations.verifyWorkerSignature(ts, sig, `fiscal:${outboxEventId}`);
    return this.integrations.processOutboxEvent(outboxEventId);
  }
}
