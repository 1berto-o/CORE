import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthContext } from '../auth/auth.types';
import { ContractsService } from './contracts.service';
import {
  AddContractPartyDto,
  ContractListQueryDto,
  ContractsReportQueryDto,
  CreateAmendmentDto,
  CreateContractDocumentDto,
  CreateContractDto,
  CreateContractMilestoneDto,
  CreateObligationDto,
  CreatePaymentScheduleDto,
  FulfillObligationDto,
  LinkProjectDto,
  ObligationListQueryDto,
  RejectAmendmentDto,
  RenewContractDto,
  TransitionContractDto,
  UpdateContractDto,
  UpdateObligationDto,
  WaiveObligationDto,
} from './dto/contracts.dto';

type Req_ = { id?: string };

/**
 * NOTE: static segments (dashboard, reports, obligations, amendments) are declared before ':id' routes.
 */
@ApiTags('contracts')
@ApiCookieAuth()
@RequireModule('CONTRACTS')
@Controller('contracts')
export class ContractsController {
  constructor(private readonly contracts: ContractsService) {}

  /* ── dashboard / reports ── */

  @Get('dashboard')
  @RequirePermissions(PERMISSIONS.CONTRACTS_DASHBOARD_READ)
  dashboard(@CurrentUser() u: AuthContext) {
    return this.contracts.dashboard(u);
  }

  @Get('reports/summary')
  @RequirePermissions(PERMISSIONS.CONTRACTS_REPORTS_READ)
  reportsSummary(@CurrentUser() u: AuthContext, @Query() q: ContractsReportQueryDto) {
    return this.contracts.reportsSummary(u, q);
  }

  /* ── obligations (by id / cross-contract list) ── */

  @Get('obligations')
  @RequirePermissions(PERMISSIONS.CONTRACTS_OBLIGATIONS_READ)
  listObligations(@CurrentUser() u: AuthContext, @Query() q: ObligationListQueryDto) {
    return this.contracts.listObligations(u, q);
  }

  @Patch('obligations/:obligationId')
  @RequirePermissions(PERMISSIONS.CONTRACTS_OBLIGATIONS_MANAGE)
  updateObligation(
    @CurrentUser() u: AuthContext,
    @Param('obligationId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateObligationDto,
    @Req() req: Req_,
  ) {
    return this.contracts.updateObligation(u, id, dto, req.id);
  }

  @Post('obligations/:obligationId/fulfill')
  @RequirePermissions(PERMISSIONS.CONTRACTS_OBLIGATIONS_MANAGE)
  fulfillObligation(
    @CurrentUser() u: AuthContext,
    @Param('obligationId', ParseUUIDPipe) id: string,
    @Body() dto: FulfillObligationDto,
    @Req() req: Req_,
  ) {
    return this.contracts.fulfillObligation(u, id, dto, req.id);
  }

  @Post('obligations/:obligationId/waive')
  @RequirePermissions(PERMISSIONS.CONTRACTS_OBLIGATIONS_MANAGE)
  waiveObligation(
    @CurrentUser() u: AuthContext,
    @Param('obligationId', ParseUUIDPipe) id: string,
    @Body() dto: WaiveObligationDto,
    @Req() req: Req_,
  ) {
    return this.contracts.waiveObligation(u, id, dto, req.id);
  }

  /* ── amendments (by id) ── */

  @Post('amendments/:amendmentId/submit')
  @RequirePermissions(PERMISSIONS.CONTRACTS_AMENDMENTS_MANAGE)
  submitAmendment(@CurrentUser() u: AuthContext, @Param('amendmentId', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.contracts.submitAmendment(u, id, req.id);
  }

  @Post('amendments/:amendmentId/approve')
  @RequirePermissions(PERMISSIONS.CONTRACTS_AMENDMENTS_APPROVE)
  approveAmendment(@CurrentUser() u: AuthContext, @Param('amendmentId', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.contracts.approveAmendment(u, id, req.id);
  }

  @Post('amendments/:amendmentId/reject')
  @RequirePermissions(PERMISSIONS.CONTRACTS_AMENDMENTS_APPROVE)
  rejectAmendment(
    @CurrentUser() u: AuthContext,
    @Param('amendmentId', ParseUUIDPipe) id: string,
    @Body() dto: RejectAmendmentDto,
    @Req() req: Req_,
  ) {
    return this.contracts.rejectAmendment(u, id, dto, req.id);
  }

  /* ── contracts ── */

  @Get()
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_READ)
  list(@CurrentUser() u: AuthContext, @Query() q: ContractListQueryDto) {
    return this.contracts.listContracts(u, q);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_CREATE)
  create(@CurrentUser() u: AuthContext, @Body() dto: CreateContractDto, @Req() req: Req_) {
    return this.contracts.createContract(u, dto, req.id);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_READ)
  get(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.getContract(u, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_UPDATE)
  update(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContractDto,
    @Req() req: Req_,
  ) {
    return this.contracts.updateContract(u, id, dto, req.id);
  }

  @Post(':id/transition')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_TRANSITION)
  transition(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionContractDto,
    @Req() req: Req_,
  ) {
    return this.contracts.transitionContract(u, id, dto, req.id);
  }

  @Post(':id/renew')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_TRANSITION)
  renew(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RenewContractDto,
    @Req() req: Req_,
  ) {
    return this.contracts.renewContract(u, id, dto, req.id);
  }

  /* ── parties ── */

  @Post(':id/parties')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_UPDATE)
  addParty(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddContractPartyDto,
    @Req() req: Req_,
  ) {
    return this.contracts.addParty(u, id, dto, req.id);
  }

