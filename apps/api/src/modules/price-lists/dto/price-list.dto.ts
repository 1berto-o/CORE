import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsEnum, IsNumber, IsOptional, IsString, IsUUID, Min, ValidateNested } from 'class-validator';

export class PriceListItemDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0) unitPrice!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) minQuantity?: number;
}

export class CreatePriceListDto {
  @ApiProperty() @IsString() name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() currency?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiProperty() @IsDateString() validFrom!: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validTo?: string;
  @ApiProperty({ type: [PriceListItemDto] })
  @IsArray() @ValidateNested({ each: true }) @Type(() => PriceListItemDto)
  items!: PriceListItemDto[];
}

export class UpdatePriceListDto {
  @ApiPropertyOptional() @IsOptional() @IsString() name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validTo?: string;
  @ApiPropertyOptional({ enum: ['ACTIVE','INACTIVE','PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE','INACTIVE','PENDING']) status?: 'ACTIVE'|'INACTIVE'|'PENDING';
  @ApiPropertyOptional({ type: [PriceListItemDto] })
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => PriceListItemDto)
  items?: PriceListItemDto[];
}
