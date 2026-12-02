import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { AuthContext } from '../auth/auth.types';
import { CompletePickDto, CreatePickListDto, CreateShipmentDto } from './dto/fulfillment.dto';
import { FulfillmentService } from './fulfillment.service';

@ApiTags('fulfillment')
@ApiCookieAuth()
@RequireModule('PURCHASING')
@Controller()
export class FulfillmentController {
  constructor(private readonly service: FulfillmentService) {}

  @Get('fulfillment/open-orders') @RequirePermissions(PERMISSIONS.PICKING_READ)
  openOrders(@CurrentUser() u: AuthContext) { return this.service.listOpenOrders(u); }

  @Get('pick-lists') @RequirePermissions(PERMISSIONS.PICKING_READ)
  listPicks(@CurrentUser() u: AuthContext) { return this.service.listPicks(u); }
  @Get('pick-lists/:id') @RequirePermissions(PERMISSIONS.PICKING_READ)
  getPick(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getPick(u, id); }
  @Post('pick-lists') @RequirePermissions(PERMISSIONS.PICKING_CREATE)
  createPick(@CurrentUser() u: AuthContext, @Body() dto: CreatePickListDto, @Req() req: Request & { id?: string }) {
    return this.service.createPickList(u, dto, req.id);
  }
  @Post('pick-lists/:id/complete') @RequirePermissions(PERMISSIONS.PICKING_COMPLETE)
  completePick(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: CompletePickDto, @Req() req: Request & { id?: string }) {
    return this.service.completePick(u, id, dto, req.id);
  }

  @Get('shipments') @RequirePermissions(PERMISSIONS.SHIPMENTS_READ)
  listShipments(@CurrentUser() u: AuthContext) { return this.service.listShipments(u); }
  @Get('shipments/:id') @RequirePermissions(PERMISSIONS.SHIPMENTS_READ)
  getShipment(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getShipment(u, id); }
  @Post('shipments') @RequirePermissions(PERMISSIONS.SHIPMENTS_CREATE)
  createShipment(@CurrentUser() u: AuthContext, @Body() dto: CreateShipmentDto, @Req() req: Request & { id?: string }) {
    return this.service.createShipment(u, dto, req.id);
  }
  @Post('shipments/:id/confirm') @RequirePermissions(PERMISSIONS.SHIPMENTS_CONFIRM)
  confirmShipment(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.confirmShipment(u, id, req.id);
  }
}
