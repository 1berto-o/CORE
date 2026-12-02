import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { SalesOrdersService } from '../sales-orders/sales-orders.service';
import { CreateQuotationDto, TransitionQuotationDto } from './dto/quotation.dto';
import { QuotationsService } from './quotations.service';

@ApiTags('quotations')
@ApiCookieAuth()
@RequireModule('COMMERCIAL')
@Controller('quotations')
export class QuotationsController {
  constructor(
    private readonly service: QuotationsService,
    private readonly salesOrders: SalesOrdersService,
  ) {}

  @Post()
  @RequirePermissions(PERMISSIONS.QUOTATIONS_CREATE)
  create(
    @CurrentUser() user: AuthContext,
    @Body() dto: CreateQuotationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.create(user, dto, req.id);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.QUOTATIONS_READ)
  list(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.service.list(user, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.QUOTATIONS_READ)
  get(@CurrentUser() user: AuthContext, @Param('id') id: string) {
    return this.service.get(user, id);
  }

  @Post(':id/submit')
  @RequirePermissions(PERMISSIONS.QUOTATIONS_UPDATE)
  submit(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionQuotationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.transition(user, id, 'PENDING_APPROVAL', dto.reason, req.id);
  }

  @Post(':id/approve')
  @RequirePermissions(PERMISSIONS.QUOTATIONS_APPROVE)
  approve(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionQuotationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.transition(user, id, 'APPROVED', dto.reason, req.id);
  }

  @Post(':id/reject')
  @RequirePermissions(PERMISSIONS.QUOTATIONS_REJECT)
  reject(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionQuotationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.transition(user, id, 'REJECTED', dto.reason, req.id);
  }

  @Post(':id/cancel')
  @RequirePermissions(PERMISSIONS.QUOTATIONS_CANCEL)
  cancel(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionQuotationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.transition(user, id, 'CANCELLED', dto.reason, req.id);
  }

  @Post(':id/convert')
  @RequirePermissions(PERMISSIONS.QUOTATIONS_CONVERT)
  convert(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: TransitionQuotationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.salesOrders.convertFromQuotation(user, id, dto.reason, req.id);
  }
}
