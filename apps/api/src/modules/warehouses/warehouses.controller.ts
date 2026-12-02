import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { AuthContext } from '../auth/auth.types';
import { CreateLocationDto, CreateWarehouseDto, UpdateLocationDto, UpdateWarehouseDto } from './dto/warehouse.dto';
import { WarehousesService } from './warehouses.service';

@ApiTags('warehouses')
@ApiCookieAuth()
@RequireModule('INVENTORY')
@Controller('warehouses')
export class WarehousesController {
  constructor(private readonly service: WarehousesService) {}

  @Get() @RequirePermissions(PERMISSIONS.WAREHOUSES_READ)
  list(@CurrentUser() u: AuthContext) { return this.service.list(u); }

  @Get(':id') @RequirePermissions(PERMISSIONS.WAREHOUSES_READ)
  get(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.get(u, id); }

  @Post() @RequirePermissions(PERMISSIONS.WAREHOUSES_CREATE)
  create(@CurrentUser() u: AuthContext, @Body() dto: CreateWarehouseDto, @Req() req: Request & { id?: string }) {
    return this.service.create(u, dto, req.id);
  }

  @Patch(':id') @RequirePermissions(PERMISSIONS.WAREHOUSES_UPDATE)
  update(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: UpdateWarehouseDto, @Req() req: Request & { id?: string }) {
    return this.service.update(u, id, dto, req.id);
  }

  @Post(':id/locations') @RequirePermissions(PERMISSIONS.WAREHOUSE_LOCATIONS_MANAGE)
  createLoc(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: CreateLocationDto, @Req() req: Request & { id?: string }) {
    return this.service.createLocation(u, id, dto, req.id);
  }

  @Patch(':id/locations/:locationId') @RequirePermissions(PERMISSIONS.WAREHOUSE_LOCATIONS_MANAGE)
  updateLoc(@CurrentUser() u: AuthContext, @Param('id') id: string, @Param('locationId') locationId: string, @Body() dto: UpdateLocationDto, @Req() req: Request & { id?: string }) {
    return this.service.updateLocation(u, id, locationId, dto, req.id);
  }
}
