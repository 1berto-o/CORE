import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { CreatePaymentTermDto } from './dto/payment-term.dto';
import { PaymentTermsService } from './payment-terms.service';

@ApiTags('payment-terms')
@ApiCookieAuth()
@RequireModule('COMMERCIAL')
@Controller('payment-terms')
export class PaymentTermsController {
  constructor(private readonly service: PaymentTermsService) {}
  @Post() @RequirePermissions(PERMISSIONS.PAYMENT_TERMS_MANAGE)
  create(@CurrentUser() u: AuthContext, @Body() dto: CreatePaymentTermDto, @Req() req: Request & {id?:string}) { return this.service.create(u, dto, req.id); }
  @Get() @RequirePermissions(PERMISSIONS.PAYMENT_TERMS_READ)
  list(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto) { return this.service.list(u, q); }
  @Get(':id') @RequirePermissions(PERMISSIONS.PAYMENT_TERMS_READ)
  get(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.get(u, id); }
  @Post(':id/deactivate') @RequirePermissions(PERMISSIONS.PAYMENT_TERMS_MANAGE)
  deactivate(@CurrentUser() u: AuthContext, @Param('id') id: string, @Req() req: Request & {id?:string}) { return this.service.setStatus(u, id, 'INACTIVE', req.id); }
}
