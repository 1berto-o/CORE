import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthContext } from '../auth/auth.types';
import { HrService } from './hr.service';
import {
  AdmitEmployeeDto,
  AllocationListQueryDto,
  CandidateListQueryDto,
  CompetencyListQueryDto,
  ConvertCandidateDto,
  CreateAssessmentDto,
  CreateCandidateDto,
  CreateCompetencyDto,
  CreateDepartmentDto,
  CreateDevelopmentPlanDto,
  CreateEmployeeDocumentDto,
  CreateEmployeeDto,
  CreateHrAllocationDto,
  CreateInterviewDto,
  CreateJobRoleDto,
  CreateLeaveRequestDto,
  CreatePositionDto,
  CreateRequisitionDto,
  CreateWorkScheduleDto,
  DepartmentListQueryDto,
  DevelopmentPlanListQueryDto,
  EmployeeGetQueryDto,
  EmployeeListQueryDto,
  HrReportQueryDto,
  JobRoleListQueryDto,
  LeaveDecisionDto,
  LeaveListQueryDto,
  MoveEmployeeDto,
  OpeningListQueryDto,
  PositionListQueryDto,
  RejectLeaveDto,
  RequisitionListQueryDto,
  SetEmployeeCompetencyDto,
  SetJobRoleCompetenciesDto,
  TerminateEmployeeDto,
  TransitionCandidateDto,
  TransitionRequisitionDto,
  UpdateCompetencyDto,
  UpdateDepartmentDto,
  UpdateDevelopmentPlanDto,
  UpdateEmployeeDto,
  UpdateHrAllocationDto,
  UpdateInterviewDto,
  UpdateJobRoleDto,
  UpdatePositionDto,
  UpdateRequisitionDto,
  UpdateWorkScheduleDto,
  WorkScheduleListQueryDto,
} from './dto/hr.dto';

type Req_ = { id?: string };

/**
 * NOTE: static segments (dashboard, reports, departments, ...) are declared before ':id' routes
 * and sub-resources of a collection are declared before the bare ':id' handler of that collection.
 * Salary data is only exposed on endpoints / fields guarded by hr.employees.compensation.read
 * (enforced in HrService).
 */
@ApiTags('hr')
@ApiCookieAuth()
@RequireModule('HR')
@Controller('hr')
export class HrController {
  constructor(private readonly hr: HrService) {}

  /* ── dashboard / reports ── */

  @Get('dashboard')
  @RequirePermissions(PERMISSIONS.HR_DASHBOARD_READ)
  dashboard(@CurrentUser() u: AuthContext) {
    return this.hr.dashboard(u);
  }

  @Get('reports/summary')
  @RequirePermissions(PERMISSIONS.HR_REPORTS_READ)
  reportsSummary(@CurrentUser() u: AuthContext, @Query() q: HrReportQueryDto) {
    return this.hr.reportsSummary(u, q);
  }

  /* ── departments ── */

  @Get('departments')
  @RequirePermissions(PERMISSIONS.HR_DEPARTMENTS_READ)
  listDepartments(@CurrentUser() u: AuthContext, @Query() q: DepartmentListQueryDto) {
    return this.hr.listDepartments(u, q);
  }

  @Post('departments')
  @RequirePermissions(PERMISSIONS.HR_DEPARTMENTS_MANAGE)
  createDepartment(@CurrentUser() u: AuthContext, @Body() dto: CreateDepartmentDto, @Req() req: Req_) {
    return this.hr.createDepartment(u, dto, req.id);
  }

  @Get('departments/:id')
  @RequirePermissions(PERMISSIONS.HR_DEPARTMENTS_READ)
  getDepartment(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.getDepartment(u, id);
  }

  @Patch('departments/:id')
  @RequirePermissions(PERMISSIONS.HR_DEPARTMENTS_MANAGE)
  updateDepartment(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
    @Req() req: Req_,
  ) {
    return this.hr.updateDepartment(u, id, dto, req.id);
  }

