import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsNumber, IsOptional, IsString, IsUUID, Min, ValidateNested } from 'class-validator';

export class PickLineDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0) quantityPicked!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class CreatePickListDto {
  @ApiProperty() @IsUUID() salesOrderId!: string;
  @ApiProperty() @IsUUID() warehouseId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
}

export class CompletePickDto {
  @ApiProperty({ type: [PickLineDto] }) @IsArray() @ValidateNested({ each: true }) @Type(() => PickLineDto)
  items!: PickLineDto[];
}

export class ShipLineDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) quantity!: number;
}

export class CreateShipmentDto {
  @ApiProperty() @IsUUID() salesOrderId!: string;
  @ApiProperty() @IsUUID() warehouseId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() pickListId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiProperty({ type: [ShipLineDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => ShipLineDto)
  items!: ShipLineDto[];
}
