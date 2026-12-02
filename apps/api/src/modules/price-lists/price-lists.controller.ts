import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { CreatePriceListDto, UpdatePriceListDto } from './dto/price-list.dto';
import { PriceListsService } from './price-lists.service';

@ApiTags('price-lists')
@ApiCookieAuth()
@RequireModule('COMMERCIAL')
@Controller('price-lists')
export class PriceListsController {
  constructor(private readonly service: PriceListsService) {}
  @Post() @RequirePermissions(PERMISSIONS.PRICE_LISTS_MANAGE)
  create(@CurrentUser() u: AuthContext, @Body() dto: CreatePriceListDto, @Req() req: Request & {id?:string}) { return this.service.create(u, dto, req.id); }
  @Get() @RequirePermissions(PERMISSIONS.PRICE_LISTS_READ)
  list(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto) { return this.service.list(u, q); }
  @Get(':id') @RequirePermissions(PERMISSIONS.PRICE_LISTS_READ)
  get(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.get(u, id); }
  @Patch(':id') @RequirePermissions(PERMISSIONS.PRICE_LISTS_MANAGE)
  update(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: UpdatePriceListDto, @Req() req: Request & {id?:string}) { return this.service.update(u, id, dto, req.id); }
}
