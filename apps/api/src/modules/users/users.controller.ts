import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { AssignRoleDto, CreateUserDto, UpdateUserDto } from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiCookieAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly service: UsersService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.USERS_CREATE)
  create(@CurrentUser() user: AuthContext, @Body() dto: CreateUserDto, @Req() req: Request & { id?: string }) {
    return this.service.create(user, dto, req.id);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.USERS_READ)
  list(@CurrentUser() user: AuthContext, @Query() query: PaginationQueryDto) {
    return this.service.list(user, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.USERS_READ)
  get(@CurrentUser() user: AuthContext, @Param('id') id: string) {
    return this.service.get(user, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.USERS_UPDATE)
  update(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.update(user, id, dto, req.id);
  }

  @Post(':id/disable')
  @RequirePermissions(PERMISSIONS.USERS_DISABLE)
  disable(@CurrentUser() user: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.disable(user, id, req.id);
  }

  @Post(':id/roles')
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  assignRole(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: AssignRoleDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.assignRole(user, id, dto, req.id);
  }
}
