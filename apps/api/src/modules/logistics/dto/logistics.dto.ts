import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class LogisticsListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string;
}

export class CreateCarrierDto {
  @ApiProperty() @IsUUID() partnerId!: string;
  @ApiProperty() @IsString() @MaxLength(40) code!: string;
  @ApiProperty() @IsString() @MaxLength(255) name!: string;
  @ApiPropertyOptional({ enum: ['OWN', 'THIRD_PARTY'] })
  @IsOptional()
  @IsEnum(['OWN', 'THIRD_PARTY'])
  ownership?: 'OWN' | 'THIRD_PARTY';
  @ApiPropertyOptional() @IsOptional() @IsString() contactName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() contactPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() contactEmail?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) leadTimeDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class UpdateCarrierDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) name?: string;
  @ApiPropertyOptional({ enum: ['OWN', 'THIRD_PARTY'] })
  @IsOptional()
  @IsEnum(['OWN', 'THIRD_PARTY'])
  ownership?: 'OWN' | 'THIRD_PARTY';
  @ApiPropertyOptional() @IsOptional() @IsString() contactName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() contactPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() contactEmail?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) leadTimeDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsEnum(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';
}

export class UpdateVehicleDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) category?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() brand?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() model?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() year?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) maxWeightKg?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) maxVolumeM3?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional({ enum: ['AVAILABLE', 'IN_USE', 'MAINTENANCE', 'UNAVAILABLE', 'RETIRED'] })
  @IsOptional()
  @IsEnum(['AVAILABLE', 'IN_USE', 'MAINTENANCE', 'UNAVAILABLE', 'RETIRED'])
  status?: 'AVAILABLE' | 'IN_USE' | 'MAINTENANCE' | 'UNAVAILABLE' | 'RETIRED';
}

export class UpdateDriverDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() document?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() licenseNumber?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() licenseCategory?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() licenseExpiresAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional({ enum: ['AVAILABLE', 'ON_TRIP', 'UNAVAILABLE', 'INACTIVE'] })
  @IsOptional()
  @IsEnum(['AVAILABLE', 'ON_TRIP', 'UNAVAILABLE', 'INACTIVE'])
  status?: 'AVAILABLE' | 'ON_TRIP' | 'UNAVAILABLE' | 'INACTIVE';
}

export class CarrierServiceDto {
  @ApiProperty() @IsString() @MaxLength(40) code!: string;
  @ApiProperty() @IsString() @MaxLength(120) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
}

export class CarrierRegionDto {
  @ApiProperty() @IsString() @MaxLength(40) code!: string;
  @ApiProperty() @IsString() @MaxLength(120) name!: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) stateCodes?: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() postalFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() postalTo?: string;
}

