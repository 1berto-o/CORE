import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsNumber, IsOptional, IsString, IsUUID, Min, ValidateNested } from 'class-validator';

export class PurchaseLineDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) quantity!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() unitPrice?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() discountPercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class CreatePurchaseRequestDto {
  @ApiProperty() @IsUUID() companyId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() priority?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() justification?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() neededBy?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiProperty({ type: [PurchaseLineDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => PurchaseLineDto)
  items!: PurchaseLineDto[];
}

export class CreatePurchaseOrderDto {
  @ApiProperty() @IsUUID() companyId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiProperty() @IsUUID() partnerId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() paymentTermId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() expectedAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() purchaseRequestId?: string;
  @ApiProperty({ type: [PurchaseLineDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => PurchaseLineDto)
  items!: PurchaseLineDto[];
}

export class ReceiptLineDto {
  @ApiProperty() @IsUUID() purchaseOrderItemId!: string;
  @ApiProperty() @IsUUID() locationId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0) quantityReceived!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() quantityRejected?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() quantityQuarantine?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() damageNotes?: string;
}

export class CreateGoodsReceiptDto {
  @ApiProperty() @IsUUID() purchaseOrderId!: string;
  @ApiProperty() @IsUUID() warehouseId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiProperty({ type: [ReceiptLineDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => ReceiptLineDto)
  items!: ReceiptLineDto[];
}
