import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import {
  AdjustStockDto, CreateInventoryCountDto, CreateTransferDto, SubmitCountsDto,
} from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

@ApiTags('inventory')
@ApiCookieAuth()
@RequireModule('INVENTORY')
@Controller()
export class InventoryController {
  constructor(private readonly service: InventoryService) {}

  @Get('inventory/dashboard') @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  dashboard(@CurrentUser() u: AuthContext) { return this.service.dashboard(u); }

  @Get('inventory/balances') @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  balances(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto & { warehouseId?: string }) {
    return this.service.listBalances(u, q);
  }

  @Get('stock-movements') @RequirePermissions(PERMISSIONS.STOCK_MOVEMENTS_READ)
  movements(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto) {
    return this.service.listMovements(u, q);
  }

  @Get('stock-reservations') @RequirePermissions(PERMISSIONS.STOCK_RESERVATIONS_READ)
  reservations(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto) {
    return this.service.listReservations(u, q);
  }

  @Post('inventory/adjustments') @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  adjust(@CurrentUser() u: AuthContext, @Body() dto: AdjustStockDto, @Req() req: Request & { id?: string }) {
    return this.service.adjust(u, dto, req.id);
  }

  @Get('stock-transfers') @RequirePermissions(PERMISSIONS.STOCK_TRANSFERS_READ)
  listTransfers(@CurrentUser() u: AuthContext) { return this.service.listTransfers(u); }

  @Get('stock-transfers/:id') @RequirePermissions(PERMISSIONS.STOCK_TRANSFERS_READ)
  getTransfer(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getTransfer(u, id); }

  @Post('stock-transfers') @RequirePermissions(PERMISSIONS.STOCK_TRANSFERS_CREATE)
  createTransfer(@CurrentUser() u: AuthContext, @Body() dto: CreateTransferDto, @Req() req: Request & { id?: string }) {
    return this.service.createTransfer(u, dto, req.id);
  }

  @Post('stock-transfers/:id/submit') @RequirePermissions(PERMISSIONS.STOCK_TRANSFERS_CREATE)
  submitTransfer(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionTransfer(u, id, 'PENDING_APPROVAL', req.id);
  }

  @Post('stock-transfers/:id/approve') @RequirePermissions(PERMISSIONS.STOCK_TRANSFERS_APPROVE)
  approveTransfer(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionTransfer(u, id, 'APPROVED', req.id);
  }

  @Post('stock-transfers/:id/dispatch') @RequirePermissions(PERMISSIONS.STOCK_TRANSFERS_DISPATCH)
  dispatchTransfer(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionTransfer(u, id, 'IN_TRANSIT', req.id);
  }

  @Post('stock-transfers/:id/receive') @RequirePermissions(PERMISSIONS.STOCK_TRANSFERS_RECEIVE)
  receiveTransfer(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionTransfer(u, id, 'RECEIVED', req.id);
  }

  @Post('stock-transfers/:id/cancel') @RequirePermissions(PERMISSIONS.STOCK_TRANSFERS_CANCEL)
  cancelTransfer(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionTransfer(u, id, 'CANCELLED', req.id);
  }

  @Get('inventory-counts') @RequirePermissions(PERMISSIONS.INVENTORY_COUNTS_READ)
  listCounts(@CurrentUser() u: AuthContext) { return this.service.listCounts(u); }

  @Get('inventory-counts/:id') @RequirePermissions(PERMISSIONS.INVENTORY_COUNTS_READ)
  getCount(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getCount(u, id); }

  @Post('inventory-counts') @RequirePermissions(PERMISSIONS.INVENTORY_COUNTS_CREATE)
  createCount(@CurrentUser() u: AuthContext, @Body() dto: CreateInventoryCountDto, @Req() req: Request & { id?: string }) {
    return this.service.createCount(u, dto, req.id);
  }

  @Post('inventory-counts/:id/count') @RequirePermissions(PERMISSIONS.INVENTORY_COUNTS_COUNT)
  submitCounts(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: SubmitCountsDto, @Req() req: Request & { id?: string }) {
    return this.service.submitCounts(u, id, dto, req.id);
  }

  @Post('inventory-counts/:id/submit') @RequirePermissions(PERMISSIONS.INVENTORY_COUNTS_COUNT)
  submitCount(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionCount(u, id, 'PENDING_APPROVAL', req.id);
  }

  @Post('inventory-counts/:id/approve') @RequirePermissions(PERMISSIONS.INVENTORY_COUNTS_APPROVE)
  approveCount(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionCount(u, id, 'APPROVED', req.id);
  }
}
