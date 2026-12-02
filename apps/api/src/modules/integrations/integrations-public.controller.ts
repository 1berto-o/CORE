import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { buildPagination, normalizePagination, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { OAuthTokenRequestDto, ReceiveInboundEventDto } from './dto/integrations.dto';
import { buildExternalEventEnvelope, INTEGRATION_EVENT_CATALOG } from './event-catalog';
import { IntegrationAuthContext, IntegrationAuthGuard } from './integration-auth.guard';
import { RequireIntegrationScopes } from './integration-scopes.decorator';
import { IntegrationsService } from './integrations.service';
import { WebhookDispatchService } from './webhook-dispatch.service';

@ApiTags('Integrations Public API v1')
@Controller('integrations')
export class IntegrationsPublicController {
  constructor(
    private readonly integrations: IntegrationsService,
    private readonly webhooks: WebhookDispatchService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Post('oauth/token')
  @ApiOperation({
    summary: 'Emite token Bearer OAuth 2.0 Client Credentials para aplicação integrada',
  })
  issueToken(@Body() dto: OAuthTokenRequestDto) {
    return this.integrations.issueOAuthToken(dto);
  }

  @Public()
  @UseGuards(IntegrationAuthGuard)
  @Get('public/v1/whoami')
  @ApiBearerAuth('integration-bearer')
  @ApiSecurity('integration-client-id')
  @ApiSecurity('integration-client-secret')
  @ApiOperation({ summary: 'Identidade autenticada, organização e escopos efetivos da aplicação' })
  whoami(@Req() req: Request & { integrationAuth?: IntegrationAuthContext }) {
    return req.integrationAuth;
  }

  @Public()
  @UseGuards(IntegrationAuthGuard)
  @RequireIntegrationScopes('catalog:read')
  @Get('public/v1/events/catalog')
  @ApiBearerAuth('integration-bearer')
  @ApiSecurity('integration-client-id')
  @ApiSecurity('integration-client-secret')
  @ApiOperation({ summary: 'Lista contratos e versões de eventos disponíveis para integração' })
  getPublicEventCatalog() {
    return {
      version: 'v1',
      events: INTEGRATION_EVENT_CATALOG,
    };
  }

  @Public()
  @UseGuards(IntegrationAuthGuard)
  @RequireIntegrationScopes('events:read')
  @Get('public/v1/events')
  @ApiBearerAuth('integration-bearer')
  @ApiSecurity('integration-client-id')
  @ApiSecurity('integration-client-secret')
  @ApiOperation({ summary: 'Consulta eventos de domínio publicados pela organização' })
  async listPublicEvents(
    @Req() req: Request & { integrationAuth: IntegrationAuthContext },
    @Query() query: PaginationQueryDto,
  ) {
    const { page, pageSize } = normalizePagination(query);
    const orgId = req.integrationAuth.organizationId;
    const [rows, total] = await Promise.all([
      this.prisma.outboxEvent.findMany({
        where: { organizationId: orgId },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.outboxEvent.count({ where: { organizationId: orgId } }),
    ]);

    return {
      data: rows.map((row) =>
        buildExternalEventEnvelope({
          eventId: row.id,
          eventType: row.eventType,
          occurredAt: row.createdAt,
          organizationId: orgId,
          correlationId: row.idempotencyKey || row.id,
          aggregateType: row.aggregateType,
          aggregateId: row.aggregateId,
          payload: row.payload,
        }),
      ),
      meta: buildPagination(page, pageSize, total),
    };
  }

  @Public()
  @UseGuards(IntegrationAuthGuard)
  @RequireIntegrationScopes('partners:read')
  @Get('public/v1/partners')
  @ApiBearerAuth('integration-bearer')
  @ApiSecurity('integration-client-id')
  @ApiSecurity('integration-client-secret')
  @ApiOperation({ summary: 'Lista parceiros comerciais da organização' })
  async listPublicPartners(
    @Req() req: Request & { integrationAuth: IntegrationAuthContext },
    @Query() query: PaginationQueryDto,
  ) {
    const { page, pageSize } = normalizePagination(query);
    const orgId = req.integrationAuth.organizationId;
    const [items, total] = await Promise.all([
      this.prisma.businessPartner.findMany({
        where: { organizationId: orgId, deletedAt: null },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          personType: true,
          document: true,
          legalName: true,
          tradeName: true,
          fullName: true,
          isCustomer: true,
          isSupplier: true,
          status: true,
          email: true,
          updatedAt: true,
        },
      }),
      this.prisma.businessPartner.count({ where: { organizationId: orgId, deletedAt: null } }),
    ]);
    return { data: items, meta: buildPagination(page, pageSize, total) };
  }

  @Public()
  @UseGuards(IntegrationAuthGuard)
  @RequireIntegrationScopes('catalog:read')
  @Get('public/v1/catalog/items')
  @ApiBearerAuth('integration-bearer')
  @ApiSecurity('integration-client-id')
  @ApiSecurity('integration-client-secret')
  @ApiOperation({ summary: 'Lista itens de catálogo da organização' })
  async listPublicCatalogItems(
    @Req() req: Request & { integrationAuth: IntegrationAuthContext },
    @Query() query: PaginationQueryDto,
  ) {
    const { page, pageSize } = normalizePagination(query);
    const orgId = req.integrationAuth.organizationId;
    const [items, total] = await Promise.all([
      this.prisma.catalogItem.findMany({
        where: { organizationId: orgId, deletedAt: null },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          code: true,
          sku: true,
          name: true,
          type: true,
          status: true,
          referencePrice: true,
          updatedAt: true,
        },
      }),
      this.prisma.catalogItem.count({ where: { organizationId: orgId, deletedAt: null } }),
    ]);
    return { data: items, meta: buildPagination(page, pageSize, total) };
  }

  @Public()
  @UseGuards(IntegrationAuthGuard)
  @RequireIntegrationScopes('sales:read')
  @Get('public/v1/sales/orders')
  @ApiBearerAuth('integration-bearer')
  @ApiSecurity('integration-client-id')
  @ApiSecurity('integration-client-secret')
  @ApiOperation({ summary: 'Lista pedidos de venda públicos da organização' })
  async listPublicSalesOrders(
    @Req() req: Request & { integrationAuth: IntegrationAuthContext },
    @Query() query: PaginationQueryDto,
  ) {
    const { page, pageSize } = normalizePagination(query);
    const orgId = req.integrationAuth.organizationId;
    const [items, total] = await Promise.all([
      this.prisma.salesOrder.findMany({
        where: { organizationId: orgId },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          number: true,
          companyId: true,
          partnerId: true,
          status: true,
          currency: true,
          subtotalAmount: true,
          totalAmount: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.salesOrder.count({ where: { organizationId: orgId } }),
    ]);
    return { data: items, meta: buildPagination(page, pageSize, total) };
  }

  @Public()
  @UseGuards(IntegrationAuthGuard)
  @RequireIntegrationScopes('fiscal:read')
  @Get('public/v1/fiscal/documents')
  @ApiBearerAuth('integration-bearer')
  @ApiSecurity('integration-client-id')
  @ApiSecurity('integration-client-secret')
  @ApiOperation({ summary: 'Lista documentos fiscais preparados/escriturados (sem chaves ou senhas)' })
  async listPublicFiscalDocuments(
    @Req() req: Request & { integrationAuth: IntegrationAuthContext },
    @Query() query: PaginationQueryDto,
  ) {
    const { page, pageSize } = normalizePagination(query);
    const orgId = req.integrationAuth.organizationId;
    const [items, total] = await Promise.all([
      this.prisma.fiscalDocument.findMany({
        where: { organizationId: orgId },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          companyId: true,
          number: true,
          series: true,
          model: true,
          direction: true,
          status: true,
          issueDate: true,
          totalDocument: true,
          updatedAt: true,
        },
      }),
      this.prisma.fiscalDocument.count({ where: { organizationId: orgId } }),
    ]);
    return { data: items, meta: buildPagination(page, pageSize, total) };
  }

  @Public()
  @UseGuards(IntegrationAuthGuard)
  @RequireIntegrationScopes('inbound:write')
  @Post('public/v1/inbound/events')
  @ApiBearerAuth('integration-bearer')
  @ApiSecurity('integration-client-id')
  @ApiSecurity('integration-client-secret')
  @ApiHeader({ name: 'X-Core-Timestamp', required: true })
  @ApiHeader({ name: 'X-Core-Signature', required: true })
  @ApiOperation({
    summary: 'Recebe webhook/evento externo com proteção anti-replay, HMAC-SHA256 e idempotência',
  })
  receiveInbound(
    @Req() req: Request & { integrationAuth: IntegrationAuthContext },
    @Body() dto: ReceiveInboundEventDto,
    @Headers('x-core-timestamp') timestamp?: string,
    @Headers('x-core-signature') signature?: string,
    @Headers('x-core-webhook-endpoint-id') endpointId?: string,
  ) {
    return this.webhooks.receiveInboundEvent(
      req.integrationAuth,
      { timestamp, signature, endpointId },
      dto,
    );
  }
}
