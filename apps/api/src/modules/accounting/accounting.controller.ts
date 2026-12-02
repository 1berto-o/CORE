import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { AccountingIntegrationService } from './accounting-integration.service';
import { AccountingService } from './accounting.service';
import {
  AccountingCompanyQueryDto,
  CloneChartDto,
  CloseFiscalYearDto,
  ClosePeriodDto,
  CreateAccountDto,
  CreateChartDto,
  CreateEntryDto,
  CreateFiscalYearDto,
  CreateJournalDto,
  CreatePeriodDto,
  CreatePostingRuleDto,
  EntryQueryDto,
  IgnoreIntegrationDto,
  IntegrationQueryDto,
  ReopenPeriodDto,
  ReportQueryDto,
  ReprocessIntegrationDto,
  ReverseEntryDto,
  UpdateAccountDto,
  UpdateChartDto,
  UpdateEntryDto,
  UpdateJournalDto,
  UpdatePostingRuleDto,
} from './dto/accounting.dto';

@ApiTags('accounting')
@ApiCookieAuth()
@RequireModule('ACCOUNTING')
@Controller('accounting')
export class AccountingController {
  constructor(
    private readonly service: AccountingService,
    private readonly integrations: AccountingIntegrationService,
  ) {}

  /* ───── Dashboard ───── */

