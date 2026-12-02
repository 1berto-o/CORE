import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { CatalogItemsQueryDto, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { CatalogService } from './catalog.service';
import { CreateCatalogItemDto, CreateCategoryDto, CreateUnitDto, UpdateCatalogItemDto, UpdateCategoryDto, UpdateUnitDto } from './dto/catalog.dto';

@ApiTags('catalog')
@ApiCookieAuth()
@RequireModule('COMMERCIAL')
@Controller()
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @Get('categories') @RequirePermissions(PERMISSIONS.CATEGORIES_MANAGE)
  listCategories(@CurrentUser() user: AuthContext) { return this.service.listCategories(user); }
  @Post('categories') @RequirePermissions(PERMISSIONS.CATEGORIES_MANAGE)
  createCategory(@CurrentUser() u: AuthContext, @Body() dto: CreateCategoryDto, @Req() req: Request & {id?:string}) { return this.service.createCategory(u, dto, req.id); }
  @Patch('categories/:id') @RequirePermissions(PERMISSIONS.CATEGORIES_MANAGE)
  updateCategory(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: UpdateCategoryDto, @Req() req: Request & {id?:string}) { return this.service.updateCategory(u, id, dto, req.id); }

  @Get('units') @RequirePermissions(PERMISSIONS.UNITS_MANAGE)
  listUnits(@CurrentUser() user: AuthContext) { return this.service.listUnits(user); }
  @Post('units') @RequirePermissions(PERMISSIONS.UNITS_MANAGE)
  createUnit(@CurrentUser() u: AuthContext, @Body() dto: CreateUnitDto, @Req() req: Request & {id?:string}) { return this.service.createUnit(u, dto, req.id); }
  @Patch('units/:id') @RequirePermissions(PERMISSIONS.UNITS_MANAGE)
  updateUnit(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: UpdateUnitDto, @Req() req: Request & {id?:string}) { return this.service.updateUnit(u, id, dto, req.id); }

  @Get('products') @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  listProducts(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto) { return this.service.listItems(u, { ...q, type: 'PRODUCT' }); }
  @Get('services') @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  listServices(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto) { return this.service.listItems(u, { ...q, type: 'SERVICE' }); }
  @Get('catalog-items') @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  listItems(@CurrentUser() u: AuthContext, @Query() q: CatalogItemsQueryDto) { return this.service.listItems(u, q); }
  @Get('catalog-items/:id') @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  getItem(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getItem(u, id); }
  @Post('catalog-items') @RequirePermissions(PERMISSIONS.PRODUCTS_CREATE)
  createItem(@CurrentUser() u: AuthContext, @Body() dto: CreateCatalogItemDto, @Req() req: Request & {id?:string}) { return this.service.createItem(u, dto, req.id); }
  @Patch('catalog-items/:id') @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  updateItem(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: UpdateCatalogItemDto, @Req() req: Request & {id?:string}) { return this.service.updateItem(u, id, dto, req.id); }
}
