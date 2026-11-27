import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { CreateOrganizationDto, UpdateOrganizationDto } from './dto/organization.dto';
import { OrganizationsService } from './organizations.service';

@ApiTags('organizations')
@ApiCookieAuth()
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly service: OrganizationsService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.ORGANIZATIONS_CREATE)
  create(
    @CurrentUser() user: AuthContext,
    @Body() dto: CreateOrganizationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.create(user, dto, req.id);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.ORGANIZATIONS_READ)
  list(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.service.list(user, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.ORGANIZATIONS_READ)
  get(@CurrentUser() user: AuthContext, @Param('id') id: string) {
    return this.service.get(user, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.ORGANIZATIONS_UPDATE)
  update(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateOrganizationDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.update(user, id, dto, req.id);
  }

  @Post(':id/activate')
  @RequirePermissions(PERMISSIONS.ORGANIZATIONS_DISABLE)
  activate(@CurrentUser() user: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.setStatus(user, id, 'ACTIVE', req.id);
  }

  @Post(':id/deactivate')
  @RequirePermissions(PERMISSIONS.ORGANIZATIONS_DISABLE)
  deactivate(@CurrentUser() user: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.setStatus(user, id, 'INACTIVE', req.id);
  }
}