export class CreateVehicleDto {
  @ApiProperty() @IsString() @MaxLength(40) code!: string;
  @ApiProperty() @IsString() @MaxLength(20) plate!: string;
  @ApiProperty() @IsString() @MaxLength(60) category!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() brand?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() model?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() year?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) maxWeightKg?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) maxVolumeM3?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class CreateDriverDto {
  @ApiProperty() @IsString() @MaxLength(40) code!: string;
  @ApiProperty() @IsString() @MaxLength(255) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() document?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() licenseNumber?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() licenseCategory?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() licenseExpiresAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class UnavailabilityDto {
  @ApiProperty() @IsString() reason!: string;
  @ApiProperty() @IsString() startsAt!: string;
  @ApiProperty() @IsString() endsAt!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class FreightTableLineDto {
  @ApiProperty() @IsString() originRegion!: string;
  @ApiProperty() @IsString() destRegion!: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() weightFromKg?: number;
  @ApiProperty() @Type(() => Number) @IsNumber() weightToKg!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() volumeFromM3?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() volumeToM3?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() fixedAmount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() perKgAmount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() perM3Amount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() adValoremPct?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() minAmount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() leadTimeDays?: number;
}

export class CreateFreightTableDto {
  @ApiProperty() @IsUUID() carrierId!: string;
  @ApiProperty() @IsString() @MaxLength(40) code!: string;
  @ApiProperty() @IsString() @MaxLength(255) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() serviceCode?: string;
  @ApiProperty() @IsString() validFrom!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() validTo?: string;
  @ApiPropertyOptional({ type: [FreightTableLineDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FreightTableLineDto)
  lines?: FreightTableLineDto[];
}

export class CreateFreightQuoteDto {
  @ApiProperty() @IsString() originRegion!: string;
  @ApiProperty() @IsString() destRegion!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0) weightKg!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) volumeM3?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) goodsValue?: number;
  @ApiPropertyOptional() @IsOptional() @IsUUID() carrierId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class CreateRouteDto {
  @ApiProperty() @IsString() @MaxLength(40) code!: string;
  @ApiProperty() @IsString() @MaxLength(255) name!: string;
  @ApiProperty() @IsString() originLabel!: string;
  @ApiProperty() @IsString() destLabel!: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() estimatedKm?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RouteStopDto)
  stops?: RouteStopDto[];
}

export class RouteStopDto {
  @ApiProperty() @Type(() => Number) @IsNumber() sequence!: number;
  @ApiProperty() @IsString() label!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() city?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() state?: string;
}

export class LoadShipmentDto {
  @ApiProperty() @IsUUID() shipmentId!: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() sequence?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() weightKg?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() volumeM3?: number;
}

export class CreateLoadDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() carrierId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() vehicleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() driverId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() originLabel?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() destLabel?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() freightQuoted?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() freightContracted?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() plannedDepartAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() plannedArriveAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiPropertyOptional({ type: [LoadShipmentDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LoadShipmentDto)
  shipments?: LoadShipmentDto[];
}

export class PlanLoadDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() carrierId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() vehicleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() driverId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() freightContracted?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() plannedDepartAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() plannedArriveAt?: string;
}

export class CreateTripDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() loadId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() routeId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() carrierId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() vehicleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() driverId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() distanceKm?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() plannedDepartAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() plannedArriveAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class RecordEventDto {
  @ApiProperty()
  @IsEnum([
    'LOAD_CREATED',
    'LOAD_PLANNED',
    'LOAD_RELEASED',
    'COLLECTION',
    'DEPARTED',
    'ARRIVED_HUB',
    'DELIVERY_IN_PROGRESS',
    'DELIVERED',
    'PARTIAL_DELIVERY',
    'DELIVERY_FAILED',
    'DELAY',
    'DAMAGE',
    'LOSS',
    'RETURN',
    'CANCELLED',
    'CUSTOM',
  ])
  eventType!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() loadId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() tripId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() shipmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() occurredAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() locationLabel?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
}

export class CreateOccurrenceDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() loadId?: string;
  @ApiProperty() @IsString() category!: string;
  @ApiProperty() @IsString() title!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() responsibleId?: string;
}

export class ResolveOccurrenceDto {
  @ApiProperty() @IsString() resolution!: string;
}

export class PodItemDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @IsString() itemCode!: string;
  @ApiProperty() @IsString() itemName!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() qtyShipped!: number;
  @ApiProperty() @Type(() => Number) @IsNumber() qtyDelivered!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() qtyRefused?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() refuseReason?: string;
}

export class CreatePodDto {
  @ApiProperty() @IsUUID() shipmentId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() loadId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() receiverName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() receiverDoc?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() deliveredAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() refusalReason?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() evidenceFileId?: string;
  @ApiProperty({ type: [PodItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PodItemDto)
  items!: PodItemDto[];
}

export class ReverseItemDto {
  @ApiProperty() @IsUUID() catalogItemId!: string;
  @ApiProperty() @IsString() itemCode!: string;
  @ApiProperty() @IsString() itemName!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.0001) quantity!: number;
}

export class CreateReverseDto {
  @ApiProperty() @IsString() reason!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() shipmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() salesOrderId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() idempotencyKey?: string;
  @ApiProperty({ type: [ReverseItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReverseItemDto)
  items!: ReverseItemDto[];
}

export class InspectReverseItemDto {
  @ApiProperty() @IsUUID() itemId!: string;
  @ApiProperty() @IsEnum(['REINTEGRATE', 'QUARANTINE', 'SCRAP']) disposition!: 'REINTEGRATE' | 'QUARANTINE' | 'SCRAP';
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() qtyReceived?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() inspectionNotes?: string;
}

export class InspectReverseDto {
  @ApiProperty({ type: [InspectReverseItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InspectReverseItemDto)
  items!: InspectReverseItemDto[];
}

export class ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() reason?: string;
}
