import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNumber, IsOptional,
  IsString, IsUUID, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

// ---------------------------------------------------------------- work centers
export class CreateWorkCenterDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiProperty() @IsString() @MaxLength(64) code!: string;
  @ApiProperty() @IsString() @MaxLength(160) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0.0001) capacityPerHour?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) costPerHour?: number;
  @ApiPropertyOptional({ description: 'e.g. { hoursPerDay: 8, workDays: [1,2,3,4,5] }' })
  @IsOptional() calendarJson?: Record<string, unknown>;
}

export class UpdateWorkCenterDto extends PartialType(CreateWorkCenterDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE', 'INACTIVE', 'PENDING']) status?: 'ACTIVE' | 'INACTIVE' | 'PENDING';
}

export class CreateProductionResourceDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() workCenterId?: string;
  @ApiProperty() @IsString() @MaxLength(64) code!: string;
  @ApiProperty() @IsString() @MaxLength(160) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) kind?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) costPerHour?: number;
}

export class CreateDowntimeDto {
  @ApiProperty() @IsDateString() startsAt!: string;
  @ApiProperty() @IsDateString() endsAt!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) reason?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) kind?: string;
}

// ------------------------------------------------------------------------ BOM
export class BomItemDto {
  @ApiProperty() @IsUUID() componentItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.000001) quantity!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(16) unitCode?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) scrapPercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPhantom?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) notes?: string;
}

export class CreateBomDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiPropertyOptional({ description: 'Auto-generated when omitted' }) @IsOptional() @IsString() @MaxLength(64) code?: string;
  @ApiProperty() @IsString() @MaxLength(160) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(16) revision?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validTo?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) scrapPercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiProperty({ type: [BomItemDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => BomItemDto)
  items!: BomItemDto[];
}

export class UpdateBomDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(16) revision?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validTo?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) scrapPercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional({ type: [BomItemDto], description: 'Replaces all items (DRAFT only)' })
  @IsOptional() @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => BomItemDto)
  items?: BomItemDto[];
}

export class CopyBomDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(16) revision?: string;
}

export class ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) reason?: string;
}

export class BomListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() catalogItemId?: string;
}

// -------------------------------------------------------------------- routing
export class RoutingOperationDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) sequence!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) code?: string;
  @ApiProperty() @IsString() @MaxLength(160) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() workCenterId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) setupMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) runMinutesPerUnit?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) waitMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() instructions?: string;
}

export class CreateRoutingDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) code?: string;
  @ApiProperty() @IsString() @MaxLength(160) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiProperty({ type: [RoutingOperationDto] }) @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => RoutingOperationDto)
  operations!: RoutingOperationDto[];
}

export class UpdateRoutingDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'PENDING'] })
  @IsOptional() @IsEnum(['ACTIVE', 'INACTIVE', 'PENDING']) status?: 'ACTIVE' | 'INACTIVE' | 'PENDING';
  @ApiPropertyOptional({ type: [RoutingOperationDto] })
  @IsOptional() @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => RoutingOperationDto)
  operations?: RoutingOperationDto[];
}

// ---------------------------------------------------------- production orders
export class CreateProductionOrderDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) qtyPlanned!: number;
  @ApiPropertyOptional({ description: 'Specific approved BOM; defaults to latest approved for the item' })
  @IsOptional() @IsUUID() bomHeaderId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() routingHeaderId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() locationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() priority?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() plannedStart?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() plannedEnd?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() salesOrderId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() demandSourceType?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() demandSourceId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiPropertyOptional({ description: 'Move to PLANNED right after creation' })
  @IsOptional() @IsBoolean() plan?: boolean;
}

export class UpdateProductionOrderDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0.0001) qtyPlanned?: number;
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() locationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() priority?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() plannedStart?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() plannedEnd?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional({ description: 'Not allowed after RELEASED (snapshot frozen)' })
  @IsOptional() @IsUUID() bomHeaderId?: string;
  @ApiPropertyOptional({ description: 'Not allowed after RELEASED (snapshot frozen)' })
  @IsOptional() @IsUUID() routingHeaderId?: string;
}

export class ReleaseProductionOrderDto {
  @ApiPropertyOptional({ description: 'Reserve what is available instead of failing on shortage' })
  @IsOptional() @IsBoolean() allowShortage?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
}

export class CompleteProductionOrderDto {
  @ApiPropertyOptional({ description: 'Allow completing with qtyProduced = 0' })
  @IsOptional() @IsBoolean() allowZeroProduction?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) reason?: string;
}

export class ProductionOrderListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() catalogItemId?: string;
}

export class ProductionReportDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() operationId?: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0) qtyGood!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) qtyRejected?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) setupMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) runMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) operatorName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) resourceCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) scrapReason?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() reportedAt?: string;
}

export class MaterialIssueDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) quantity!: number;
  @ApiPropertyOptional({ enum: ['ISSUE', 'RETURN', 'SCRAP'], default: 'ISSUE' })
  @IsOptional() @IsEnum(['ISSUE', 'RETURN', 'SCRAP']) kind?: 'ISSUE' | 'RETURN' | 'SCRAP';
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() locationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
}

export class ReceiveFinishedGoodsDto {
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) quantity!: number;
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() locationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
}

// ------------------------------------------------------------------------ MRP
export class ForecastLineDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) quantity!: number;
  @ApiPropertyOptional() @IsOptional() @IsDateString() date?: string;
}

export class LotRuleDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) minLot?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) multiple?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) leadTimeDays?: number;
}

export class RunMrpDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() horizonStart?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() horizonEnd?: string;
  @ApiPropertyOptional({ default: 30 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) horizonDays?: number;
  @ApiPropertyOptional({ default: true, description: 'Include catalog minStockQty as safety stock' })
  @IsOptional() @IsBoolean() includeSafetyStock?: boolean;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsNumber() @Min(0) defaultMinLot?: number;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsNumber() @Min(0) defaultLotMultiple?: number;
  @ApiPropertyOptional({ default: 0 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) defaultPurchaseLeadDays?: number;
  @ApiPropertyOptional({ type: [ForecastLineDto], description: 'Optional forecast demand (default: empty)' })
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ForecastLineDto)
  forecast?: ForecastLineDto[];
  @ApiPropertyOptional({ type: [LotRuleDto] })
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => LotRuleDto)
  lotRules?: LotRuleDto[];
}

export class MrpSuggestionListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() kind?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() mrpRunId?: string;
}

export class ConvertSuggestionDto {
  @ApiPropertyOptional({ description: 'Production order: also plan right away' })
  @IsOptional() @IsBoolean() plan?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
}

export class CapacityQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() workCenterId?: string;
}