  /* ── job roles ── */

  @Get('job-roles')
  @RequirePermissions(PERMISSIONS.HR_POSITIONS_READ)
  listJobRoles(@CurrentUser() u: AuthContext, @Query() q: JobRoleListQueryDto) {
    return this.hr.listJobRoles(u, q);
  }

  @Post('job-roles')
  @RequirePermissions(PERMISSIONS.HR_POSITIONS_MANAGE)
  createJobRole(@CurrentUser() u: AuthContext, @Body() dto: CreateJobRoleDto, @Req() req: Req_) {
    return this.hr.createJobRole(u, dto, req.id);
  }

  @Get('job-roles/:id')
  @RequirePermissions(PERMISSIONS.HR_POSITIONS_READ)
  getJobRole(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.getJobRole(u, id);
  }

  @Patch('job-roles/:id')
  @RequirePermissions(PERMISSIONS.HR_POSITIONS_MANAGE)
  updateJobRole(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateJobRoleDto,
    @Req() req: Req_,
  ) {
    return this.hr.updateJobRole(u, id, dto, req.id);
  }

  @Get('job-roles/:id/competencies')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_READ)
  listJobRoleCompetencies(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.listJobRoleCompetencies(u, id);
  }

  @Put('job-roles/:id/competencies')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_MANAGE)
  setJobRoleCompetencies(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetJobRoleCompetenciesDto,
    @Req() req: Req_,
  ) {
    return this.hr.setJobRoleCompetencies(u, id, dto, req.id);
  }

  /* ── positions ── */

  @Get('positions')
  @RequirePermissions(PERMISSIONS.HR_POSITIONS_READ)
  listPositions(@CurrentUser() u: AuthContext, @Query() q: PositionListQueryDto) {
    return this.hr.listPositions(u, q);
  }

  @Post('positions')
  @RequirePermissions(PERMISSIONS.HR_POSITIONS_MANAGE)
  createPosition(@CurrentUser() u: AuthContext, @Body() dto: CreatePositionDto, @Req() req: Req_) {
    return this.hr.createPosition(u, dto, req.id);
  }

  @Get('positions/:id')
  @RequirePermissions(PERMISSIONS.HR_POSITIONS_READ)
  getPosition(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.getPosition(u, id);
  }

  @Patch('positions/:id')
  @RequirePermissions(PERMISSIONS.HR_POSITIONS_MANAGE)
  updatePosition(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePositionDto,
    @Req() req: Req_,
  ) {
    return this.hr.updatePosition(u, id, dto, req.id);
  }

  /* ── work schedules ── */

  @Get('work-schedules')
  @RequirePermissions(PERMISSIONS.HR_SCHEDULES_READ)
  listWorkSchedules(@CurrentUser() u: AuthContext, @Query() q: WorkScheduleListQueryDto) {
    return this.hr.listWorkSchedules(u, q);
  }

  @Post('work-schedules')
  @RequirePermissions(PERMISSIONS.HR_SCHEDULES_MANAGE)
  createWorkSchedule(@CurrentUser() u: AuthContext, @Body() dto: CreateWorkScheduleDto, @Req() req: Req_) {
    return this.hr.createWorkSchedule(u, dto, req.id);
  }

  @Get('work-schedules/:id')
  @RequirePermissions(PERMISSIONS.HR_SCHEDULES_READ)
  getWorkSchedule(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.getWorkSchedule(u, id);
  }

  @Patch('work-schedules/:id')
  @RequirePermissions(PERMISSIONS.HR_SCHEDULES_MANAGE)
  updateWorkSchedule(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWorkScheduleDto,
    @Req() req: Req_,
  ) {
    return this.hr.updateWorkSchedule(u, id, dto, req.id);
  }

  /* ── competencies catalog ── */

  @Get('competencies')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_READ)
  listCompetencies(@CurrentUser() u: AuthContext, @Query() q: CompetencyListQueryDto) {
    return this.hr.listCompetencies(u, q);
  }

  @Post('competencies')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_MANAGE)
  createCompetency(@CurrentUser() u: AuthContext, @Body() dto: CreateCompetencyDto, @Req() req: Req_) {
    return this.hr.createCompetency(u, dto, req.id);
  }

  @Patch('competencies/:id')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_MANAGE)
  updateCompetency(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCompetencyDto,
    @Req() req: Req_,
  ) {
    return this.hr.updateCompetency(u, id, dto, req.id);
  }

  /* ── development plans (static prefix) ── */

  @Get('development-plans')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_READ)
  listDevelopmentPlans(@CurrentUser() u: AuthContext, @Query() q: DevelopmentPlanListQueryDto) {
    return this.hr.listDevelopmentPlans(u, q);
  }

  @Patch('development-plans/:id')
  @RequirePermissions(PERMISSIONS.HR_DEVELOPMENT_MANAGE)
  updateDevelopmentPlan(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDevelopmentPlanDto,
    @Req() req: Req_,
  ) {
    return this.hr.updateDevelopmentPlan(u, id, dto, req.id);
  }

  /* ── employees ── */

  @Get('employees')
  @RequirePermissions(PERMISSIONS.HR_EMPLOYEES_READ)
  listEmployees(@CurrentUser() u: AuthContext, @Query() q: EmployeeListQueryDto) {
    return this.hr.listEmployees(u, q);
  }

  @Post('employees')
  @RequirePermissions(PERMISSIONS.HR_EMPLOYEES_CREATE)
  createEmployee(@CurrentUser() u: AuthContext, @Body() dto: CreateEmployeeDto, @Req() req: Req_) {
    return this.hr.createEmployee(u, dto, req.id);
  }

  @Get('employees/:id')
  @RequirePermissions(PERMISSIONS.HR_EMPLOYEES_READ)
  getEmployee(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: EmployeeGetQueryDto,
  ) {
    // includeCompensation=true is re-checked against hr.employees.compensation.read in the service
    return this.hr.getEmployee(u, id, q.includeCompensation === true);
  }

  @Patch('employees/:id')
  @RequirePermissions(PERMISSIONS.HR_EMPLOYEES_UPDATE)
  updateEmployee(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeDto,
    @Req() req: Req_,
  ) {
    return this.hr.updateEmployee(u, id, dto, req.id);
  }

  @Post('employees/:id/admit')
  @RequirePermissions(PERMISSIONS.HR_RELATIONSHIPS_MANAGE)
  admitEmployee(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdmitEmployeeDto,
    @Req() req: Req_,
  ) {
    return this.hr.admitEmployee(u, id, dto, req.id);
  }

  @Post('employees/:id/terminate')
  @RequirePermissions(PERMISSIONS.HR_RELATIONSHIPS_MANAGE)
  terminateEmployee(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TerminateEmployeeDto,
    @Req() req: Req_,
  ) {
    return this.hr.terminateEmployee(u, id, dto, req.id);
  }

  @Post('employees/:id/move')
  @RequirePermissions(PERMISSIONS.HR_RELATIONSHIPS_MANAGE)
  moveEmployee(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveEmployeeDto,
    @Req() req: Req_,
  ) {
    return this.hr.moveEmployee(u, id, dto, req.id);
  }

  @Get('employees/:id/movements')
  @RequirePermissions(PERMISSIONS.HR_EMPLOYEES_READ)
  listMovements(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.listMovements(u, id);
  }

  /* ── employee documents ── */

  @Get('employees/:id/documents')
  @RequirePermissions(PERMISSIONS.HR_EMPLOYEES_DOCUMENTS_READ)
  listDocuments(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.listDocuments(u, id);
  }

  @Post('employees/:id/documents')
  @RequirePermissions(PERMISSIONS.HR_EMPLOYEES_DOCUMENTS_MANAGE)
  createDocument(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateEmployeeDocumentDto,
    @Req() req: Req_,
  ) {
    return this.hr.createDocument(u, id, dto, req.id);
  }

  @Delete('employees/:id/documents/:documentId')
  @RequirePermissions(PERMISSIONS.HR_EMPLOYEES_DOCUMENTS_MANAGE)
  deleteDocument(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Req() req: Req_,
  ) {
    return this.hr.deleteDocument(u, id, documentId, req.id);
  }

  /* ── employee competencies / assessments / development plans ── */

  @Get('employees/:id/competencies')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_READ)
  listEmployeeCompetencies(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.listEmployeeCompetencies(u, id);
  }

  @Put('employees/:id/competencies/:competencyId')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_MANAGE)
  setEmployeeCompetency(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('competencyId', ParseUUIDPipe) competencyId: string,
    @Body() dto: SetEmployeeCompetencyDto,
    @Req() req: Req_,
  ) {
    return this.hr.setEmployeeCompetency(u, id, competencyId, dto, req.id);
  }

  @Get('employees/:id/assessments')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_READ)
  listAssessments(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.listAssessments(u, id);
  }

  @Post('employees/:id/assessments')
  @RequirePermissions(PERMISSIONS.HR_COMPETENCIES_MANAGE)
  createAssessment(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAssessmentDto,
    @Req() req: Req_,
  ) {
    return this.hr.createAssessment(u, id, dto, req.id);
  }

  @Post('employees/:id/development-plans')
  @RequirePermissions(PERMISSIONS.HR_DEVELOPMENT_MANAGE)
  createDevelopmentPlan(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateDevelopmentPlanDto,
    @Req() req: Req_,
  ) {
    return this.hr.createDevelopmentPlan(u, id, dto, req.id);
  }

  /* ── leave requests ── */

  @Get('leave-requests')
  @RequirePermissions(PERMISSIONS.HR_ABSENCES_READ)
  listLeaveRequests(@CurrentUser() u: AuthContext, @Query() q: LeaveListQueryDto) {
    return this.hr.listLeaveRequests(u, q);
  }

  @Post('leave-requests')
  @RequirePermissions(PERMISSIONS.HR_ABSENCES_REQUEST)
  createLeaveRequest(@CurrentUser() u: AuthContext, @Body() dto: CreateLeaveRequestDto, @Req() req: Req_) {
    return this.hr.createLeaveRequest(u, dto, req.id);
  }

  @Get('leave-requests/:id')
  @RequirePermissions(PERMISSIONS.HR_ABSENCES_READ)
  getLeaveRequest(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.getLeaveRequest(u, id);
  }

  @Post('leave-requests/:id/submit')
  @RequirePermissions(PERMISSIONS.HR_ABSENCES_REQUEST)
  submitLeaveRequest(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.hr.submitLeaveRequest(u, id, req.id);
  }

  @Post('leave-requests/:id/approve')
  @RequirePermissions(PERMISSIONS.HR_ABSENCES_APPROVE)
  approveLeaveRequest(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LeaveDecisionDto,
    @Req() req: Req_,
  ) {
    return this.hr.approveLeaveRequest(u, id, dto, req.id);
  }

  @Post('leave-requests/:id/reject')
  @RequirePermissions(PERMISSIONS.HR_ABSENCES_APPROVE)
  rejectLeaveRequest(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectLeaveDto,
    @Req() req: Req_,
  ) {
    return this.hr.rejectLeaveRequest(u, id, dto, req.id);
  }

  @Post('leave-requests/:id/cancel')
  @RequirePermissions(PERMISSIONS.HR_ABSENCES_REQUEST)
  cancelLeaveRequest(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LeaveDecisionDto,
    @Req() req: Req_,
  ) {
    return this.hr.cancelLeaveRequest(u, id, dto, req.id);
  }

  /* ── requisitions / openings ── */

  @Get('openings')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_READ)
  listOpenings(@CurrentUser() u: AuthContext, @Query() q: OpeningListQueryDto) {
    return this.hr.listOpenings(u, q);
  }

  @Get('requisitions')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_READ)
  listRequisitions(@CurrentUser() u: AuthContext, @Query() q: RequisitionListQueryDto) {
    return this.hr.listRequisitions(u, q);
  }

  @Post('requisitions')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_MANAGE)
  createRequisition(@CurrentUser() u: AuthContext, @Body() dto: CreateRequisitionDto, @Req() req: Req_) {
    return this.hr.createRequisition(u, dto, req.id);
  }

  @Get('requisitions/:id')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_READ)
  getRequisition(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.getRequisition(u, id);
  }

  @Patch('requisitions/:id')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_MANAGE)
  updateRequisition(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRequisitionDto,
    @Req() req: Req_,
  ) {
    return this.hr.updateRequisition(u, id, dto, req.id);
  }

  @Post('requisitions/:id/transition')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_MANAGE)
  transitionRequisition(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionRequisitionDto,
    @Req() req: Req_,
  ) {
    // APPROVED / REJECTED additionally require hr.recruitment.approve (checked in the service)
    return this.hr.transitionRequisition(u, id, dto, req.id);
  }

  /* ── candidates ── */

  @Get('candidates')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_READ)
  listCandidates(@CurrentUser() u: AuthContext, @Query() q: CandidateListQueryDto) {
    return this.hr.listCandidates(u, q);
  }

  @Post('candidates')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_MANAGE)
  createCandidate(@CurrentUser() u: AuthContext, @Body() dto: CreateCandidateDto, @Req() req: Req_) {
    return this.hr.createCandidate(u, dto, req.id);
  }

  @Patch('interviews/:id')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_MANAGE)
  updateInterview(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInterviewDto,
    @Req() req: Req_,
  ) {
    return this.hr.updateInterview(u, id, dto, req.id);
  }

  @Get('candidates/:id')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_READ)
  getCandidate(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.getCandidate(u, id);
  }

  @Post('candidates/:id/transition')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_MANAGE)
  transitionCandidate(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionCandidateDto,
    @Req() req: Req_,
  ) {
    return this.hr.transitionCandidate(u, id, dto, req.id);
  }

  @Post('candidates/:id/interviews')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_MANAGE)
  createInterview(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateInterviewDto,
    @Req() req: Req_,
  ) {
    return this.hr.createInterview(u, id, dto, req.id);
  }

  @Post('candidates/:id/convert-to-employee')
  @RequirePermissions(PERMISSIONS.HR_RECRUITMENT_MANAGE, PERMISSIONS.HR_EMPLOYEES_CREATE)
  convertCandidate(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConvertCandidateDto,
    @Req() req: Req_,
  ) {
    return this.hr.convertCandidate(u, id, dto, req.id);
  }

  /* ── project allocations ── */

  @Get('allocations')
  @RequirePermissions(PERMISSIONS.HR_ALLOCATIONS_READ)
  listAllocations(@CurrentUser() u: AuthContext, @Query() q: AllocationListQueryDto) {
    return this.hr.listAllocations(u, q);
  }

  @Post('allocations')
  @RequirePermissions(PERMISSIONS.HR_ALLOCATIONS_MANAGE)
  createAllocation(@CurrentUser() u: AuthContext, @Body() dto: CreateHrAllocationDto, @Req() req: Req_) {
    return this.hr.createAllocation(u, dto, req.id);
  }

  @Patch('allocations/:id')
  @RequirePermissions(PERMISSIONS.HR_ALLOCATIONS_MANAGE)
  updateAllocation(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHrAllocationDto,
    @Req() req: Req_,
  ) {
    return this.hr.updateAllocation(u, id, dto, req.id);
  }
}
