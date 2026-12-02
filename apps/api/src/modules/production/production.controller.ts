import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import {
  BomListQueryDto, CapacityQueryDto, CompleteProductionOrderDto, ConvertSuggestionDto, CopyBomDto,
  CreateBomDto, CreateDowntimeDto, CreateProductionOrderDto, CreateProductionResourceDto, CreateRoutingDto,
  CreateWorkCenterDto, MaterialIssueDto, MrpSuggestionListQueryDto, ProductionOrderListQueryDto,
  ProductionReportDto, ReasonDto, ReceiveFinishedGoodsDto, ReleaseProductionOrderDto, RunMrpDto,
  UpdateBomDto, UpdateProductionOrderDto, UpdateRoutingDto, UpdateWorkCenterDto,
} from './dto/production.dto';
import { EngineeringService } from './engineering.service';
import { MrpService } from './mrp.service';
import { ProductionOrdersService } from './production-orders.service';

type Req_ = Request & { id?: string };

@ApiTags('production')
@ApiCookieAuth()
@RequireModule('PRODUCTION')
@Controller()
export class ProductionController {
  constructor(
    private readonly engineering: EngineeringService,
    private readonly orders: ProductionOrdersService,
    private readonly mrp: MrpService,
  ) {}

  // ------------------------------------------------------------- dashboard
  @Get('production/dashboard') @RequirePermissions(PERMISSIONS.PRODUCTION_DASHBOARD_READ)
  dashboard(@CurrentUser() u: AuthContext) { return this.orders.dashboard(u); }

  @Get('production/capacity') @RequirePermissions(PERMISSIONS.WORK_CENTERS_READ)
  capacity(@CurrentUser() u: AuthContext, @Query() q: CapacityQueryDto) { return this.orders.capacity(u, q); }

  // ---------------------------------------------------------- work centers
  @Get('work-centers') @RequirePermissions(PERMISSIONS.WORK_CENTERS_READ)
  listWorkCenters(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto) {
    return this.engineering.listWorkCenters(u, q);
  }

  @Get('work-centers/:id') @RequirePermissions(PERMISSIONS.WORK_CENTERS_READ)
  getWorkCenter(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.engineering.getWorkCenter(u, id);
  }

  @Post('work-centers') @RequirePermissions(PERMISSIONS.WORK_CENTERS_MANAGE)
  createWorkCenter(@CurrentUser() u: AuthContext, @Body() dto: CreateWorkCenterDto, @Req() req: Req_) {
    return this.engineering.createWorkCenter(u, dto, req.id);
  }

  @Patch('work-centers/:id') @RequirePermissions(PERMISSIONS.WORK_CENTERS_MANAGE)
  updateWorkCenter(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWorkCenterDto, @Req() req: Req_,
  ) {
    return this.engineering.updateWorkCenter(u, id, dto, req.id);
  }

  @Get('work-centers/:id/downtimes') @RequirePermissions(PERMISSIONS.WORK_CENTERS_READ)
  listDowntimes(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.engineering.listDowntimes(u, id);
  }

  @Post('work-centers/:id/downtimes') @RequirePermissions(PERMISSIONS.WORK_CENTERS_MANAGE)
  createDowntime(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateDowntimeDto, @Req() req: Req_,
  ) {
    return this.engineering.createDowntime(u, id, dto, req.id);
  }

  @Delete('work-centers/:id/downtimes/:downtimeId') @RequirePermissions(PERMISSIONS.WORK_CENTERS_MANAGE)
  deleteDowntime(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Param('downtimeId', ParseUUIDPipe) downtimeId: string, @Req() req: Req_,
  ) {
    return this.engineering.deleteDowntime(u, id, downtimeId, req.id);
  }

  @Get('production-resources') @RequirePermissions(PERMISSIONS.WORK_CENTERS_READ)
  listResources(@CurrentUser() u: AuthContext) { return this.engineering.listResources(u); }

  @Post('production-resources') @RequirePermissions(PERMISSIONS.WORK_CENTERS_MANAGE)
  createResource(@CurrentUser() u: AuthContext, @Body() dto: CreateProductionResourceDto, @Req() req: Req_) {
    return this.engineering.createResource(u, dto, req.id);
  }

