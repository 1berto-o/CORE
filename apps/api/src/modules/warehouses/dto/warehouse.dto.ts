import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class CreateWarehouseDto {
  @ApiProperty() @IsUUID() companyId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiProperty() @IsString() @MaxLength(64) code!: string;
  @ApiProperty() @IsString() @MinLength(2) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() city?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() state?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean;
}
export class UpdateWarehouseDto extends PartialType(CreateWarehouseDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE','INACTIVE','PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE','INACTIVE','PENDING']) status?: 'ACTIVE'|'INACTIVE'|'PENDING';
}
export class CreateLocationDto {
  @ApiProperty() @IsString() @MaxLength(64) code!: string;
  @ApiProperty() @IsString() name!: string;
  @ApiPropertyOptional({ enum: ['STORAGE','RECEIVING','SHIPPING','QUARANTINE','OTHER'] })
  @IsOptional() @IsEnum(['STORAGE','RECEIVING','SHIPPING','QUARANTINE','OTHER']) kind?: 'STORAGE'|'RECEIVING'|'SHIPPING'|'QUARANTINE'|'OTHER';
  @ApiPropertyOptional() @IsOptional() @IsUUID() parentId?: string;
}
export class UpdateLocationDto extends PartialType(CreateLocationDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE','INACTIVE','PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE','INACTIVE','PENDING']) status?: 'ACTIVE'|'INACTIVE'|'PENDING';
}
