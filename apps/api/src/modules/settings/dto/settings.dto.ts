import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsObject, IsOptional, IsString, IsUUID } from 'class-validator';

export class UpsertSettingDto {
  @ApiProperty({ enum: ['organization', 'company', 'branch', 'user'] })
  @IsIn(['organization', 'company', 'branch', 'user'])
  scope!: 'organization' | 'company' | 'branch' | 'user';

  @ApiProperty()
  @IsString()
  key!: string;

  @ApiProperty()
  @IsObject()
  value!: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
