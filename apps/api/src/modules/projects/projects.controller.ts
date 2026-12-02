import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthContext } from '../auth/auth.types';
import { ProjectsService } from './projects.service';
import {
  CreateAllocationDto,
  CreateBudgetDto,
  CreateChangeRequestDto,
  CreateDeliverableDto,
  CreateIssueDto,
  CreateMilestoneDto,
  CreatePortfolioDto,
  CreateProgramDto,
  CreateProjectDto,
  CreateRiskDto,
  CreateTaskDependencyDto,
  CreateTaskDto,
  CreateTimesheetDto,
  CreateWbsNodeDto,
  ProjectListQueryDto,
  ProjectsReportQueryDto,
  ReachMilestoneDto,
  RejectTimesheetDto,
  ReviseBudgetDto,
  TaskListQueryDto,
  TimesheetListQueryDto,
  TransitionChangeRequestDto,
  TransitionIssueDto,
  TransitionProjectDto,
  TransitionRiskDto,
  TransitionTaskDto,
  UpdateAllocationDto,
  UpdateChangeRequestDto,
  UpdateDeliverableDto,
  UpdateIssueDto,
  UpdateMilestoneDto,
  UpdatePortfolioDto,
  UpdateProgramDto,
  UpdateProjectDto,
  UpdateRiskDto,
  UpdateTaskDto,
  UpdateTimesheetDto,
  UpdateWbsNodeDto,
} from './dto/projects.dto';

type Req_ = { id?: string };

/**
 * NOTE: static segments (dashboard, portfolios, tasks, ...) are declared before ':id' routes.
 */