  @Delete(':id/parties/:partyId')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_UPDATE)
  removeParty(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('partyId', ParseUUIDPipe) partyId: string,
    @Req() req: Req_,
  ) {
    return this.contracts.removeParty(u, id, partyId, req.id);
  }

  /* ── obligations ── */

  @Get(':id/obligations')
  @RequirePermissions(PERMISSIONS.CONTRACTS_OBLIGATIONS_READ)
  listContractObligations(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.listContractObligations(u, id);
  }

  @Post(':id/obligations')
  @RequirePermissions(PERMISSIONS.CONTRACTS_OBLIGATIONS_MANAGE)
  createObligation(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateObligationDto,
    @Req() req: Req_,
  ) {
    return this.contracts.createObligation(u, id, dto, req.id);
  }

  /* ── documents ── */

  @Get(':id/documents')
  @RequirePermissions(PERMISSIONS.CONTRACTS_DOCUMENTS_READ)
  listDocuments(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.listDocuments(u, id);
  }

  @Post(':id/documents')
  @RequirePermissions(PERMISSIONS.CONTRACTS_DOCUMENTS_MANAGE)
  addDocument(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateContractDocumentDto,
    @Req() req: Req_,
  ) {
    return this.contracts.addDocument(u, id, dto, req.id);
  }

  /* ── amendments ── */

  @Get(':id/amendments')
  @RequirePermissions(PERMISSIONS.CONTRACTS_AMENDMENTS_READ)
  listAmendments(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.listAmendments(u, id);
  }

  @Post(':id/amendments')
  @RequirePermissions(PERMISSIONS.CONTRACTS_AMENDMENTS_MANAGE)
  createAmendment(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAmendmentDto,
    @Req() req: Req_,
  ) {
    return this.contracts.createAmendment(u, id, dto, req.id);
  }

  /* ── payment schedules (planned forecasts only) ── */

  @Get(':id/payment-schedules')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_READ)
  listPaymentSchedules(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.listPaymentSchedules(u, id);
  }

  @Post(':id/payment-schedules')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_UPDATE)
  createPaymentSchedule(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePaymentScheduleDto,
    @Req() req: Req_,
  ) {
    return this.contracts.createPaymentSchedule(u, id, dto, req.id);
  }

  /* ── milestones ── */

  @Post(':id/milestones')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_UPDATE)
  createMilestone(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateContractMilestoneDto,
    @Req() req: Req_,
  ) {
    return this.contracts.createMilestone(u, id, dto, req.id);
  }

  /* ── project links ── */

  @Get(':id/projects')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_READ)
  listProjectLinks(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.listProjectLinks(u, id);
  }

  @Post(':id/projects')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_UPDATE)
  linkProject(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LinkProjectDto,
    @Req() req: Req_,
  ) {
    return this.contracts.linkProject(u, id, dto, req.id);
  }

  @Delete(':id/projects/:linkId')
  @RequirePermissions(PERMISSIONS.CONTRACTS_CONTRACTS_UPDATE)
  unlinkProject(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
    @Req() req: Req_,
  ) {
    return this.contracts.unlinkProject(u, id, linkId, req.id);
  }
}