  // ------------------------------------------------------------------ BOMs
  @Get('boms') @RequirePermissions(PERMISSIONS.BOM_READ)
  listBoms(@CurrentUser() u: AuthContext, @Query() q: BomListQueryDto) { return this.engineering.listBoms(u, q); }

  @Get('boms/:id') @RequirePermissions(PERMISSIONS.BOM_READ)
  getBom(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.engineering.getBom(u, id);
  }

  @Post('boms') @RequirePermissions(PERMISSIONS.BOM_MANAGE)
  createBom(@CurrentUser() u: AuthContext, @Body() dto: CreateBomDto, @Req() req: Req_) {
    return this.engineering.createBom(u, dto, req.id);
  }

  @Patch('boms/:id') @RequirePermissions(PERMISSIONS.BOM_MANAGE)
  updateBom(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBomDto, @Req() req: Req_,
  ) {
    return this.engineering.updateBom(u, id, dto, req.id);
  }

  @Post('boms/:id/submit') @RequirePermissions(PERMISSIONS.BOM_MANAGE)
  submitBom(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.engineering.submitBom(u, id, req.id);
  }

  @Post('boms/:id/approve') @RequirePermissions(PERMISSIONS.BOM_APPROVE)
  approveBom(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.engineering.approveBom(u, id, req.id);
  }

  @Post('boms/:id/reject') @RequirePermissions(PERMISSIONS.BOM_APPROVE)
  rejectBom(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto, @Req() req: Req_,
  ) {
    return this.engineering.rejectBom(u, id, dto?.reason, req.id);
  }

  @Post('boms/:id/cancel') @RequirePermissions(PERMISSIONS.BOM_MANAGE)
  cancelBom(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto, @Req() req: Req_,
  ) {
    return this.engineering.cancelBom(u, id, dto?.reason, req.id);
  }

  @Post('boms/:id/obsolete') @RequirePermissions(PERMISSIONS.BOM_APPROVE)
  obsoleteBom(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto, @Req() req: Req_,
  ) {
    return this.engineering.obsoleteBom(u, id, dto?.reason, req.id);
  }

  @Post('boms/:id/copy') @RequirePermissions(PERMISSIONS.BOM_MANAGE)
  copyBom(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CopyBomDto, @Req() req: Req_,
  ) {
    return this.engineering.copyBom(u, id, dto ?? {}, req.id);
  }

  // -------------------------------------------------------------- routings
  @Get('routings') @RequirePermissions(PERMISSIONS.ROUTING_READ)
  listRoutings(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto & { catalogItemId?: string }) {
    return this.engineering.listRoutings(u, q);
  }

  @Get('routings/:id') @RequirePermissions(PERMISSIONS.ROUTING_READ)
  getRouting(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.engineering.getRouting(u, id);
  }

  @Post('routings') @RequirePermissions(PERMISSIONS.ROUTING_MANAGE)
  createRouting(@CurrentUser() u: AuthContext, @Body() dto: CreateRoutingDto, @Req() req: Req_) {
    return this.engineering.createRouting(u, dto, req.id);
  }

  @Patch('routings/:id') @RequirePermissions(PERMISSIONS.ROUTING_MANAGE)
  updateRouting(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoutingDto, @Req() req: Req_,
  ) {
    return this.engineering.updateRouting(u, id, dto, req.id);
  }