  @Get('dashboard')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_DASHBOARD_READ)
  getDashboard(@CurrentUser() ctx: AuthContext, @Query() query: ReportQueryDto) {
    return this.service.getDashboard(ctx, query);
  }

  /* ───── Charts & Accounts (Plano de Contas) ───── */

  @Get('charts')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_CHARTS_READ)
  listCharts(@CurrentUser() ctx: AuthContext, @Query() query: AccountingCompanyQueryDto) {
    return this.service.listCharts(ctx, query);
  }

  @Post('charts')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_CHARTS_MANAGE)
  createChart(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateChartDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.createChart(ctx, dto, req.id);
  }

  @Post('charts/clone')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_CHARTS_MANAGE)
  cloneChart(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CloneChartDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.cloneChart(ctx, dto, req.id);
  }

  @Patch('charts/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_CHARTS_MANAGE)
  updateChart(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateChartDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.updateChart(ctx, id, dto, req.id);
  }

  @Get('charts/:chartId/accounts')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ACCOUNTS_READ)
  listAccounts(
    @CurrentUser() ctx: AuthContext,
    @Param('chartId', ParseUUIDPipe) chartId: string,
    @Query('search') search?: string,
  ) {
    return this.service.listAccounts(ctx, chartId, search);
  }

  @Get('accounts/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ACCOUNTS_READ)
  getAccountDetails(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.getAccountDetails(ctx, id);
  }

  @Post('accounts')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ACCOUNTS_MANAGE)
  createAccount(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateAccountDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.createAccount(ctx, dto, req.id);
  }

  @Patch('accounts/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ACCOUNTS_MANAGE)
  updateAccount(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.updateAccount(ctx, id, dto, req.id);
  }

  @Delete('accounts/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ACCOUNTS_MANAGE)
  deleteAccount(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.deleteAccount(ctx, id, req.id);
  }

  /* ───── Fiscal Years & Periods ───── */

  @Get('fiscal-years')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_PERIODS_READ)
  listFiscalYears(@CurrentUser() ctx: AuthContext, @Query('companyId') companyId?: string) {
    return this.service.listFiscalYears(ctx, companyId);
  }

  @Post('fiscal-years')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_PERIODS_MANAGE)
  createFiscalYear(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateFiscalYearDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.createFiscalYear(ctx, dto, req.id);
  }

  @Post('fiscal-years/:id/close')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_CLOSING_EXECUTE)
  closeFiscalYear(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseFiscalYearDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.closeFiscalYear(ctx, id, dto, req.id);
  }

  @Post('fiscal-years/:id/rebuild-balances')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ADMIN)
  rebuildBalances(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('companyId') companyId?: string,
    @Req() req?: Request & { id?: string },
  ) {
    return this.service.rebuildBalances(ctx, companyId, id, req?.id);
  }

  @Get('periods')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_PERIODS_READ)
  listPeriods(
    @CurrentUser() ctx: AuthContext,
    @Query('companyId') companyId?: string,
    @Query('fiscalYearId') fiscalYearId?: string,
  ) {
    return this.service.listPeriods(ctx, companyId, fiscalYearId);
  }

  @Post('periods')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_PERIODS_MANAGE)
  createPeriod(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreatePeriodDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.createPeriod(ctx, dto, req.id);
  }

  @Post('periods/:id/close')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_CLOSING_EXECUTE)
  closePeriod(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ClosePeriodDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.closePeriod(ctx, id, dto, req.id);
  }

  @Post('periods/:id/reopen')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_CLOSING_REOPEN)
  reopenPeriod(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReopenPeriodDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.reopenPeriod(ctx, id, dto, req.id);
  }

  @Get('balances/verify')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_REPORTS_READ)
  verifyBalances(
    @CurrentUser() ctx: AuthContext,
    @Query('companyId') companyId?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.service.verifyBalanceConsistency(ctx, companyId, periodId);
  }

  /* ───── Journals ───── */

  @Get('journals')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_JOURNALS_READ)
  listJournals(@CurrentUser() ctx: AuthContext, @Query('companyId') companyId?: string) {
    return this.service.listJournals(ctx, companyId);
  }

  @Post('journals')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_JOURNALS_MANAGE)
  createJournal(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateJournalDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.createJournal(ctx, dto, req.id);
  }

  @Patch('journals/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_JOURNALS_MANAGE)
  updateJournal(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateJournalDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.updateJournal(ctx, id, dto, req.id);
  }

  /* ───── Entries, Posting & Reversal ───── */

  @Get('entries')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ENTRIES_READ)
  listEntries(@CurrentUser() ctx: AuthContext, @Query() query: EntryQueryDto) {
    return this.service.listEntries(ctx, query);
  }

  @Get('entries/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ENTRIES_READ)
  getEntry(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getEntry(ctx, id);
  }

  @Post('entries')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ENTRIES_CREATE)
  createEntry(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreateEntryDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.createEntry(ctx, dto, req.id);
  }

  @Patch('entries/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ENTRIES_UPDATE)
  updateEntry(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEntryDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.updateEntry(ctx, id, dto, req.id);
  }

  @Delete('entries/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ENTRIES_UPDATE)
  deleteEntry(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.deleteEntry(ctx, id, req.id);
  }

  @Post('entries/:id/post')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ENTRIES_POST)
  postEntry(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.postEntry(ctx, id, req.id);
  }

  @Post('entries/:id/reverse')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_ENTRIES_REVERSE)
  reverseEntry(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReverseEntryDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.reverseEntry(ctx, id, dto, req.id);
  }

  /* ───── Reports & Statements ───── */

  @Get('reports/general-journal')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_REPORTS_READ)
  getGeneralJournal(@CurrentUser() ctx: AuthContext, @Query() query: ReportQueryDto) {
    return this.service.getGeneralJournal(ctx, query);
  }

  @Get('reports/ledger')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_REPORTS_READ)
  getAccountLedger(@CurrentUser() ctx: AuthContext, @Query() query: ReportQueryDto) {
    return this.service.getAccountLedger(ctx, query);
  }

  @Get('reports/trial-balance')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_REPORTS_READ)
  getTrialBalance(@CurrentUser() ctx: AuthContext, @Query() query: ReportQueryDto) {
    return this.service.getTrialBalance(ctx, query);
  }

  @Get('reports/balance-sheet')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_REPORTS_READ)
  getBalanceSheet(@CurrentUser() ctx: AuthContext, @Query() query: ReportQueryDto) {
    return this.service.getBalanceSheet(ctx, query);
  }

  @Get('reports/income-statement')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_REPORTS_READ)
  getIncomeStatement(@CurrentUser() ctx: AuthContext, @Query() query: ReportQueryDto) {
    return this.service.getIncomeStatement(ctx, query);
  }

  @Get('reports/period-comparison')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_REPORTS_READ)
  getPeriodComparison(@CurrentUser() ctx: AuthContext, @Query() query: ReportQueryDto) {
    return this.service.getPeriodComparison(ctx, query);
  }

  @Get('reports/dimensions')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_REPORTS_READ)
  getDimensionReport(@CurrentUser() ctx: AuthContext, @Query() query: ReportQueryDto) {
    return this.service.getDimensionReport(ctx, query);
  }

  /* ───── Posting Rules & Automatic Integrations ───── */

  @Get('posting-rules')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_INTEGRATIONS_READ)
  listPostingRules(
    @CurrentUser() ctx: AuthContext,
    @Query('companyId') companyId?: string,
    @Query('eventType') eventType?: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.integrations.listPostingRules(ctx, companyId, eventType, activeOnly);
  }

  @Get('posting-rules/:id/history')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_INTEGRATIONS_READ)
  getPostingRuleHistory(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.integrations.getPostingRuleHistory(ctx, id);
  }

  @Post('posting-rules')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_INTEGRATIONS_MANAGE)
  createPostingRule(
    @CurrentUser() ctx: AuthContext,
    @Body() dto: CreatePostingRuleDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.createPostingRule(ctx, dto, req.id);
  }

  @Patch('posting-rules/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_INTEGRATIONS_MANAGE)
  updatePostingRule(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePostingRuleDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.updatePostingRule(ctx, id, dto, req.id);
  }

  @Get('integrations')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_INTEGRATIONS_READ)
  listIntegrations(@CurrentUser() ctx: AuthContext, @Query() query: IntegrationQueryDto) {
    return this.integrations.listIntegrations(ctx, query);
  }

  @Get('integrations/:id')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_INTEGRATIONS_READ)
  getIntegration(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.integrations.getIntegration(ctx, id);
  }

  @Post('integrations/:id/reprocess')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_INTEGRATIONS_REPROCESS)
  reprocessIntegration(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReprocessIntegrationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.reprocessIntegration(ctx, id, dto, req.id);
  }

  @Post('integrations/:id/ignore')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_INTEGRATIONS_MANAGE)
  ignoreIntegration(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: IgnoreIntegrationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.integrations.ignoreIntegration(ctx, id, dto, req.id);
  }

  @Post('integrations/process-pending')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_INTEGRATIONS_REPROCESS)
  processPendingBatch(@CurrentUser() ctx: AuthContext, @Query('companyId') companyId?: string) {
    return this.integrations.processPendingBatch(ctx, companyId);
  }

  @Public()
  @Post('internal/process-event/:outboxEventId')
  processEventInternal(
    @Param('outboxEventId', ParseUUIDPipe) outboxEventId: string,
    @Headers('x-worker-timestamp') ts?: string,
    @Headers('x-worker-signature') sig?: string,
  ) {
    this.integrations.verifyWorkerSignature(ts, sig, outboxEventId);
    return this.integrations.processOutboxEvent(outboxEventId, null);
  }
}
