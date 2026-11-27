import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { BranchesQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import { BranchesService } from './branches.service';
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';

@ApiTags('branches')
@ApiCookieAuth()
@Controller('branches')
export class BranchesController {
  constructor(private readonly service: BranchesService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.BRANCHES_CREATE)
  create(@CurrentUser() user: AuthContext, @Body() dto: CreateBranchDto, @Req() req: Request & { id?: string }) {
    return this.service.create(user, dto, req.id);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.BRANCHES_READ)
  list(@CurrentUser() user: AuthContext, @Query() query: BranchesQueryDto) {
    return this.service.list(user, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.BRANCHES_READ)
  get(@CurrentUser() user: AuthContext, @Param('id') id: string) {
    return this.service.get(user, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.BRANCHES_UPDATE)
  update(
    @CurrentUser() user: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateBranchDto,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.update(user, id, dto, req.id);
  }

  @Post(':id/activate')
  @RequirePermissions(PERMISSIONS.BRANCHES_DISABLE)
  activate(@CurrentUser() user: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.setStatus(user, id, 'ACTIVE', req.id);
  }

  @Post(':id/deactivate')
  @RequirePermissions(PERMISSIONS.BRANCHES_DISABLE)
  deactivate(@CurrentUser() user: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.setStatus(user, id, 'INACTIVE', req.id);
  }
}
