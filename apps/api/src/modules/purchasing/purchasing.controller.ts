import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { AuthContext } from '../auth/auth.types';
import { CreateGoodsReceiptDto, CreatePurchaseOrderDto, CreatePurchaseRequestDto } from './dto/purchasing.dto';
import { PurchasingService } from './purchasing.service';

@ApiTags('purchasing')
@ApiCookieAuth()
@RequireModule('PURCHASING')
@Controller()
export class PurchasingController {
  constructor(private readonly service: PurchasingService) {}

  @Get('purchase-requests') @RequirePermissions(PERMISSIONS.PURCHASE_REQUESTS_READ)
  listRequests(@CurrentUser() u: AuthContext) { return this.service.listRequests(u); }
  @Get('purchase-requests/:id') @RequirePermissions(PERMISSIONS.PURCHASE_REQUESTS_READ)
  getRequest(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getRequest(u, id); }
  @Post('purchase-requests') @RequirePermissions(PERMISSIONS.PURCHASE_REQUESTS_CREATE)
  createRequest(@CurrentUser() u: AuthContext, @Body() dto: CreatePurchaseRequestDto, @Req() req: Request & { id?: string }) {
    return this.service.createRequest(u, dto, req.id);
  }

  @Get('purchase-orders') @RequirePermissions(PERMISSIONS.PURCHASE_ORDERS_READ)
  listOrders(@CurrentUser() u: AuthContext) { return this.service.listOrders(u); }
  @Get('purchase-orders/:id') @RequirePermissions(PERMISSIONS.PURCHASE_ORDERS_READ)
  getOrder(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getOrder(u, id); }
  @Post('purchase-orders') @RequirePermissions(PERMISSIONS.PURCHASE_ORDERS_CREATE)
  createOrder(@CurrentUser() u: AuthContext, @Body() dto: CreatePurchaseOrderDto, @Req() req: Request & { id?: string }) {
    return this.service.createOrder(u, dto, req.id);
  }
  @Post('purchase-orders/:id/submit') @RequirePermissions(PERMISSIONS.PURCHASE_ORDERS_UPDATE)
  submit(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionOrder(u, id, 'PENDING_APPROVAL', req.id);
  }
  @Post('purchase-orders/:id/approve') @RequirePermissions(PERMISSIONS.PURCHASE_ORDERS_APPROVE)
  approve(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionOrder(u, id, 'APPROVED', req.id);
  }
  @Post('purchase-orders/:id/send') @RequirePermissions(PERMISSIONS.PURCHASE_ORDERS_SEND)
  send(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionOrder(u, id, 'SENT', req.id);
  }
  @Post('purchase-orders/:id/cancel') @RequirePermissions(PERMISSIONS.PURCHASE_ORDERS_CANCEL)
  cancel(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.transitionOrder(u, id, 'CANCELLED', req.id);
  }

  @Get('goods-receipts') @RequirePermissions(PERMISSIONS.GOODS_RECEIPTS_READ)
  listReceipts(@CurrentUser() u: AuthContext) { return this.service.listReceipts(u); }
  @Get('goods-receipts/:id') @RequirePermissions(PERMISSIONS.GOODS_RECEIPTS_READ)
  getReceipt(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getReceipt(u, id); }
  @Post('goods-receipts') @RequirePermissions(PERMISSIONS.GOODS_RECEIPTS_CREATE)
  createReceipt(@CurrentUser() u: AuthContext, @Body() dto: CreateGoodsReceiptDto, @Req() req: Request & { id?: string }) {
    return this.service.createReceipt(u, dto, req.id);
  }
  @Post('goods-receipts/:id/confirm') @RequirePermissions(PERMISSIONS.GOODS_RECEIPTS_CONFIRM)
  confirmReceipt(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.confirmReceipt(u, id, req.id);
  }
}
