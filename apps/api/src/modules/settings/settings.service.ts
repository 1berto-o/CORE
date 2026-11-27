import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { UpsertSettingDto } from './dto/settings.dto';

const DEFAULTS = {
  timezone: 'America/Sao_Paulo',
  locale: 'pt-BR',
  currency: 'BRL',
  dateFormat: 'dd/MM/yyyy',
  numberFormat: 'pt-BR',
  theme: 'dark',
};

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(ctx: AuthContext) {
    const rows = await this.prisma.setting.findMany({
      where: {
        organizationId: ctx.organizationId,
        OR: [
          { scope: 'organization' },
          ...(ctx.companyId ? [{ scope: 'company', companyId: ctx.companyId }] : []),
          ...(ctx.branchId ? [{ scope: 'branch', branchId: ctx.branchId }] : []),
          { scope: 'user', userId: ctx.userId },
        ],
      },
    });
    return { defaults: DEFAULTS, settings: rows };
  }

  async upsert(ctx: AuthContext, dto: UpsertSettingDto, requestId?: string) {
    if (dto.scope === 'organization') {
      // ok
    } else if (dto.scope === 'company' && !dto.companyId) {
      throw new BadRequestException('companyId required for company scope');
    } else if (dto.scope === 'branch' && !dto.branchId) {
      throw new BadRequestException('branchId required for branch scope');
    }

    const data = {
      organizationId: ctx.organizationId,
      companyId: dto.scope === 'company' || dto.scope === 'branch' ? dto.companyId ?? ctx.companyId : null,
      branchId: dto.scope === 'branch' ? dto.branchId ?? ctx.branchId : null,
      userId: dto.scope === 'user' ? ctx.userId : null,
      scope: dto.scope,
      key: dto.key,
      value: dto.value as Prisma.InputJsonValue,
    };

    const existing = await this.prisma.setting.findFirst({
      where: {
        scope: dto.scope,
        organizationId: data.organizationId,
        companyId: data.companyId,
        branchId: data.branchId,
        userId: data.userId,
        key: dto.key,
      },
    });

    const saved = existing
      ? await this.prisma.setting.update({ where: { id: existing.id }, data: { value: data.value } })
      : await this.prisma.setting.create({ data });

    await this.audit.record({
      ctx,
      action: 'settings.upsert',
      resourceType: 'setting',
      resourceId: saved.id,
      changes: { after: { scope: dto.scope, key: dto.key } },
      requestId,
    });
    return saved;
  }
}