@ApiTags('projects')
@ApiCookieAuth()
@RequireModule('PROJECTS')
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  /* ── dashboard / reports ── */

  @Get('dashboard')
  @RequirePermissions(PERMISSIONS.PROJECTS_DASHBOARD_READ)
  dashboard(@CurrentUser() u: AuthContext) {
    return this.projects.dashboard(u);
  }

  @Get('reports/summary')
  @RequirePermissions(PERMISSIONS.PROJECTS_REPORTS_READ)
  reportsSummary(@CurrentUser() u: AuthContext, @Query() q: ProjectsReportQueryDto) {
    return this.projects.reportsSummary(u, q);
  }

  /* ── portfolios ── */

  @Get('portfolios')
  @RequirePermissions(PERMISSIONS.PROJECTS_PORTFOLIOS_READ)
  listPortfolios(@CurrentUser() u: AuthContext) {
    return this.projects.listPortfolios(u);
  }

  @Post('portfolios')
  @RequirePermissions(PERMISSIONS.PROJECTS_PORTFOLIOS_MANAGE)
  createPortfolio(@CurrentUser() u: AuthContext, @Body() dto: CreatePortfolioDto, @Req() req: Req_) {
    return this.projects.createPortfolio(u, dto, req.id);
  }

  @Patch('portfolios/:id')
  @RequirePermissions(PERMISSIONS.PROJECTS_PORTFOLIOS_MANAGE)
  updatePortfolio(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePortfolioDto,
    @Req() req: Req_,
  ) {
    return this.projects.updatePortfolio(u, id, dto, req.id);
  }

  /* ── programs ── */

  @Get('programs')
  @RequirePermissions(PERMISSIONS.PROJECTS_PORTFOLIOS_READ)
  listPrograms(@CurrentUser() u: AuthContext, @Query('portfolioId') portfolioId?: string) {
    return this.projects.listPrograms(u, portfolioId);
  }

  @Post('programs')
  @RequirePermissions(PERMISSIONS.PROJECTS_PORTFOLIOS_MANAGE)
  createProgram(@CurrentUser() u: AuthContext, @Body() dto: CreateProgramDto, @Req() req: Req_) {
    return this.projects.createProgram(u, dto, req.id);
  }

  @Patch('programs/:id')
  @RequirePermissions(PERMISSIONS.PROJECTS_PORTFOLIOS_MANAGE)
  updateProgram(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProgramDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateProgram(u, id, dto, req.id);
  }

  /* ── tasks (static prefix) ── */

  @Get('tasks')
  @RequirePermissions(PERMISSIONS.PROJECTS_TASKS_READ)
  listTasks(@CurrentUser() u: AuthContext, @Query() q: TaskListQueryDto) {
    return this.projects.listTasks(u, q);
  }

  @Post('tasks')
  @RequirePermissions(PERMISSIONS.PROJECTS_TASKS_MANAGE)
  createTask(@CurrentUser() u: AuthContext, @Body() dto: CreateTaskDto, @Req() req: Req_) {
    return this.projects.createTask(u, dto, req.id);
  }

  @Post('tasks/dependencies')
  @RequirePermissions(PERMISSIONS.PROJECTS_TASKS_MANAGE)
  createDependency(@CurrentUser() u: AuthContext, @Body() dto: CreateTaskDependencyDto, @Req() req: Req_) {
    return this.projects.createDependency(u, dto, req.id);
  }

  @Delete('tasks/dependencies/:id')
  @RequirePermissions(PERMISSIONS.PROJECTS_TASKS_MANAGE)
  deleteDependency(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.projects.deleteDependency(u, id, req.id);
  }

  @Patch('tasks/:id')
  @RequirePermissions(PERMISSIONS.PROJECTS_TASKS_MANAGE)
  updateTask(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaskDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateTask(u, id, dto, req.id);
  }

  @Post('tasks/:id/transition')
  @RequirePermissions(PERMISSIONS.PROJECTS_TASKS_MANAGE)
  transitionTask(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionTaskDto,
    @Req() req: Req_,
  ) {
    return this.projects.transitionTask(u, id, dto, req.id);
  }

  /* ── WBS nodes (by node id) ── */

  @Patch('wbs/:nodeId')
  @RequirePermissions(PERMISSIONS.PROJECTS_WBS_MANAGE)
  updateWbsNode(
    @CurrentUser() u: AuthContext,
    @Param('nodeId', ParseUUIDPipe) nodeId: string,
    @Body() dto: UpdateWbsNodeDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateWbsNode(u, nodeId, dto, req.id);
  }

  @Delete('wbs/:nodeId')
  @RequirePermissions(PERMISSIONS.PROJECTS_WBS_MANAGE)
  deleteWbsNode(@CurrentUser() u: AuthContext, @Param('nodeId', ParseUUIDPipe) nodeId: string, @Req() req: Req_) {
    return this.projects.deleteWbsNode(u, nodeId, req.id);
  }

  /* ── milestones (by id) ── */

  @Patch('milestones/:milestoneId')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_UPDATE)
  updateMilestone(
    @CurrentUser() u: AuthContext,
    @Param('milestoneId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMilestoneDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateMilestone(u, id, dto, req.id);
  }

  @Post('milestones/:milestoneId/reach')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_UPDATE)
  reachMilestone(
    @CurrentUser() u: AuthContext,
    @Param('milestoneId', ParseUUIDPipe) id: string,
    @Body() dto: ReachMilestoneDto,
    @Req() req: Req_,
  ) {
    return this.projects.reachMilestone(u, id, dto, req.id);
  }

  /* ── deliverables (by id) ── */

  @Patch('deliverables/:deliverableId')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_UPDATE)
  updateDeliverable(
    @CurrentUser() u: AuthContext,
    @Param('deliverableId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeliverableDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateDeliverable(u, id, dto, req.id);
  }

  @Post('deliverables/:deliverableId/complete')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_UPDATE)
  completeDeliverable(
    @CurrentUser() u: AuthContext,
    @Param('deliverableId', ParseUUIDPipe) id: string,
    @Req() req: Req_,
  ) {
    return this.projects.completeDeliverable(u, id, req.id);
  }

  /* ── allocations (by id) ── */

  @Patch('allocations/:allocationId')
  @RequirePermissions(PERMISSIONS.PROJECTS_RESOURCES_MANAGE)
  updateAllocation(
    @CurrentUser() u: AuthContext,
    @Param('allocationId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAllocationDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateAllocation(u, id, dto, req.id);
  }

  /* ── timesheets ── */

  @Get('timesheets')
  @RequirePermissions(PERMISSIONS.PROJECTS_TIMESHEETS_READ)
  listTimesheets(@CurrentUser() u: AuthContext, @Query() q: TimesheetListQueryDto) {
    return this.projects.listTimesheets(u, q);
  }

  @Post('timesheets')
  @RequirePermissions(PERMISSIONS.PROJECTS_TIMESHEETS_MANAGE)
  createTimesheet(@CurrentUser() u: AuthContext, @Body() dto: CreateTimesheetDto, @Req() req: Req_) {
    return this.projects.createTimesheet(u, dto, req.id);
  }

  @Patch('timesheets/:timesheetId')
  @RequirePermissions(PERMISSIONS.PROJECTS_TIMESHEETS_MANAGE)
  updateTimesheet(
    @CurrentUser() u: AuthContext,
    @Param('timesheetId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTimesheetDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateTimesheet(u, id, dto, req.id);
  }

  @Post('timesheets/:timesheetId/submit')
  @RequirePermissions(PERMISSIONS.PROJECTS_TIMESHEETS_MANAGE)
  submitTimesheet(@CurrentUser() u: AuthContext, @Param('timesheetId', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.projects.submitTimesheet(u, id, req.id);
  }

  @Post('timesheets/:timesheetId/approve')
  @RequirePermissions(PERMISSIONS.PROJECTS_TIMESHEETS_APPROVE)
  approveTimesheet(@CurrentUser() u: AuthContext, @Param('timesheetId', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.projects.approveTimesheet(u, id, req.id);
  }

  @Post('timesheets/:timesheetId/reject')
  @RequirePermissions(PERMISSIONS.PROJECTS_TIMESHEETS_APPROVE)
  rejectTimesheet(
    @CurrentUser() u: AuthContext,
    @Param('timesheetId', ParseUUIDPipe) id: string,
    @Body() dto: RejectTimesheetDto,
    @Req() req: Req_,
  ) {
    return this.projects.rejectTimesheet(u, id, dto, req.id);
  }

  /* ── budgets (by id) ── */

  @Post('budgets/:budgetId/revise')
  @RequirePermissions(PERMISSIONS.PROJECTS_BUDGETS_MANAGE)
  reviseBudget(
    @CurrentUser() u: AuthContext,
    @Param('budgetId', ParseUUIDPipe) id: string,
    @Body() dto: ReviseBudgetDto,
    @Req() req: Req_,
  ) {
    return this.projects.reviseBudget(u, id, dto, req.id);
  }

  /* ── risks / issues / change requests (by id) ── */

  @Patch('risks/:riskId')
  @RequirePermissions(PERMISSIONS.PROJECTS_RISKS_MANAGE)
  updateRisk(
    @CurrentUser() u: AuthContext,
    @Param('riskId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRiskDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateRisk(u, id, dto, req.id);
  }

  @Post('risks/:riskId/transition')
  @RequirePermissions(PERMISSIONS.PROJECTS_RISKS_MANAGE)
  transitionRisk(
    @CurrentUser() u: AuthContext,
    @Param('riskId', ParseUUIDPipe) id: string,
    @Body() dto: TransitionRiskDto,
    @Req() req: Req_,
  ) {
    return this.projects.transitionRisk(u, id, dto, req.id);
  }

  @Patch('issues/:issueId')
  @RequirePermissions(PERMISSIONS.PROJECTS_RISKS_MANAGE)
  updateIssue(
    @CurrentUser() u: AuthContext,
    @Param('issueId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIssueDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateIssue(u, id, dto, req.id);
  }

  @Post('issues/:issueId/transition')
  @RequirePermissions(PERMISSIONS.PROJECTS_RISKS_MANAGE)
  transitionIssue(
    @CurrentUser() u: AuthContext,
    @Param('issueId', ParseUUIDPipe) id: string,
    @Body() dto: TransitionIssueDto,
    @Req() req: Req_,
  ) {
    return this.projects.transitionIssue(u, id, dto, req.id);
  }

  @Patch('change-requests/:changeRequestId')
  @RequirePermissions(PERMISSIONS.PROJECTS_CHANGES_MANAGE)
  updateChangeRequest(
    @CurrentUser() u: AuthContext,
    @Param('changeRequestId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateChangeRequestDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateChangeRequest(u, id, dto, req.id);
  }

  @Post('change-requests/:changeRequestId/transition')
  @RequirePermissions(PERMISSIONS.PROJECTS_CHANGES_MANAGE)
  transitionChangeRequest(
    @CurrentUser() u: AuthContext,
    @Param('changeRequestId', ParseUUIDPipe) id: string,
    @Body() dto: TransitionChangeRequestDto,
    @Req() req: Req_,
  ) {
    return this.projects.transitionChangeRequest(u, id, dto, req.id);
  }

  /* ── projects ── */

  @Get()
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_READ)
  list(@CurrentUser() u: AuthContext, @Query() q: ProjectListQueryDto) {
    return this.projects.listProjects(u, q);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_CREATE)
  create(@CurrentUser() u: AuthContext, @Body() dto: CreateProjectDto, @Req() req: Req_) {
    return this.projects.createProject(u, dto, req.id);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_READ)
  get(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.getProject(u, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_UPDATE)
  update(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProjectDto,
    @Req() req: Req_,
  ) {
    return this.projects.updateProject(u, id, dto, req.id);
  }

  @Post(':id/transition')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_TRANSITION)
  transition(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionProjectDto,
    @Req() req: Req_,
  ) {
    return this.projects.transitionProject(u, id, dto, req.id);
  }

  @Get(':id/wbs')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_READ)
  getWbs(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.getWbs(u, id);
  }

  @Post(':id/wbs')
  @RequirePermissions(PERMISSIONS.PROJECTS_WBS_MANAGE)
  createWbsNode(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateWbsNodeDto,
    @Req() req: Req_,
  ) {
    return this.projects.createWbsNode(u, id, dto, req.id);
  }

  @Get(':id/schedule')
  @RequirePermissions(PERMISSIONS.PROJECTS_TASKS_READ)
  schedule(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.getSchedule(u, id);
  }

  @Post(':id/milestones')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_UPDATE)
  createMilestone(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateMilestoneDto,
    @Req() req: Req_,
  ) {
    return this.projects.createMilestone(u, id, dto, req.id);
  }

  @Post(':id/deliverables')
  @RequirePermissions(PERMISSIONS.PROJECTS_PROJECTS_UPDATE)
  createDeliverable(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateDeliverableDto,
    @Req() req: Req_,
  ) {
    return this.projects.createDeliverable(u, id, dto, req.id);
  }

  @Get(':id/allocations')
  @RequirePermissions(PERMISSIONS.PROJECTS_RESOURCES_READ)
  listAllocations(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.listAllocations(u, id);
  }

  @Post(':id/allocations')
  @RequirePermissions(PERMISSIONS.PROJECTS_RESOURCES_MANAGE)
  createAllocation(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAllocationDto,
    @Req() req: Req_,
  ) {
    return this.projects.createAllocation(u, id, dto, req.id);
  }

  @Get(':id/budgets')
  @RequirePermissions(PERMISSIONS.PROJECTS_BUDGETS_READ)
  listBudgets(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.listBudgets(u, id);
  }

  @Post(':id/budgets')
  @RequirePermissions(PERMISSIONS.PROJECTS_BUDGETS_MANAGE)
  createBudget(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateBudgetDto,
    @Req() req: Req_,
  ) {
    return this.projects.createBudget(u, id, dto, req.id);
  }

  @Post(':id/risks')
  @RequirePermissions(PERMISSIONS.PROJECTS_RISKS_MANAGE)
  createRisk(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateRiskDto,
    @Req() req: Req_,
  ) {
    return this.projects.createRisk(u, id, dto, req.id);
  }

  @Post(':id/issues')
  @RequirePermissions(PERMISSIONS.PROJECTS_RISKS_MANAGE)
  createIssue(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateIssueDto,
    @Req() req: Req_,
  ) {
    return this.projects.createIssue(u, id, dto, req.id);
  }

  @Post(':id/change-requests')
  @RequirePermissions(PERMISSIONS.PROJECTS_CHANGES_MANAGE)
  createChangeRequest(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateChangeRequestDto,
    @Req() req: Req_,
  ) {
    return this.projects.createChangeRequest(u, id, dto, req.id);
  }
}
