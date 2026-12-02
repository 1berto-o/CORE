import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { PaginationQueryDto, PartnersQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { CreatePartnerDto, UpdatePartnerDto } from './dto/partner.dto';
import { PartnersService } from './partners.service';

@ApiTags('partners')
@ApiCookieAuth()
@RequireModule('COMMERCIAL')
@Controller()
export class PartnersController {
  constructor(private readonly service: PartnersService) {}

  @Post('partners')
  @RequirePermissions(PERMISSIONS.PARTNERS_CREATE)
  create(@CurrentUser() user: AuthContext, @Body() dto: CreatePartnerDto, @Req() req: Request & { id?: string }) {
    return this.service.create(user, dto, req.id);
  }

  @Get('partners')
  @RequirePermissions(PERMISSIONS.PARTNERS_READ)
  list(@CurrentUser() user: AuthContext, @Query() query: PartnersQueryDto) {
    return this.service.list(user, query);
  }

  @Get('partners/:id')
  @RequirePermissions(PERMISSIONS.PARTNERS_READ)
  get(@CurrentUser() user: AuthContext, @Param('id') id: string) {
    return this.service.get(user, id);
  }

  @Patch('partners/:id')
  @RequirePermissions(PERMISSIONS.PARTNERS_UPDATE)
  update(@CurrentUser() user: AuthContext, @Param('id') id: string, @Body() dto: UpdatePartnerDto, @Req() req: Request & { id?: string }) {
    return this.service.update(user, id, dto, req.id);
  }

  @Post('partners/:id/disable')
  @RequirePermissions(PERMISSIONS.PARTNERS_DISABLE)
  disable(@CurrentUser() user: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.disable(user, id, req.id);
  }

  @Post('customers')
  @RequirePermissions(PERMISSIONS.CUSTOMERS_CREATE)
  createCustomer(@CurrentUser() user: AuthContext, @Body() dto: CreatePartnerDto, @Req() req: Request & { id?: string }) {
    return this.service.create(user, { ...dto, isCustomer: true }, req.id, 'customer');
  }

  @Get('customers')
  @RequirePermissions(PERMISSIONS.CUSTOMERS_READ)
  listCustomers(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.service.list(user, { ...query, role: 'customer' });
  }

  @Post('suppliers')
  @RequirePermissions(PERMISSIONS.SUPPLIERS_CREATE)
  createSupplier(@CurrentUser() user: AuthContext, @Body() dto: CreatePartnerDto, @Req() req: Request & { id?: string }) {
    return this.service.create(user, { ...dto, isSupplier: true }, req.id, 'supplier');
  }

  @Get('suppliers')
  @RequirePermissions(PERMISSIONS.SUPPLIERS_READ)
  listSuppliers(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.service.list(user, { ...query, role: 'supplier' });
  }
}
