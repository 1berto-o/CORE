import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export const ACCOUNT_TYPES_LIST = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'DEDUCTION',
  'COST',
  'EXPENSE',
  'RESULT',
] as const;

export const NATURES_LIST = ['DEBIT', 'CREDIT'] as const;

export class AccountingCompanyQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;
}

export class CreateChartDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isTemplate?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  sourceTemplateId?: string;
}

export class CloneChartDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty()
  @IsUUID()
  sourceChartId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateChartDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';
}

export class CreateAccountDto {
  @ApiProperty()
  @IsUUID()
  chartId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ enum: ACCOUNT_TYPES_LIST })
  @IsIn(ACCOUNT_TYPES_LIST)
  accountType!: (typeof ACCOUNT_TYPES_LIST)[number];

  @ApiProperty({ enum: NATURES_LIST })
  @IsIn(NATURES_LIST)
  nature!: (typeof NATURES_LIST)[number];

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isAnalytical?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowsCostCenter?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowsProject?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  dreGroup?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  balanceGroup?: string;
}

export class UpdateAccountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: ACCOUNT_TYPES_LIST })
  @IsOptional()
  @IsIn(ACCOUNT_TYPES_LIST)
  accountType?: (typeof ACCOUNT_TYPES_LIST)[number];

  @ApiPropertyOptional({ enum: NATURES_LIST })
  @IsOptional()
  @IsIn(NATURES_LIST)
  nature?: (typeof NATURES_LIST)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isAnalytical?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowsCostCenter?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowsProject?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  dreGroup?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  balanceGroup?: string | null;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';
}

export class CreateFiscalYearDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiProperty()
  @IsDateString()
  startDate!: string;

  @ApiProperty()
  @IsDateString()
  endDate!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  generateMonthlyPeriods?: boolean;
}

export class CreatePeriodDto {
  @ApiProperty()
  @IsUUID()
  fiscalYearId!: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  periodNumber!: number;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiProperty()
  @IsDateString()
  startDate!: string;

  @ApiProperty()
  @IsDateString()
  endDate!: string;
}

export class ClosePeriodDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ReopenPeriodDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class CloseFiscalYearDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  resultAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  equityAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  closingJournalId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  nextFiscalYearId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CreateJournalDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiProperty({ enum: ['GENERAL', 'FINANCE', 'SALES', 'PURCHASING', 'INVENTORY', 'PRODUCTION', 'LOGISTICS', 'CLOSING', 'ADJUSTMENT'] })
  @IsIn(['GENERAL', 'FINANCE', 'SALES', 'PURCHASING', 'INVENTORY', 'PRODUCTION', 'LOGISTICS', 'CLOSING', 'ADJUSTMENT'])
  journalType!: 'GENERAL' | 'FINANCE' | 'SALES' | 'PURCHASING' | 'INVENTORY' | 'PRODUCTION' | 'LOGISTICS' | 'CLOSING' | 'ADJUSTMENT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateJournalDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class AccountingEntryLineDto {
  @ApiProperty()
  @IsUUID()
  accountId!: string;

  @ApiProperty({ enum: NATURES_LIST })
  @IsIn(NATURES_LIST)
  nature!: 'DEBIT' | 'CREDIT';

  @ApiProperty({ description: 'Decimal value > 0 as string or number' })
  @IsNotEmpty()
  amount!: string | number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  memo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  costCenterId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  departmentId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  contractId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  partnerId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string | null;
}

export class CreateEntryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  @ApiProperty()
  @IsUUID()
  journalId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  periodId?: string;

  @ApiProperty()
  @IsDateString()
  documentDate!: string;

  @ApiProperty()
  @IsDateString()
  competenceDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  postingDate?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  memo!: string;

  @ApiPropertyOptional({ default: 'BRL' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  sourceDocType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  sourceDocId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sourceDocNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(180)
  idempotencyKey?: string;

  @ApiPropertyOptional({ description: 'If true, creates and atomically posts in one step' })
  @IsOptional()
  @IsBoolean()
  postImmediately?: boolean;

  @ApiProperty({ type: [AccountingEntryLineDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => AccountingEntryLineDto)
  lines!: AccountingEntryLineDto[];
}

export class UpdateEntryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  journalId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  documentDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  competenceDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  postingDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  memo?: string;

  @ApiPropertyOptional({ type: [AccountingEntryLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => AccountingEntryLineDto)
  lines?: AccountingEntryLineDto[];
}

export class ReverseEntryDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  reversalDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(180)
  idempotencyKey?: string;
}

export class EntryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  periodId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  journalId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional({ enum: ['DRAFT', 'POSTED', 'REVERSED'] })
  @IsOptional()
  @IsIn(['DRAFT', 'POSTED', 'REVERSED'])
  status?: 'DRAFT' | 'POSTED' | 'REVERSED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  originModule?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class ReportQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  fiscalYearId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  periodId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  comparePeriodId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  costCenterId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  contractId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number = 50;
}

export class CreatePostingRuleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty()
  @IsUUID()
  chartId!: string;

  @ApiProperty()
  @IsUUID()
  journalId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  eventType!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  sourceDocType?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  criteriaJson?: Record<string, unknown>;

  @ApiProperty()
  @IsUUID()
  debitAccountId!: string;

  @ApiProperty()
  @IsUUID()
  creditAccountId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  memoTemplate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  defaultCostCenterId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  defaultProjectId?: string | null;

  @ApiPropertyOptional({ default: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  priority?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}

export class UpdatePostingRuleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  journalId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  sourceDocType?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  criteriaJson?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  debitAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  creditAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  memoTemplate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  defaultCostCenterId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  defaultProjectId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  priority?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}

export class IntegrationQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ enum: ['PENDING', 'PROCESSED', 'FAILED', 'IGNORED', 'RETRY'] })
  @IsOptional()
  @IsIn(['PENDING', 'PROCESSED', 'FAILED', 'IGNORED', 'RETRY'])
  status?: 'PENDING' | 'PROCESSED' | 'FAILED' | 'IGNORED' | 'RETRY';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  eventType?: string;
}

export class ReprocessIntegrationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}

export class IgnoreIntegrationDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(400)
  reason!: string;
}
