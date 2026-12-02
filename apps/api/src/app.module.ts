import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import configuration from './config/configuration';
import { validateEnv } from './config/env.validation';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter';
import { RequestIdInterceptor } from './common/interceptors/request-id.interceptor';
import { CsrfGuard } from './common/guards/csrf.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { ModuleEntitlementGuard } from './common/guards/module-entitlement.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { PlatformAdminGuard } from './common/guards/platform-admin.guard';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { CompaniesModule } from './modules/companies/companies.module';
import { BranchesModule } from './modules/branches/branches.module';
import { UsersModule } from './modules/users/users.module';
import { RolesModule } from './modules/roles/roles.module';
import { SettingsModule } from './modules/settings/settings.module';
import { AuditModule } from './modules/audit/audit.module';
import { FilesModule } from './modules/files/files.module';
import { HealthModule } from './modules/health/health.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { OutboxModule } from './modules/outbox/outbox.module';
import { CommercialSharedModule } from './common/commercial/commercial.module';
import { PartnersModule } from './modules/partners/partners.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { PriceListsModule } from './modules/price-lists/price-lists.module';
import { PaymentTermsModule } from './modules/payment-terms/payment-terms.module';
import { QuotationsModule } from './modules/quotations/quotations.module';
import { SalesOrdersModule } from './modules/sales-orders/sales-orders.module';
import { InventorySharedModule } from './common/inventory/inventory-shared.module';
import { WarehousesModule } from './modules/warehouses/warehouses.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { FulfillmentModule } from './modules/fulfillment/fulfillment.module';
import { FinanceModule } from './modules/finance/finance.module';
import { ProductionModule } from './modules/production/production.module';
import { LogisticsModule } from './modules/logistics/logistics.module';
import { CrmModule } from './modules/crm/crm.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { ContractsModule } from './modules/contracts/contracts.module';
import { HrModule } from './modules/hr/hr.module';
import { WorkflowModule } from './modules/workflow/workflow.module';
import { AccountingModule } from './modules/accounting/accounting.module';
import { FiscalModule } from './modules/fiscal/fiscal.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { ControlPlaneModule } from './modules/control-plane/control-plane.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate: validateEnv,
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL || 'info',
        transport:
          process.env.LOG_FORMAT === 'pretty'
            ? { target: 'pino-pretty', options: { singleLine: true, colorize: true } }
            : undefined,
        genReqId: (req) =>
          (typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id']) ||
          `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        customProps: (req) => ({ requestId: (req as { id?: string }).id }),
        serializers: {
          req: (req) => ({ method: req.method, url: req.url }),
          res: (res) => ({ statusCode: res.statusCode }),
        },
      },
    }),
    ThrottlerModule.forRoot([
      { ttl: 60_000, limit: process.env.NODE_ENV === 'production' ? 120 : 1200 },
    ]),
    PrismaModule,
    OutboxModule,
    AuditModule,
    AuthModule,
    OrganizationsModule,
    CompaniesModule,
    BranchesModule,
    UsersModule,
    RolesModule,
    SettingsModule,
    FilesModule,
    HealthModule,
    DashboardModule,
    CommercialSharedModule,
    PartnersModule,
    CatalogModule,
    PriceListsModule,
    PaymentTermsModule,
    QuotationsModule,
    SalesOrdersModule,
    InventorySharedModule,
    WarehousesModule,
    InventoryModule,
    PurchasingModule,
    FulfillmentModule,
    FinanceModule,
    ProductionModule,
    LogisticsModule,
    CrmModule,
    ProjectsModule,
    ContractsModule,
    HrModule,
    WorkflowModule,
    AccountingModule,
    FiscalModule,
    IntegrationsModule,
    AnalyticsModule,
    ControlPlaneModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: RequestIdInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PlatformAdminGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: ModuleEntitlementGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule {}
