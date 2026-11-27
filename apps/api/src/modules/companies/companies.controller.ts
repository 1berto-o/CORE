import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { CompaniesService } from './companies.service';
import { CreateCompanyDto, UpdateCompanyDto } from './dto/company.dto';

@ApiTags('companies')
@ApiCookieAuth()
@Controller('companies')
export class CompaniesController {
  constructor(private readonly service: CompaniesService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.COMPANIES_CREATE)
  create(@CurrentUser() user: AuthContext, @Body() dto: CreateCompanyDto, @Req() req: Request & { id?: string }) {
    return this.service.create(user, dto, req.id);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.COMPANIES_READ)
  list(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.service.list(user, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.COMPANIES_READ)
  get(@CurrentUser() user: AuthContext, @Param('id') id: string) {
    return this.service.get(user, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.COMPANIES_UPDATE)
  update(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateCompanyDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.update(user, id, dto, req.id);
  }

  @Post(':id/activate')
  @RequirePermissions(PERMISSIONS.COMPANIES_DISABLE)
  activate(@CurrentUser() user: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.setStatus(user, id, 'ACTIVE', req.id);
  }

  @Post(':id/deactivate')
  @RequirePermissions(PERMISSIONS.COMPANIES_DISABLE)
  deactivate(@CurrentUser() user: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.setStatus(user, id, 'INACTIVE', req.id);
  }
}
