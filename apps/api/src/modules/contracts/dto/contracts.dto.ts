import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ContractObligationStatus, ContractPartyRole, ContractStatus, ContractType } from '@prisma/client';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

/* ───────────── Queries ───────────── */

export class ContractListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ContractStatus })
  @IsOptional()
  @IsEnum(ContractStatus)
  status?: ContractStatus;

  @ApiPropertyOptional({ enum: ContractType })
  @IsOptional()
  @IsEnum(ContractType)
  contractType?: ContractType;

  @ApiPropertyOptional({ description: 'Matches primary partner or any party' })
  @IsOptional()
  @IsUUID()
  partnerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @ApiPropertyOptional({ description: 'Free text over number/title' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ description: 'ACTIVE contracts ending within N days' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3650)
  expiringInDays?: number;
}

export class ObligationListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  contractId?: string;

  @ApiPropertyOptional({ enum: ContractObligationStatus })
  @IsOptional()
  @IsEnum(ContractObligationStatus)
  status?: ContractObligationStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  internalOwnerUserId?: string;
}

export class ContractsReportQueryDto {
  @ApiPropertyOptional({ enum: ContractType })
  @IsOptional()
  @IsEnum(ContractType)
  contractType?: ContractType;
}

/* ───────────── Contracts ───────────── */

export class CreateContractDto {
  @ApiProperty()
  @IsString()
  @MaxLength(255)
  title!: string;

  @ApiProperty({ enum: ContractType })
  @IsEnum(ContractType)
  contractType!: ContractType;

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
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @ApiPropertyOptional({ description: 'Also registered as primary party' })
  @IsOptional()
  @IsUUID()
  primaryPartnerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalValue?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  paymentTermId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  costCenterId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3650)
  noticeDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoRenew?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(240)
  renewalPeriodMonths?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  conditions?: string;
}

export class UpdateContractDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  title?: string;

  @ApiPropertyOptional({ enum: ContractType })
  @IsOptional()
  @IsEnum(ContractType)
  contractType?: ContractType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalValue?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  paymentTermId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  costCenterId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3650)
  noticeDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoRenew?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(240)
  renewalPeriodMonths?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  conditions?: string;
}

export class TransitionContractDto {
  @ApiProperty({ enum: ContractStatus })
  @IsEnum(ContractStatus)
  toStatus!: ContractStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

/* ───────────── Parties ───────────── */

export class AddContractPartyDto {
  @ApiProperty()
  @IsUUID()
  partnerId!: string;

  @ApiProperty({ enum: ContractPartyRole })
  @IsEnum(ContractPartyRole)
  role!: ContractPartyRole;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

/* ───────────── Obligations ───────────── */

export class CreateObligationDto {
  @ApiProperty()
  @IsString()
  description!: string;

  @ApiPropertyOptional({ enum: ContractPartyRole })
  @IsOptional()
  @IsEnum(ContractPartyRole)
  responsiblePartyRole?: ContractPartyRole;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  internalOwnerUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  frequency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  acceptanceCriteria?: string;

  @ApiPropertyOptional({ description: 'Links the obligation to a project deliverable' })
  @IsOptional()
  @IsUUID()
  projectDeliverableId?: string;
}

export class UpdateObligationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: ContractPartyRole })
  @IsOptional()
  @IsEnum(ContractPartyRole)
  responsiblePartyRole?: ContractPartyRole;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  internalOwnerUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  frequency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  acceptanceCriteria?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  evidenceNotes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  projectDeliverableId?: string;

  @ApiPropertyOptional({ enum: ['PENDING', 'IN_PROGRESS', 'BREACHED'] })
  @IsOptional()
  @IsIn(['PENDING', 'IN_PROGRESS', 'BREACHED'])
  status?: 'PENDING' | 'IN_PROGRESS' | 'BREACHED';
}

export class FulfillObligationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  evidenceNotes?: string;
}

export class WaiveObligationDto {
  @ApiProperty()
  @IsString()
  reason!: string;
}

/* ───────────── Documents ───────────── */

export class CreateContractDocumentDto {
  @ApiProperty({ description: 'Existing StoredFile id (the file is not uploaded here)' })
  @IsUUID()
  storedFileId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(80)
  docType!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(255)
  title!: string;

  @ApiPropertyOptional({ description: 'Defaults to the next version of the same docType/title' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

/* ───────────── Amendments ───────────── */

export class CreateAmendmentDto {
  @ApiProperty()
  @IsString()
  @MaxLength(255)
  title!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(80)
  amendmentType!: string;

  @ApiProperty()
  @IsString()
  justification!: string;

  @ApiPropertyOptional({ description: 'Added to contract.totalValue on approval (may be negative)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  valueDelta?: number;

  @ApiPropertyOptional({ description: 'Replaces contract.endDate on approval' })
  @IsOptional()
  @IsDateString()
  newEndDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  scopeChanges?: string;

  @ApiPropertyOptional({ description: 'ContractDocument id' })
  @IsOptional()
  @IsUUID()
  documentId?: string;
}

export class RejectAmendmentDto {
  @ApiProperty()
  @IsString()
  reason!: string;
}

/* ───────────── Payment schedules / milestones ───────────── */

export class CreatePaymentScheduleDto {
  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  amount!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional({ enum: ['RECEIVABLE', 'PAYABLE'], default: 'RECEIVABLE' })
  @IsOptional()
  @IsIn(['RECEIVABLE', 'PAYABLE'])
  direction?: 'RECEIVABLE' | 'PAYABLE';

  @ApiPropertyOptional({ description: 'Defaults to the next sequence' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sequence?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateContractMilestoneDto {
  @ApiProperty()
  @IsString()
  @MaxLength(255)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  amount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  projectMilestoneId?: string;
}

/* ───────────── Renewals ───────────── */

export class RenewContractDto {
  @ApiProperty()
  @IsDateString()
  newEndDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

/* ───────────── Project links ───────────── */

export class LinkProjectDto {
  @ApiProperty()
  @IsUUID()
  projectId!: string;

  @ApiPropertyOptional({ default: 'RELATED' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  linkType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
