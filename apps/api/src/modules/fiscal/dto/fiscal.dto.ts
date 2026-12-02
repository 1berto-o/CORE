import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  FISCAL_DOCUMENT_MODELS,
  FISCAL_DOCUMENT_STATUSES,
  FISCAL_OPERATION_SCOPES,
  FISCAL_OPERATION_TYPES,
  FISCAL_PERIOD_STATUSES,
  FISCAL_REFERENCE_TABLE_TYPES,
  FISCAL_REFORM_PHASES,
  FISCAL_TAX_REGIMES,
  FISCAL_TAX_TYPES,
} from '@core/contracts';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class FiscalCompanyQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;
}

/* ─── Reference Tables (NCM, CEST, CFOP, CST, CSOSN, LC116, ClassTrib) ─── */

export class ReferenceTableQueryDto extends FiscalCompanyQueryDto {
  @ApiPropertyOptional({ enum: FISCAL_REFERENCE_TABLE_TYPES })
  @IsOptional()
  @IsEnum(FISCAL_REFERENCE_TABLE_TYPES)
  tableType?: (typeof FISCAL_REFERENCE_TABLE_TYPES)[number];
}

export class ImportReferenceItemDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(400)
  description!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(24)
  parentCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  metadataJson?: Record<string, unknown>;
}

export class ImportReferenceTableDto {
  @ApiProperty({ enum: FISCAL_REFERENCE_TABLE_TYPES })
  @IsEnum(FISCAL_REFERENCE_TABLE_TYPES)
  tableType!: (typeof FISCAL_REFERENCE_TABLE_TYPES)[number];

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  version!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  source!: string;

  @ApiProperty()
  @IsDateString()
  validFrom!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  validTo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiProperty({ type: [ImportReferenceItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ImportReferenceItemDto)
  items!: ImportReferenceItemDto[];
}

/* ─── Company & Catalog Fiscal Profiles ─── */

export class UpsertCompanyFiscalProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty({ enum: FISCAL_TAX_REGIMES })
  @IsEnum(FISCAL_TAX_REGIMES)
  taxRegime!: (typeof FISCAL_TAX_REGIMES)[number];

  @ApiPropertyOptional({ minimum: 1, maximum: 4 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  crt?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(16)
  cnaeCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  stateRegistration?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  municipalRegistration?: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/, { message: 'UF deve conter exatamente 2 letras.' })
  uf!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/, { message: 'Código IBGE do município deve conter 7 dígitos.' })
  municipalityCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  municipalityName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  nfeSeries?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  nfceSeries?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  nfseSeries?: string;

  @ApiPropertyOptional({ enum: ['HOMOLOGATION', 'PRODUCTION'] })
  @IsOptional()
  @IsString()
  environment?: 'HOMOLOGATION' | 'PRODUCTION';

  @ApiPropertyOptional({ enum: FISCAL_REFORM_PHASES })
  @IsOptional()
  @IsEnum(FISCAL_REFORM_PHASES)
  taxReformMode?: (typeof FISCAL_REFORM_PHASES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  taxAuthorityPartnerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  defaultPayableCategoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpsertCatalogFiscalDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{8}$/, { message: 'NCM deve conter exatamente 8 dígitos.' })
  ncm?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/, { message: 'CEST deve conter exatamente 7 dígitos.' })
  cest?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(3)
  exTipi?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[0-8]$/, { message: 'Origem da mercadoria deve ser um dígito entre 0 e 8.' })
  originCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[123567]\d{3}$/, { message: 'CFOP interno inválido.' })
  defaultCfopInternal?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[123567]\d{3}$/, { message: 'CFOP interestadual inválido.' })
  defaultCfopInterstate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{2,3}$/)
  cstIcms?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{3,4}$/)
  csosn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}$/)
  cstIpi?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}$/)
  cstPis?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}$/)
  cstCofins?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(16)
  serviceCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(16)
  taxClassificationCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  benefitCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isSubjectToSt?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isSubjectToIs?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isExempt?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

/* ─── Tax Rules (Versioned) ─── */

export class TaxRuleQueryDto extends FiscalCompanyQueryDto {
  @ApiPropertyOptional({ enum: FISCAL_TAX_TYPES })
  @IsOptional()
  @IsEnum(FISCAL_TAX_TYPES)
  taxType?: (typeof FISCAL_TAX_TYPES)[number];

  @ApiPropertyOptional({ enum: FISCAL_OPERATION_TYPES })
  @IsOptional()
  @IsEnum(FISCAL_OPERATION_TYPES)
  operationType?: (typeof FISCAL_OPERATION_TYPES)[number];
}

export class CreateTaxRuleVersionDto {
  @ApiProperty()
  @IsDateString()
  validFrom!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  validTo?: string;

