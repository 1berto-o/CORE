import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray, IsBoolean, IsEmail, IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateNested,
} from 'class-validator';

export class PartnerAddressDto {
  @ApiPropertyOptional({ enum: ['PRIMARY','BILLING','SHIPPING','OTHER'] })
  @IsOptional() @IsEnum(['PRIMARY','BILLING','SHIPPING','OTHER'])
  type?: 'PRIMARY'|'BILLING'|'SHIPPING'|'OTHER';
  @ApiPropertyOptional() @IsOptional() @IsString() label?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() street?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() number?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() complement?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() district?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() city?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2) state?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() postalCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPrimary?: boolean;
}

export class PartnerContactDto {
  @ApiPropertyOptional({ enum: ['COMMERCIAL','FINANCIAL','TECHNICAL','OTHER'] })
  @IsOptional() @IsEnum(['COMMERCIAL','FINANCIAL','TECHNICAL','OTHER'])
  type?: 'COMMERCIAL'|'FINANCIAL'|'TECHNICAL'|'OTHER';
  @ApiProperty() @IsString() @MinLength(2) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() roleTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPrimary?: boolean;
}

export class CreatePartnerDto {
  @ApiProperty({ enum: ['INDIVIDUAL','ORGANIZATION'] })
  @IsEnum(['INDIVIDUAL','ORGANIZATION'])
  personType!: 'INDIVIDUAL'|'ORGANIZATION';
  @ApiProperty() @IsString() document!: string;
  @ApiProperty() @IsString() @MinLength(2) legalName!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() tradeName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() fullName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() stateRegistration?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() municipalRegistration?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() mobile?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isCustomer?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isSupplier?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional({ type: [PartnerAddressDto] })
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => PartnerAddressDto)
  addresses?: PartnerAddressDto[];
  @ApiPropertyOptional({ type: [PartnerContactDto] })
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => PartnerContactDto)
  contacts?: PartnerContactDto[];
}

export class UpdatePartnerDto extends PartialType(CreatePartnerDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE','INACTIVE','PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE','INACTIVE','PENDING'])
  status?: 'ACTIVE'|'INACTIVE'|'PENDING';
}
