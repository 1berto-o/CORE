import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';

export class ScheduleDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) sequence!: number;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(0) daysOffset!: number;
  @ApiProperty() @Type(() => Number) @IsNumber() percent!: number;
}

export class CreatePaymentTermDto {
  @ApiProperty() @IsString() code!: string;
  @ApiProperty() @IsString() name!: string;
  @ApiProperty({ enum: ['CASH','FIXED_TERM','INSTALLMENTS'] })
  @IsEnum(['CASH','FIXED_TERM','INSTALLMENTS']) kind!: 'CASH'|'FIXED_TERM'|'INSTALLMENTS';
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) installments?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() intervalDays?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() firstDueDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() hasDownPayment?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() downPaymentPercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional({ type: [ScheduleDto] })
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ScheduleDto)
  schedule?: ScheduleDto[];
}