  @ApiPropertyOptional({ enum: FISCAL_TAX_REGIMES })
  @IsOptional()
  @IsEnum(FISCAL_TAX_REGIMES)
  taxRegime?: (typeof FISCAL_TAX_REGIMES)[number];

  @ApiPropertyOptional({ enum: FISCAL_OPERATION_TYPES })
  @IsOptional()
  @IsEnum(FISCAL_OPERATION_TYPES)
  operationType?: (typeof FISCAL_OPERATION_TYPES)[number];

  @ApiPropertyOptional({ enum: FISCAL_OPERATION_SCOPES })
  @IsOptional()
  @IsEnum(FISCAL_OPERATION_SCOPES)
  scope?: (typeof FISCAL_OPERATION_SCOPES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  originUf?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  destUf?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/)
  municipalityCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{2,8}$/)
  ncmPrefix?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/)
  cestCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[123567]\d{3}$/)
  cfopCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(16)
  serviceCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(16)
  taxClassificationCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[0-8]$/)
  originCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4)
  cstOrCsosn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  baseReductionPercent?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  baseAdditionPercent?: string;

  @ApiProperty()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  ratePercent!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  creditRatePercent?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  stMvaPercent?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  stRatePercent?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isExempt?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  generatesCredit?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  benefitCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(9999)
  priority?: number;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  legalBasis!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  ruleOrigin!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  accountingAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  changeReason?: string;
}

export class CreateTaxRuleDto extends CreateTaxRuleVersionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  name!: string;

  @ApiProperty({ enum: FISCAL_TAX_TYPES })
  @IsEnum(FISCAL_TAX_TYPES)
  taxType!: (typeof FISCAL_TAX_TYPES)[number];
}

/* ─── Calculation Simulation / Persistence ─── */

export class FiscalTaxCalcItemDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  catalogItemId?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  itemCode!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  itemName!: string;

  @ApiPropertyOptional({ enum: ['PRODUCT', 'SERVICE'] })
  @IsOptional()
  @IsString()
  itemType?: 'PRODUCT' | 'SERVICE';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{8}$/)
  ncm?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/)
  cest?: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[123567]\d{3}$/)
  cfop!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[0-8]$/)
  originCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4)
  cstOrCsosn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(16)
  serviceCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(16)
  taxClassificationCode?: string;

  @ApiProperty()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  quantity!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  unitPrice!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  discountAmount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  freightAmount?: string;
}

export class CalculateTaxDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  referenceDate?: string;

  @ApiProperty({ enum: FISCAL_OPERATION_TYPES })
  @IsEnum(FISCAL_OPERATION_TYPES)
  operationType!: (typeof FISCAL_OPERATION_TYPES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  originUf?: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  destUf!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/)
  destMunicipalityCode?: string;

  @ApiPropertyOptional({ enum: FISCAL_TAX_REGIMES })
  @IsOptional()
  @IsEnum(FISCAL_TAX_REGIMES)
  taxRegime?: (typeof FISCAL_TAX_REGIMES)[number];

  @ApiPropertyOptional({ enum: FISCAL_REFORM_PHASES })
  @IsOptional()
  @IsEnum(FISCAL_REFORM_PHASES)
  taxReformMode?: (typeof FISCAL_REFORM_PHASES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  persistSnapshot?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(180)
  idempotencyKey?: string;

  @ApiProperty({ type: [FiscalTaxCalcItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => FiscalTaxCalcItemDto)
  items!: FiscalTaxCalcItemDto[];
}

/* ─── Fiscal Documents ─── */

export class FiscalDocumentQueryDto extends FiscalCompanyQueryDto {
  @ApiPropertyOptional({ enum: FISCAL_DOCUMENT_STATUSES })
  @IsOptional()
  @IsEnum(FISCAL_DOCUMENT_STATUSES)
  status?: (typeof FISCAL_DOCUMENT_STATUSES)[number];

  @ApiPropertyOptional({ enum: FISCAL_DOCUMENT_MODELS })
  @IsOptional()
  @IsEnum(FISCAL_DOCUMENT_MODELS)
  model?: (typeof FISCAL_DOCUMENT_MODELS)[number];

  @ApiPropertyOptional({ enum: ['INBOUND', 'OUTBOUND'] })
  @IsOptional()
  @IsString()
  direction?: 'INBOUND' | 'OUTBOUND';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  periodId?: string;
}

export class CreateFiscalDocumentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  partnerId?: string;

  @ApiProperty({ enum: FISCAL_DOCUMENT_MODELS })
  @IsEnum(FISCAL_DOCUMENT_MODELS)
  model!: (typeof FISCAL_DOCUMENT_MODELS)[number];

  @ApiProperty({ enum: ['INBOUND', 'OUTBOUND'] })
  @IsString()
  direction!: 'INBOUND' | 'OUTBOUND';

  @ApiProperty({ enum: FISCAL_OPERATION_TYPES })
  @IsEnum(FISCAL_OPERATION_TYPES)
  operationType!: (typeof FISCAL_OPERATION_TYPES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  series?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  fiscalNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  issueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  competenceDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  originUf?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  destUf?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/)
  destMunicipalityCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  sourceModule?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  sourceDocType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  sourceDocId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sourceDocNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(180)
  idempotencyKey?: string;

  @ApiProperty({ type: [FiscalTaxCalcItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => FiscalTaxCalcItemDto)
  items!: FiscalTaxCalcItemDto[];
}

export class PrepareFromSourceDto {
  @ApiProperty({ enum: ['SALES_ORDER', 'SHIPMENT', 'GOODS_RECEIPT', 'STOCK_TRANSFER'] })
  @IsString()
  sourceDocType!: 'SALES_ORDER' | 'SHIPMENT' | 'GOODS_RECEIPT' | 'STOCK_TRANSFER';

  @ApiProperty()
  @IsUUID()
  sourceDocId!: string;

  @ApiPropertyOptional({ enum: FISCAL_DOCUMENT_MODELS })
  @IsOptional()
  @IsEnum(FISCAL_DOCUMENT_MODELS)
  model?: (typeof FISCAL_DOCUMENT_MODELS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  prepareImmediately?: boolean;
}

export class CancelFiscalDocumentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason!: string;
}

export class VoidFiscalDocumentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason!: string;
}

export class CreateReturnDocumentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[123567]\d{3}$/)
  cfopOverride?: string;
}

