import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsNumber, IsOptional, IsString, IsUUID, Min, ValidateNested } from 'class-validator';

export class AdjustStockDto {
  @ApiProperty() @IsUUID() warehouseId!: string;
  @ApiProperty() @IsUUID() locationId!: string;
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() quantity!: number;
  @ApiProperty({ enum: ['ADJUST_POS', 'ADJUST_NEG', 'BLOCK', 'UNBLOCK'] })
  @IsString() type!: 'ADJUST_POS' | 'ADJUST_NEG' | 'BLOCK' | 'UNBLOCK';
  @ApiProperty() @IsString() reason!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
}

export class TransferItemDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) quantity!: number;
}
export class CreateTransferDto {
  @ApiProperty() @IsUUID() companyId!: string;
  @ApiProperty() @IsUUID() fromWarehouseId!: string;
  @ApiProperty() @IsUUID() toWarehouseId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() fromLocationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() toLocationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiProperty({ type: [TransferItemDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => TransferItemDto)
  items!: TransferItemDto[];
}

export class CountItemDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @IsUUID() locationId!: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() countedQty?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() reason?: string;
}
export class CreateInventoryCountDto {
  @ApiProperty() @IsUUID() companyId!: string;
  @ApiProperty() @IsUUID() warehouseId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiProperty({ type: [CountItemDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => CountItemDto)
  items!: CountItemDto[];
}
export class SubmitCountsDto {
  @ApiProperty({ type: [CountItemDto] }) @IsArray() @ValidateNested({ each: true }) @Type(() => CountItemDto)
  items!: CountItemDto[];
}