  // ----------------------------------------------------- production orders
  @Get('production-orders') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_READ)
  listOrders(@CurrentUser() u: AuthContext, @Query() q: ProductionOrderListQueryDto) {
    return this.orders.list(u, q);
  }

  @Get('production-orders/:id') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_READ)
  getOrder(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(u, id);
  }

  @Post('production-orders') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_CREATE)
  createOrder(@CurrentUser() u: AuthContext, @Body() dto: CreateProductionOrderDto, @Req() req: Req_) {
    return this.orders.create(u, dto, req.id);
  }

  @Patch('production-orders/:id') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_PLAN)
  updateOrder(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductionOrderDto, @Req() req: Req_,
  ) {
    return this.orders.update(u, id, dto, req.id);
  }

  @Post('production-orders/:id/plan') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_PLAN)
  planOrder(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.orders.plan(u, id, req.id);
  }

  @Post('production-orders/:id/release') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_RELEASE)
  releaseOrder(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReleaseProductionOrderDto, @Req() req: Req_,
  ) {
    return this.orders.release(u, id, dto ?? {}, req.id);
  }

  @Post('production-orders/:id/start') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_EXECUTE)
  startOrder(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.orders.start(u, id, req.id);
  }

  @Post('production-orders/:id/pause') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_EXECUTE)
  pauseOrder(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto, @Req() req: Req_,
  ) {
    return this.orders.pause(u, id, dto?.reason, req.id);
  }

  @Post('production-orders/:id/resume') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_EXECUTE)
  resumeOrder(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.orders.resume(u, id, req.id);
  }

  @Post('production-orders/:id/complete') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_COMPLETE)
  completeOrder(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteProductionOrderDto, @Req() req: Req_,
  ) {
    return this.orders.complete(u, id, dto ?? {}, req.id);
  }

  @Post('production-orders/:id/cancel') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_CANCEL)
  cancelOrder(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto, @Req() req: Req_,
  ) {
    return this.orders.cancel(u, id, dto?.reason, req.id);
  }

  @Get('production-orders/:id/reports') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_READ)
  listReports(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.listReports(u, id);
  }

  @Post('production-orders/:id/reports') @RequirePermissions(PERMISSIONS.PRODUCTION_REPORTING)
  report(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProductionReportDto, @Req() req: Req_,
  ) {
    return this.orders.report(u, id, dto, req.id);
  }

  @Get('production-orders/:id/issues') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_READ)
  listIssues(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.listIssues(u, id);
  }

  @Post('production-orders/:id/issues') @RequirePermissions(PERMISSIONS.PRODUCTION_CONSUME)
  issue(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MaterialIssueDto, @Req() req: Req_,
  ) {
    return this.orders.issueMaterial(u, id, dto, req.id);
  }

  @Post('production-orders/:id/receive-fg') @RequirePermissions(PERMISSIONS.PRODUCTION_ORDERS_COMPLETE)
  receiveFg(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceiveFinishedGoodsDto, @Req() req: Req_,
  ) {
    return this.orders.receiveFinishedGoods(u, id, dto, req.id);
  }

  // ------------------------------------------------------------------- MRP
  /** Flat list of suggestions (used by the MRP page). */
  @Get('mrp') @RequirePermissions(PERMISSIONS.MRP_READ)
  listMrp(@CurrentUser() u: AuthContext, @Query() q: MrpSuggestionListQueryDto) {
    return this.mrp.listSuggestions(u, q);
  }

  @Get('mrp/suggestions') @RequirePermissions(PERMISSIONS.MRP_READ)
  listSuggestions(@CurrentUser() u: AuthContext, @Query() q: MrpSuggestionListQueryDto) {
    return this.mrp.listSuggestions(u, q);
  }

  @Get('mrp/runs') @RequirePermissions(PERMISSIONS.MRP_READ)
  listRuns(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto) { return this.mrp.listRuns(u, q); }

  @Post('mrp/runs') @RequirePermissions(PERMISSIONS.MRP_RUN)
  runMrp(@CurrentUser() u: AuthContext, @Body() dto: RunMrpDto, @Req() req: Req_) {
    return this.mrp.run(u, dto ?? {}, req.id);
  }

  @Get('mrp/runs/:id') @RequirePermissions(PERMISSIONS.MRP_READ)
  getRun(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) { return this.mrp.getRun(u, id); }

  @Post('mrp/suggestions/:id/approve') @RequirePermissions(PERMISSIONS.MRP_APPROVE)
  approveSuggestion(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.mrp.approveSuggestion(u, id, req.id);
  }

  @Post('mrp/suggestions/:id/reject') @RequirePermissions(PERMISSIONS.MRP_APPROVE)
  rejectSuggestion(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Req_) {
    return this.mrp.rejectSuggestion(u, id, req.id);
  }

  @Post('mrp/suggestions/:id/convert') @RequirePermissions(PERMISSIONS.MRP_APPROVE)
  convertSuggestion(
    @CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConvertSuggestionDto, @Req() req: Req_,
  ) {
    return this.mrp.convertSuggestion(u, id, dto ?? {}, req.id);
  }
}