/* ─── Periods, Apuration, Adjustments, Obligations ─── */

export class FiscalPeriodQueryDto extends FiscalCompanyQueryDto {
  @ApiPropertyOptional({ enum: FISCAL_PERIOD_STATUSES })
  @IsOptional()
  @IsEnum(FISCAL_PERIOD_STATUSES)
  status?: (typeof FISCAL_PERIOD_STATUSES)[number];
}

export class CreateFiscalPeriodDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty({ minimum: 2020, maximum: 2100 })
  @IsInt()
  @Min(2020)
  @Max(2100)
  year!: number;

  @ApiProperty({ minimum: 1, maximum: 12 })
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;
}

export class PeriodReasonDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason!: string;
}

export class RunFiscalApurationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty()
  @IsUUID()
  periodId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CreateApurationAdjustmentDto {
  @ApiProperty({ enum: FISCAL_TAX_TYPES })
  @IsEnum(FISCAL_TAX_TYPES)
  taxType!: (typeof FISCAL_TAX_TYPES)[number];

  @ApiProperty({ enum: ['DEBIT_ADJUST', 'CREDIT_ADJUST', 'CREDIT_CARRYOVER', 'REVERSAL'] })
  @IsString()
  kind!: 'DEBIT_ADJUST' | 'CREDIT_ADJUST' | 'CREDIT_CARRYOVER' | 'REVERSAL';

  @ApiProperty()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  amount!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  legalBasis?: string;
}

export class GenerateObligationDto {
  @ApiProperty({ enum: FISCAL_TAX_TYPES })
  @IsEnum(FISCAL_TAX_TYPES)
  taxType!: (typeof FISCAL_TAX_TYPES)[number];

  @ApiProperty()
  @IsDateString()
  dueDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  revenueCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  createFinancePayable?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  taxAuthorityPartnerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class GenerateAccessoryReportDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty()
  @IsUUID()
  periodId!: string;

  @ApiProperty({ enum: ['SPED_FISCAL', 'EFD_CONTRIBUICOES', 'ECD', 'ECF'] })
  @IsString()
  obligationType!: 'SPED_FISCAL' | 'EFD_CONTRIBUICOES' | 'ECD' | 'ECF';
}

export class ResolveDivergenceDto {
  @ApiProperty({ enum: ['RESOLVED', 'IGNORED'] })
  @IsString()
  status!: 'RESOLVED' | 'IGNORED';

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  resolutionNote!: string;
}

export class FiscalIntegrationQueryDto extends FiscalCompanyQueryDto {
  @ApiPropertyOptional({ enum: ['PENDING', 'RETRY', 'PROCESSED', 'FAILED', 'IGNORED'] })
  @IsOptional()
  @IsString()
  status?: 'PENDING' | 'RETRY' | 'PROCESSED' | 'FAILED' | 'IGNORED';
}

export class PostApurationAccountingDto {
  @ApiProperty()
  @IsUUID()
  journalId!: string;

  @ApiProperty()
  @IsUUID()
  debitAccountId!: string;

  @ApiProperty()
  @IsUUID()
  creditAccountId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  memo?: string;
}

