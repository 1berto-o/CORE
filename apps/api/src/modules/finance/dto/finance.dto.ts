import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsEnum, IsNumber, IsOptional, IsString, IsUUID, Min, ValidateNested } from 'class-validator';

export class CreateFinanceAccountDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiProperty() @IsString() code!: string;
  @ApiProperty() @IsString() name!: string;
  @ApiProperty({ enum: ['BANK','CASH','WALLET','OTHER'] }) @IsEnum(['BANK','CASH','WALLET','OTHER']) type!: 'BANK'|'CASH'|'WALLET'|'OTHER';
  @ApiPropertyOptional() @IsOptional() @IsString() institution?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() openingBalance?: number;
}
export class UpdateFinanceAccountDto extends PartialType(CreateFinanceAccountDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE','INACTIVE','PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE','INACTIVE','PENDING']) status?: 'ACTIVE'|'INACTIVE'|'PENDING';
}
export class CreateFinanceCategoryDto {
  @ApiProperty() @IsString() code!: string;
  @ApiProperty() @IsString() name!: string;
  @ApiProperty({ enum: ['income','expense','both'] }) @IsEnum(['income','expense','both']) kind!: 'income'|'expense'|'both';
}
export class CreateCostCenterDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiProperty() @IsString() code!: string;
  @ApiProperty() @IsString() name!: string;
}
export class AllocationDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() payableId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() receivableId?: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) amount!: number;
}
export class CreateSettlementDto {
  @ApiProperty() @IsUUID() companyId!: string;
  @ApiProperty() @IsUUID() financeAccountId!: string;
  @ApiProperty({ enum: ['PAYMENT','RECEIPT','ADVANCE_PAYMENT','ADVANCE_RECEIPT'] })
  @IsEnum(['PAYMENT','RECEIPT','ADVANCE_PAYMENT','ADVANCE_RECEIPT']) kind!: 'PAYMENT'|'RECEIPT'|'ADVANCE_PAYMENT'|'ADVANCE_RECEIPT';
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) totalAmount!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() interestAmount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() fineAmount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() discountAmount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() feeAmount?: number;
  @ApiPropertyOptional() @IsOptional() @IsUUID() partnerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiProperty({ type: [AllocationDto] }) @IsArray() @ValidateNested({ each: true }) @Type(() => AllocationDto)
  allocations!: AllocationDto[];
}
export class CreateTransferDto {
  @ApiProperty() @IsUUID() companyId!: string;
  @ApiProperty() @IsUUID() fromAccountId!: string;
  @ApiProperty() @IsUUID() toAccountId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) amount!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
}
export class CreateBankStatementDto {
  @ApiProperty() @IsUUID() financeAccountId!: string;
  @ApiProperty() @IsString() postedAt!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() amount!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() externalRef?: string;
}
export class MatchStatementDto {
  @ApiProperty() @IsUUID() financeMovementId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) amount!: number;
}
export class ReverseSettlementDto {
  @ApiProperty() @IsString() reason!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
}
