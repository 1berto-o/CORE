import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { CreateRoleDto, UpdateRoleDto } from './dto/role.dto';
import { RolesService } from './roles.service';

@ApiTags('roles')
@ApiCookieAuth()
@Controller('roles')
export class RolesController {
  constructor(private readonly service: RolesService) {}

  @Get('permissions')
  @RequirePermissions(PERMISSIONS.ROLES_READ)
  listPermissions() {
    return this.service.listPermissions();
  }

  @Get()
  @RequirePermissions(PERMISSIONS.ROLES_READ)
  list(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.service.list(user, query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  create(@CurrentUser() user: AuthContext, @Body() dto: CreateRoleDto, @Req() req: Request & { id?: string }) {
    return this.service.create(user, dto, req.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  update(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateRoleDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.update(user, id, dto, req.id);
  }
}
