import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateCategoryDto {
  @ApiProperty() @IsString() @MaxLength(64) code!: string;
  @ApiProperty() @IsString() @MinLength(2) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() parentId?: string;
}
export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE','INACTIVE','PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE','INACTIVE','PENDING']) status?: 'ACTIVE'|'INACTIVE'|'PENDING';
}
export class CreateUnitDto {
  @ApiProperty() @IsString() code!: string;
  @ApiProperty() @IsString() name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() symbol?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowsDecimals?: boolean;
}
export class UpdateUnitDto extends PartialType(CreateUnitDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE','INACTIVE','PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE','INACTIVE','PENDING']) status?: 'ACTIVE'|'INACTIVE'|'PENDING';
}
export class CreateCatalogItemDto {
  @ApiProperty({ enum: ['PRODUCT','SERVICE'] }) @IsEnum(['PRODUCT','SERVICE']) type!: 'PRODUCT'|'SERVICE';
  @ApiProperty() @IsString() code!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() sku?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() barcode?: string;
  @ApiProperty() @IsString() @MinLength(2) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiProperty() @IsUUID() unitId!: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() referencePrice?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() costPrice?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() weightKg?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}
export class UpdateCatalogItemDto extends PartialType(CreateCatalogItemDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE','INACTIVE','PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE','INACTIVE','PENDING']) status?: 'ACTIVE'|'INACTIVE'|'PENDING';
}
