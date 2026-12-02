import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthContext } from '../auth/auth.types';
import { CrmService } from './crm.service';
import {
  AssignLeadDto,
  AssignOpportunityDto,
  CompleteActivityDto,
  ConvertLeadPartnerDto,
  ConvertOpportunityQuotationDto,
  CreateActivityDto,
  CreateCloseReasonDto,
  CreateCrmLeadDto,
  CreateOpportunityDto,
  CreatePipelineDto,
  CreatePipelineStageDto,
  CreateTeamDto,
  CrmListQueryDto,
  LoseOpportunityDto,
  MoveOpportunityStageDto,
  QualifyLeadDto,
  ReportsQueryDto,
  TeamMemberDto,
  TimelineQueryDto,
  UpdateActivityDto,
  UpdateCloseReasonDto,
  UpdateCrmLeadDto,
  UpdateOpportunityDto,
  UpdatePipelineStageDto,
  UpdateTeamDto,
  WinOpportunityDto,
} from './dto/crm.dto';

@ApiTags('crm')
@ApiCookieAuth()
@RequireModule('CRM')
@Controller()
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @Get('crm/dashboard')
  @RequirePermissions(PERMISSIONS.CRM_DASHBOARD_READ)
  dashboard(@CurrentUser() u: AuthContext) {
    return this.crm.dashboard(u);
  }

  @Get('crm/leads')
  @RequirePermissions(PERMISSIONS.CRM_LEADS_READ)
  listLeads(@CurrentUser() u: AuthContext, @Query() q: CrmListQueryDto) {
    return this.crm.listLeads(u, q);
  }

  @Get('crm/leads/:id')
  @RequirePermissions(PERMISSIONS.CRM_LEADS_READ)
  getLead(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.crm.getLead(u, id);
  }

  @Post('crm/leads')
  @RequirePermissions(PERMISSIONS.CRM_LEADS_CREATE)
  createLead(@CurrentUser() u: AuthContext, @Body() dto: CreateCrmLeadDto, @Req() req: { id?: string }) {
    return this.crm.createLead(u, dto, req.id);
  }

  @Patch('crm/leads/:id')
  @RequirePermissions(PERMISSIONS.CRM_LEADS_UPDATE)
  updateLead(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCrmLeadDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.updateLead(u, id, dto, req.id);
  }

  @Post('crm/leads/:id/qualify')
  @RequirePermissions(PERMISSIONS.CRM_LEADS_QUALIFY)
  qualifyLead(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: QualifyLeadDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.qualifyLead(u, id, dto, req.id);
  }

  @Post('crm/leads/:id/assign')
  @RequirePermissions(PERMISSIONS.CRM_LEADS_ASSIGN)
  assignLead(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignLeadDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.assignLead(u, id, dto, req.id);
  }

  @Post('crm/leads/:id/convert-partner')
  @RequirePermissions(PERMISSIONS.CRM_LEADS_CONVERT)
  convertLead(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConvertLeadPartnerDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.convertLeadPartner(u, id, dto, req.id);
  }

  @Post('crm/leads/:id/archive')
  @RequirePermissions(PERMISSIONS.CRM_LEADS_ARCHIVE)
  archiveLead(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.crm.archiveLead(u, id, req.id);
  }

  @Get('crm/pipelines')
  @RequirePermissions(PERMISSIONS.CRM_PIPELINE_READ)
  listPipelines(@CurrentUser() u: AuthContext) {
    return this.crm.listPipelines(u);
  }

  @Post('crm/pipelines')
  @RequirePermissions(PERMISSIONS.CRM_PIPELINE_MANAGE)
  createPipeline(@CurrentUser() u: AuthContext, @Body() dto: CreatePipelineDto, @Req() req: { id?: string }) {
    return this.crm.createPipeline(u, dto, req.id);
  }

  @Post('crm/pipelines/:id/stages')
  @RequirePermissions(PERMISSIONS.CRM_PIPELINE_MANAGE)
  addStage(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreatePipelineStageDto) {
    return this.crm.addPipelineStage(u, id, dto);
  }

  @Patch('crm/pipeline-stages/:id')
  @RequirePermissions(PERMISSIONS.CRM_PIPELINE_MANAGE)
  updateStage(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePipelineStageDto) {
    return this.crm.updatePipelineStage(u, id, dto);
  }

  @Post('crm/pipelines/:id/activate-default')
  @RequirePermissions(PERMISSIONS.CRM_PIPELINE_MANAGE)
  activateDefault(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.crm.activateDefaultPipeline(u, id);
  }

  @Get('crm/opportunities')
  @RequirePermissions(PERMISSIONS.CRM_OPPORTUNITIES_READ)
  listOpportunities(@CurrentUser() u: AuthContext, @Query() q: CrmListQueryDto) {
    return this.crm.listOpportunities(u, q);
  }

  @Get('crm/opportunities/:id')
  @RequirePermissions(PERMISSIONS.CRM_OPPORTUNITIES_READ)
  getOpportunity(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.crm.getOpportunity(u, id);
  }

  @Post('crm/opportunities')
  @RequirePermissions(PERMISSIONS.CRM_OPPORTUNITIES_CREATE)
  createOpportunity(@CurrentUser() u: AuthContext, @Body() dto: CreateOpportunityDto, @Req() req: { id?: string }) {
    return this.crm.createOpportunity(u, dto, req.id);
  }

  @Patch('crm/opportunities/:id')
  @RequirePermissions(PERMISSIONS.CRM_OPPORTUNITIES_UPDATE)
  updateOpportunity(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOpportunityDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.updateOpportunity(u, id, dto, req.id);
  }

  @Post('crm/opportunities/:id/move-stage')
  @RequirePermissions(PERMISSIONS.CRM_OPPORTUNITIES_MOVE)
  moveStage(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveOpportunityStageDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.moveOpportunityStage(u, id, dto, req.id);
  }

  @Post('crm/opportunities/:id/assign')
  @RequirePermissions(PERMISSIONS.CRM_OPPORTUNITIES_ASSIGN)
  assignOpportunity(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignOpportunityDto) {
    return this.crm.assignOpportunity(u, id, dto);
  }

  @Post('crm/opportunities/:id/win')
  @RequirePermissions(PERMISSIONS.CRM_OPPORTUNITIES_WIN)
  winOpportunity(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WinOpportunityDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.winOpportunity(u, id, dto, req.id);
  }

  @Post('crm/opportunities/:id/lose')
  @RequirePermissions(PERMISSIONS.CRM_OPPORTUNITIES_LOSE)
  loseOpportunity(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LoseOpportunityDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.loseOpportunity(u, id, dto, req.id);
  }

  @Post('crm/opportunities/:id/convert-to-quotation')
  @RequirePermissions(PERMISSIONS.CRM_OPPORTUNITIES_CONVERT)
  convertQuotation(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConvertOpportunityQuotationDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.convertOpportunityQuotation(u, id, dto, req.id);
  }

  @Get('crm/activities')
  @RequirePermissions(PERMISSIONS.CRM_ACTIVITIES_READ)
  listActivities(@CurrentUser() u: AuthContext, @Query() q: CrmListQueryDto) {
    return this.crm.listActivities(u, q);
  }

  @Post('crm/activities')
  @RequirePermissions(PERMISSIONS.CRM_ACTIVITIES_MANAGE)
  createActivity(@CurrentUser() u: AuthContext, @Body() dto: CreateActivityDto, @Req() req: { id?: string }) {
    return this.crm.createActivity(u, dto, req.id);
  }

  @Patch('crm/activities/:id')
  @RequirePermissions(PERMISSIONS.CRM_ACTIVITIES_MANAGE)
  updateActivity(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateActivityDto) {
    return this.crm.updateActivity(u, id, dto);
  }

  @Post('crm/activities/:id/complete')
  @RequirePermissions(PERMISSIONS.CRM_ACTIVITIES_MANAGE)
  completeActivity(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteActivityDto,
    @Req() req: { id?: string },
  ) {
    return this.crm.completeActivity(u, id, dto, req.id);
  }

  @Post('crm/activities/:id/cancel')
  @RequirePermissions(PERMISSIONS.CRM_ACTIVITIES_MANAGE)
  cancelActivity(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.crm.cancelActivity(u, id);
  }

  @Get('crm/teams')
  @RequirePermissions(PERMISSIONS.CRM_TEAMS_READ)
  listTeams(@CurrentUser() u: AuthContext) {
    return this.crm.listTeams(u);
  }

  @Post('crm/teams')
  @RequirePermissions(PERMISSIONS.CRM_TEAMS_MANAGE)
  createTeam(@CurrentUser() u: AuthContext, @Body() dto: CreateTeamDto) {
    return this.crm.createTeam(u, dto);
  }

  @Patch('crm/teams/:id')
  @RequirePermissions(PERMISSIONS.CRM_TEAMS_MANAGE)
  updateTeam(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTeamDto) {
    return this.crm.updateTeam(u, id, dto);
  }

  @Post('crm/teams/:id/members')
  @RequirePermissions(PERMISSIONS.CRM_TEAMS_MANAGE)
  addMember(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TeamMemberDto) {
    return this.crm.addTeamMember(u, id, dto);
  }

  @Delete('crm/teams/:id/members/:userId')
  @RequirePermissions(PERMISSIONS.CRM_TEAMS_MANAGE)
  removeMember(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.crm.removeTeamMember(u, id, userId);
  }

  @Get('crm/close-reasons')
  @RequirePermissions(PERMISSIONS.CRM_PIPELINE_READ)
  listCloseReasons(@CurrentUser() u: AuthContext) {
    return this.crm.listCloseReasons(u);
  }

  @Post('crm/close-reasons')
  @RequirePermissions(PERMISSIONS.CRM_REASONS_MANAGE)
  createCloseReason(@CurrentUser() u: AuthContext, @Body() dto: CreateCloseReasonDto) {
    return this.crm.createCloseReason(u, dto);
  }

  @Patch('crm/close-reasons/:id')
  @RequirePermissions(PERMISSIONS.CRM_REASONS_MANAGE)
  updateCloseReason(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCloseReasonDto,
  ) {
    return this.crm.updateCloseReason(u, id, dto);
  }

  @Get('crm/timeline')
  @RequirePermissions(PERMISSIONS.CRM_LEADS_READ)
  timeline(@CurrentUser() u: AuthContext, @Query() q: TimelineQueryDto) {
    return this.crm.listTimeline(u, q);
  }

  @Get('crm/reports/summary')
  @RequirePermissions(PERMISSIONS.CRM_REPORTS_READ)
  reports(@CurrentUser() u: AuthContext, @Query() q: ReportsQueryDto) {
    return this.crm.reportsSummary(u, q);
  }
}