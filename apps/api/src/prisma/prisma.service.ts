import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  async cleanDatabase() {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('cleanDatabase is forbidden in production');
    }
    const tables = [
      'outbox_events',
      'stored_files',
      'settings',
      'audit_logs',
      'access_logs',
      'sessions',
      'user_roles',
      'role_permissions',
      'roles',
      'permissions',
      'branch_memberships',
      'company_memberships',
      'organization_memberships',
      'branches',
      'companies',
      'users',
      'organizations',
    ];
    await this.$executeRawUnsafe(`TRUNCATE TABLE ${tables.join(', ')} CASCADE`);
  }
}
