import { ANALYTICS_DOMAINS, ANALYTICS_VALUE_TYPES } from '@core/contracts';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function toBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (String(value).toLowerCase() === 'true' || String(value) === '1') return true;
  if (String(value).toLowerCase() === 'false' || String(value) === '0') return false;
  return undefined;
}

export class AnalyticsFilterQueryDto {
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'from deve estar no formato YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(DATE_REGEX, { message: 'to deve estar no formato YYYY-MM-DD' })
  to?: string;

  @IsOptional()
  @Transform(({ value }) => toBoolean(value))
  @IsBoolean()
  comparePrevious?: boolean;

  @IsOptional()
  @Matches(DATE_REGEX, { message: 'compareFrom deve estar no formato YYYY-MM-DD' })
  compareFrom?: string;

  @IsOptional()
  @Matches(DATE_REGEX, { message: 'compareTo deve estar no formato YYYY-MM-DD' })
  compareTo?: string;

  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsIn([...ANALYTICS_DOMAINS])
  domain?: (typeof ANALYTICS_DOMAINS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(48)
  factType?: string;

  @IsOptional()
  @IsIn([...ANALYTICS_VALUE_TYPES])
  valueType?: (typeof ANALYTICS_VALUE_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(48)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class AnalyticsSyncRequestDto {
  @IsOptional()
  @IsIn([...ANALYTICS_DOMAINS])
  domain?: (typeof ANALYTICS_DOMAINS)[number];

  @IsOptional()
  @IsBoolean()
  rebuild?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class AnalyticsReconcileRequestDto {
  @IsOptional()
  @IsIn([...ANALYTICS_DOMAINS])
  domain?: (typeof ANALYTICS_DOMAINS)[number];

  @IsOptional()
  @IsBoolean()
  autoFix?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  periodKey?: string;
}

export class AnalyticsInternalEventDto {
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  sourceEventKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  eventType?: string;

  @IsOptional()
  @IsString()
  occurredAt?: string;

  @IsOptional()
  @IsIn([...ANALYTICS_DOMAINS])
  domain?: (typeof ANALYTICS_DOMAINS)[number];
}
