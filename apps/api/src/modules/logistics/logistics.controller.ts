import {
  Body,
  Controller,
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
import {
  CarrierRegionDto,
  CarrierServiceDto,
  CreateCarrierDto,
  CreateDriverDto,
  CreateFreightQuoteDto,
  CreateFreightTableDto,
  CreateLoadDto,
  CreateOccurrenceDto,
  CreatePodDto,
  CreateReverseDto,
  CreateRouteDto,
  CreateTripDto,
  CreateVehicleDto,
  InspectReverseDto,
  LogisticsListQueryDto,
  PlanLoadDto,
  RecordEventDto,
  ResolveOccurrenceDto,
  UnavailabilityDto,
  UpdateCarrierDto,
  UpdateDriverDto,
  UpdateVehicleDto,
} from './dto/logistics.dto';
import { LogisticsMastersService } from './logistics-masters.service';
import { LogisticsOperationsService } from './logistics-operations.service';

@ApiTags('logistics')
@ApiCookieAuth()
@RequireModule('LOGISTICS')
@Controller()
export class LogisticsController {
  constructor(
    private readonly masters: LogisticsMastersService,
    private readonly ops: LogisticsOperationsService,
  ) {}

  @Get('logistics/dashboard')
  @RequirePermissions(PERMISSIONS.LOGISTICS_DASHBOARD_READ)
  dashboard(@CurrentUser() u: AuthContext) {
    return this.masters.dashboard(u);
  }

  @Get('carriers')
  @RequirePermissions(PERMISSIONS.CARRIERS_READ)
  listCarriers(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.masters.listCarriers(u, q);
  }

  @Get('carriers/:id')
  @RequirePermissions(PERMISSIONS.CARRIERS_READ)
  getCarrier(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.masters.getCarrier(u, id);
  }

  @Post('carriers')
  @RequirePermissions(PERMISSIONS.CARRIERS_MANAGE)
  createCarrier(@CurrentUser() u: AuthContext, @Body() dto: CreateCarrierDto, @Req() req: { id?: string }) {
    return this.masters.createCarrier(u, dto, req.id);
  }

  @Patch('carriers/:id')
  @RequirePermissions(PERMISSIONS.CARRIERS_MANAGE)
  updateCarrier(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCarrierDto,
    @Req() req: { id?: string },
  ) {
    return this.masters.updateCarrier(u, id, dto, req.id);
  }

  @Post('carriers/:id/services')
  @RequirePermissions(PERMISSIONS.CARRIERS_MANAGE)
  addService(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CarrierServiceDto,
  ) {
    return this.masters.addCarrierService(u, id, dto);
  }

  @Post('carriers/:id/regions')
  @RequirePermissions(PERMISSIONS.CARRIERS_MANAGE)
  addRegion(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CarrierRegionDto,
  ) {
    return this.masters.addCarrierRegion(u, id, dto);
  }

  @Get('vehicles')
  @RequirePermissions(PERMISSIONS.FLEET_READ)
  listVehicles(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.masters.listVehicles(u, q);
  }

  @Post('vehicles')
  @RequirePermissions(PERMISSIONS.FLEET_MANAGE)
  createVehicle(@CurrentUser() u: AuthContext, @Body() dto: CreateVehicleDto, @Req() req: { id?: string }) {
    return this.masters.createVehicle(u, dto, req.id);
  }

  @Patch('vehicles/:id')
  @RequirePermissions(PERMISSIONS.FLEET_MANAGE)
  updateVehicle(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVehicleDto,
    @Req() req: { id?: string },
  ) {
    return this.masters.updateVehicle(u, id, dto, req.id);
  }

  @Post('vehicles/:id/unavailability')
  @RequirePermissions(PERMISSIONS.FLEET_MANAGE)
  vehicleUnavail(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UnavailabilityDto,
  ) {
    return this.masters.addVehicleUnavailability(u, id, dto);
  }

  @Get('drivers')
  @RequirePermissions(PERMISSIONS.DRIVERS_READ)
  listDrivers(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.masters.listDrivers(u, q);
  }

  @Post('drivers')
  @RequirePermissions(PERMISSIONS.DRIVERS_MANAGE)
  createDriver(@CurrentUser() u: AuthContext, @Body() dto: CreateDriverDto, @Req() req: { id?: string }) {
    return this.masters.createDriver(u, dto, req.id);
  }

  @Patch('drivers/:id')
  @RequirePermissions(PERMISSIONS.DRIVERS_MANAGE)
  updateDriver(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDriverDto,
    @Req() req: { id?: string },
  ) {
    return this.masters.updateDriver(u, id, dto, req.id);
  }

  @Post('drivers/:id/unavailability')
  @RequirePermissions(PERMISSIONS.DRIVERS_MANAGE)
  driverUnavail(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UnavailabilityDto,
  ) {
    return this.masters.addDriverUnavailability(u, id, dto);
  }

  @Get('freight-tables')
  @RequirePermissions(PERMISSIONS.FREIGHT_TABLES_READ)
  listFreightTables(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.masters.listFreightTables(u, q);
  }

  @Post('freight-tables')
  @RequirePermissions(PERMISSIONS.FREIGHT_TABLES_MANAGE)
  createFreightTable(
    @CurrentUser() u: AuthContext,
    @Body() dto: CreateFreightTableDto,
    @Req() req: { id?: string },
  ) {
    return this.masters.createFreightTable(u, dto, req.id);
  }

  @Post('freight-tables/:id/activate')
  @RequirePermissions(PERMISSIONS.FREIGHT_TABLES_MANAGE)
  activateFreightTable(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: { id?: string },
  ) {
    return this.masters.activateFreightTable(u, id, req.id);
  }

  @Get('freight-quotes')
  @RequirePermissions(PERMISSIONS.FREIGHT_QUOTES_READ)
  listQuotes(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.masters.listFreightQuotes(u, q);
  }

  @Post('freight-quotes')
  @RequirePermissions(PERMISSIONS.FREIGHT_QUOTES_MANAGE)
  createQuote(@CurrentUser() u: AuthContext, @Body() dto: CreateFreightQuoteDto, @Req() req: { id?: string }) {
    return this.masters.createFreightQuote(u, dto, req.id);
  }

  @Post('freight-quotes/:id/options/:optionId/select')
  @RequirePermissions(PERMISSIONS.FREIGHT_QUOTES_MANAGE)
  selectOption(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('optionId', ParseUUIDPipe) optionId: string,
    @Req() req: { id?: string },
  ) {
    return this.masters.selectFreightQuoteOption(u, id, optionId, req.id);
  }

  @Get('logistics-routes')
  @RequirePermissions(PERMISSIONS.ROUTES_READ)
  listRoutes(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.masters.listRoutes(u, q);
  }

  @Post('logistics-routes')
  @RequirePermissions(PERMISSIONS.ROUTES_MANAGE)
  createRoute(@CurrentUser() u: AuthContext, @Body() dto: CreateRouteDto, @Req() req: { id?: string }) {
    return this.masters.createRoute(u, dto, req.id);
  }

  @Get('loads')
  @RequirePermissions(PERMISSIONS.LOADS_READ)
  listLoads(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.ops.listLoads(u, q);
  }

  @Get('loads/:id')
  @RequirePermissions(PERMISSIONS.LOADS_READ)
  getLoad(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.ops.getLoad(u, id);
  }

  @Post('loads')
  @RequirePermissions(PERMISSIONS.LOADS_CREATE)
  createLoad(@CurrentUser() u: AuthContext, @Body() dto: CreateLoadDto, @Req() req: { id?: string }) {
    return this.ops.createLoad(u, dto, req.id);
  }

  @Post('loads/:id/plan')
  @RequirePermissions(PERMISSIONS.LOADS_PLAN)
  planLoad(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PlanLoadDto,
    @Req() req: { id?: string },
  ) {
    return this.ops.planLoad(u, id, dto, req.id);
  }

  @Post('loads/:id/release')
  @RequirePermissions(PERMISSIONS.LOADS_RELEASE)
  releaseLoad(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.ops.releaseLoad(u, id, req.id);
  }

  @Post('loads/:id/start-transit')
  @RequirePermissions(PERMISSIONS.LOADS_EXECUTE)
  startTransit(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.ops.startTransit(u, id, req.id);
  }

  @Post('loads/:id/complete')
  @RequirePermissions(PERMISSIONS.LOADS_COMPLETE)
  completeLoad(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.ops.completeLoad(u, id, req.id);
  }

  @Post('loads/:id/cancel')
  @RequirePermissions(PERMISSIONS.LOADS_CANCEL)
  cancelLoad(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.ops.cancelLoad(u, id, req.id);
  }

  @Get('trips')
  @RequirePermissions(PERMISSIONS.TRIPS_READ)
  listTrips(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.ops.listTrips(u, q);
  }

  @Post('trips')
  @RequirePermissions(PERMISSIONS.TRIPS_MANAGE)
  createTrip(@CurrentUser() u: AuthContext, @Body() dto: CreateTripDto, @Req() req: { id?: string }) {
    return this.ops.createTrip(u, dto, req.id);
  }

  @Post('trips/:id/start')
  @RequirePermissions(PERMISSIONS.TRIPS_MANAGE)
  startTrip(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.ops.startTrip(u, id, req.id);
  }

  @Post('trips/:id/complete')
  @RequirePermissions(PERMISSIONS.TRIPS_MANAGE)
  completeTrip(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.ops.completeTrip(u, id, req.id);
  }

  @Get('logistics-events')
  @RequirePermissions(PERMISSIONS.LOGISTICS_EVENTS_READ)
  listEvents(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto & { loadId?: string }) {
    return this.ops.listEvents(u, q);
  }

  @Post('logistics-events')
  @RequirePermissions(PERMISSIONS.LOGISTICS_EVENTS_RECORD)
  recordEvent(@CurrentUser() u: AuthContext, @Body() dto: RecordEventDto, @Req() req: { id?: string }) {
    return this.ops.recordEvent(u, dto, req.id);
  }

  @Get('occurrences')
  @RequirePermissions(PERMISSIONS.OCCURRENCES_READ)
  listOccurrences(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.ops.listOccurrences(u, q);
  }

  @Post('occurrences')
  @RequirePermissions(PERMISSIONS.OCCURRENCES_MANAGE)
  createOccurrence(
    @CurrentUser() u: AuthContext,
    @Body() dto: CreateOccurrenceDto,
    @Req() req: { id?: string },
  ) {
    return this.ops.createOccurrence(u, dto, req.id);
  }

  @Post('occurrences/:id/resolve')
  @RequirePermissions(PERMISSIONS.OCCURRENCES_MANAGE)
  resolveOccurrence(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveOccurrenceDto,
    @Req() req: { id?: string },
  ) {
    return this.ops.resolveOccurrence(u, id, dto, req.id);
  }

  @Get('proofs-of-delivery')
  @RequirePermissions(PERMISSIONS.DELIVERIES_READ)
  listPods(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.ops.listPods(u, q);
  }

  @Post('proofs-of-delivery')
  @RequirePermissions(PERMISSIONS.DELIVERIES_CONFIRM)
  createPod(@CurrentUser() u: AuthContext, @Body() dto: CreatePodDto, @Req() req: { id?: string }) {
    return this.ops.createPod(u, dto, req.id);
  }

  @Get('reverse-logistics')
  @RequirePermissions(PERMISSIONS.REVERSE_LOGISTICS_READ)
  listReverse(@CurrentUser() u: AuthContext, @Query() q: LogisticsListQueryDto) {
    return this.ops.listReverse(u, q);
  }

  @Get('reverse-logistics/:id')
  @RequirePermissions(PERMISSIONS.REVERSE_LOGISTICS_READ)
  getReverse(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.ops.getReverse(u, id);
  }

  @Post('reverse-logistics')
  @RequirePermissions(PERMISSIONS.REVERSE_LOGISTICS_MANAGE)
  createReverse(@CurrentUser() u: AuthContext, @Body() dto: CreateReverseDto, @Req() req: { id?: string }) {
    return this.ops.createReverse(u, dto, req.id);
  }

  @Post('reverse-logistics/:id/submit')
  @RequirePermissions(PERMISSIONS.REVERSE_LOGISTICS_MANAGE)
  submitReverse(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.ops.submitReverse(u, id, req.id);
  }

  @Post('reverse-logistics/:id/approve')
  @RequirePermissions(PERMISSIONS.REVERSE_LOGISTICS_APPROVE)
  approveReverse(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.ops.approveReverse(u, id, req.id);
  }

  @Post('reverse-logistics/:id/receive')
  @RequirePermissions(PERMISSIONS.REVERSE_LOGISTICS_MANAGE)
  receiveReverse(@CurrentUser() u: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: { id?: string }) {
    return this.ops.receiveReverse(u, id, req.id);
  }

  @Post('reverse-logistics/:id/inspect-close')
  @RequirePermissions(PERMISSIONS.REVERSE_LOGISTICS_MANAGE)
  inspectClose(
    @CurrentUser() u: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InspectReverseDto,
    @Req() req: { id?: string },
  ) {
    return this.ops.inspectAndCloseReverse(u, id, dto, req.id);
  }
}
