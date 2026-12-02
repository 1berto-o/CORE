import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  INTEGRATION_CLIENT_TYPES,
  INTEGRATION_CONNECTOR_TYPES,
  INTEGRATION_SCOPES,
} from '@core/contracts';
import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class CreateIntegrationAppDto {
  @ApiProperty({ example: 'Conector E-commerce VTEX/B2B' })
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @ApiProperty({ example: 'ecommerce-b2b' })
  @IsString()
  @Matches(/^[a-z0-9-]+$/, { message: 'Slug deve conter apenas minúsculas, números e hífen.' })
  @MaxLength(100)
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ enum: INTEGRATION_CLIENT_TYPES, default: 'SERVER_TO_SERVER' })
  @IsOptional()
  @IsIn(INTEGRATION_CLIENT_TYPES)
  clientType?: (typeof INTEGRATION_CLIENT_TYPES)[number];

  @ApiPropertyOptional({ default: 120, minimum: 10, maximum: 5000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(5000)
  rateLimitPerMinute?: number;

  @ApiProperty({ enum: INTEGRATION_SCOPES, isArray: true })
  @IsArray()
  @ArrayNotEmpty()
  @IsIn(INTEGRATION_SCOPES, { each: true })
  allowedScopes!: string[];
}

export class UpdateIntegrationAppDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(5000)
  rateLimitPerMinute?: number;

  @ApiPropertyOptional({ enum: INTEGRATION_SCOPES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsIn(INTEGRATION_SCOPES, { each: true })
  allowedScopes?: string[];
}

export class UpdateAppStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'SUSPENDED', 'REVOKED'] })
  @IsIn(['ACTIVE', 'SUSPENDED', 'REVOKED'])
  status!: 'ACTIVE' | 'SUSPENDED' | 'REVOKED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}

export class CreateCredentialDto {
  @ApiProperty({ example: 'Chave Produção 2026' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  label!: string;

  @ApiPropertyOptional({ enum: INTEGRATION_SCOPES, isArray: true })
  @IsOptional()
  @IsArray()
  @IsIn(INTEGRATION_SCOPES, { each: true })
  scopes?: string[];

  @ApiPropertyOptional({ description: 'Dias até expiração (opcional)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  expiresInDays?: number;
}

export class RotateCredentialDto {
  @ApiPropertyOptional({ example: 'Rotação programada' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  revokePrevious?: boolean;
}

export class UpdateCredentialStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'SUSPENDED', 'REVOKED'] })
  @IsIn(['ACTIVE', 'SUSPENDED', 'REVOKED'])
  status!: 'ACTIVE' | 'SUSPENDED' | 'REVOKED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}

export class OAuthTokenRequestDto {
  @ApiProperty({ example: 'client_credentials' })
  @IsString()
  grant_type!: string;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  client_id!: string;

  @ApiProperty()
  @IsString()
  @MinLength(16)
  client_secret!: string;

  @ApiPropertyOptional({ description: 'Lista de escopos separados por espaço' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  scope?: string;
}

export class CreateWebhookEndpointDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  appId?: string;

  @ApiProperty({ example: 'Webhook ERP Parceiro' })
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @ApiProperty({ example: 'https://partner.example.com/webhooks/core' })
  @IsUrl({ require_tld: false, require_protocol: true })
  @MaxLength(500)
  url!: string;

  @ApiProperty({ isArray: true, example: ['sales.order.confirmed', 'fiscal.document.prepared'] })
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  subscribedEvents!: string[];

  @ApiPropertyOptional({ default: 5000, minimum: 1000, maximum: 15000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1000)
  @Max(15000)
  timeoutMs?: number;

  @ApiPropertyOptional({ default: 5, minimum: 1, maximum: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  maxRetries?: number;

  @ApiPropertyOptional({ default: 5, minimum: 2, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(50)
  failureThreshold?: number;
}

export class UpdateWebhookEndpointDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({ require_tld: false, require_protocol: true })
  @MaxLength(500)
  url?: string;

  @ApiPropertyOptional({ isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  subscribedEvents?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1000)
  @Max(15000)
  timeoutMs?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  maxRetries?: number;
}

export class UpdateWebhookStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'PAUSED', 'DISABLED'] })
  @IsIn(['ACTIVE', 'PAUSED', 'DISABLED'])
  status!: 'ACTIVE' | 'PAUSED' | 'DISABLED';
}

export class ReprocessDeliveryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  reactivateEndpoint?: boolean;
}

export class ReceiveInboundEventDto {
  @ApiProperty({ example: 'PARTNER_ECOMMERCE' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  sourceSystem!: string;

  @ApiProperty({ example: 'ext-order-98765' })
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  externalEventId!: string;

  @ApiProperty({ example: 'external.order.paid' })
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  eventType!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  correlationId?: string;

  @ApiProperty({ type: Object })
  @IsObject()
  payload!: Record<string, unknown>;
}

export class CreateConnectorDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[A-Z0-9_-]+$/)
  @MaxLength(80)
  code!: string;

  @ApiProperty({ enum: INTEGRATION_CONNECTOR_TYPES })
  @IsIn(INTEGRATION_CONNECTOR_TYPES)
  connectorType!: (typeof INTEGRATION_CONNECTOR_TYPES)[number];

  @ApiProperty({ example: 'INTERNAL_LOOPBACK_ECHO' })
  @IsString()
  @MaxLength(80)
  providerCode!: string;

  @ApiPropertyOptional({ enum: ['INBOUND', 'OUTBOUND', 'BIDIRECTIONAL'], default: 'BIDIRECTIONAL' })
  @IsOptional()
  @IsIn(['INBOUND', 'OUTBOUND', 'BIDIRECTIONAL'])
  direction?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  appId?: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  configJson?: Record<string, unknown>;
}

export class ListDeliveriesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  endpointId?: string;

  @IsOptional()
  @IsIn(['PENDING', 'DELIVERING', 'SUCCEEDED', 'RETRY_SCHEDULED', 'DEAD_LETTER'])
  status?: string;

  @IsOptional()
  @IsString()
  eventType?: string;
}

export class ListApiLogsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  appId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  statusCode?: number;
}
