import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { CreateSalesOrderDto, TransitionSalesOrderDto } from './dto/sales-order.dto';
import { SalesOrdersService } from './sales-orders.service';

@ApiTags('sales-orders')
@ApiCookieAuth()
@RequireModule('COMMERCIAL')
@Controller('sales-orders')
export class SalesOrdersController {
  constructor(private readonly service: SalesOrdersService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.SALES_ORDERS_CREATE)
  create(
    @CurrentUser() user: AuthContext,
    @Body() dto: CreateSalesOrderDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.create(user, dto, req.id);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.SALES_ORDERS_READ)
  list(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.service.list(user, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.SALES_ORDERS_READ)
  get(@CurrentUser() user: AuthContext, @Param('id') id: string) {
    return this.service.get(user, id);
  }

  @Post(':id/submit')
  @RequirePermissions(PERMISSIONS.SALES_ORDERS_UPDATE)
  submit(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionSalesOrderDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.transition(user, id, 'PENDING_APPROVAL', dto.reason, req.id);
  }

  @Post(':id/approve')
  @RequirePermissions(PERMISSIONS.SALES_ORDERS_APPROVE)
  approve(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionSalesOrderDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.transition(user, id, 'APPROVED', dto.reason, req.id);
  }

  @Post(':id/confirm')
  @RequirePermissions(PERMISSIONS.SALES_ORDERS_CONFIRM)
  confirm(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionSalesOrderDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.transition(user, id, 'CONFIRMED', dto.reason, req.id);
  }

  @Post(':id/cancel')
  @RequirePermissions(PERMISSIONS.SALES_ORDERS_CANCEL)
  cancel(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionSalesOrderDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.transition(user, id, 'CANCELLED', dto.reason, req.id);
  }
}
