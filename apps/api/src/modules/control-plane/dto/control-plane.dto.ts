import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  CORE_MODULE_CODES,
  DEPLOYMENT_MODES,
  INSTALLATION_HEALTH_STATUSES,
  INSTALLATION_STATUSES,
  LICENSE_TOKEN_STATUSES,
  SUBSCRIPTION_STATUSES,
} from '@core/contracts';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class UpdatePlatformModuleDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(['ACTIVE', 'DEPRECATED', 'DISABLED'])
  status?: 'ACTIVE' | 'DEPRECATED' | 'DISABLED';

  @IsOptional()
  @IsString()
  @MaxLength(32)
  minCoreVersion?: string;

  @IsOptional()
  @IsBoolean()
  defaultEnabled?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  features?: string[];

  @IsOptional()
  @IsArray()
  @IsIn([...CORE_MODULE_CODES], { each: true })
  dependencyCodes?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}

export class CreatePlatformPlanDto {
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  code!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  description!: string;

  @IsIn([...DEPLOYMENT_MODES])
  deploymentMode!: 'SAAS' | 'ENTERPRISE_DEDICATED';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  trialDays?: number;

  @IsOptional()
  @IsObject()
  limits?: Record<string, number | null>;

  @IsArray()
  @ArrayNotEmpty()
  @IsIn([...CORE_MODULE_CODES], { each: true })
  moduleCodes!: string[];
}

export class UpdatePlatformPlanDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(['ACTIVE', 'ARCHIVED'])
  status?: 'ACTIVE' | 'ARCHIVED';

  @IsOptional()
  @IsIn([...DEPLOYMENT_MODES])
  deploymentMode?: 'SAAS' | 'ENTERPRISE_DEDICATED';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  trialDays?: number;

  @IsOptional()
  @IsObject()
  limits?: Record<string, number | null>;

  @IsOptional()
  @IsArray()
  @IsIn([...CORE_MODULE_CODES], { each: true })
  moduleCodes?: string[];
}

export class CreateSubscriptionDto {
  @IsUUID()
  organizationId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(64)
  planCode!: string;

  @IsOptional()
  @IsIn([...SUBSCRIPTION_STATUSES])
  status?: 'DRAFT' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'EXPIRED' | 'CANCELLED';

  @IsOptional()
  @IsIn([...DEPLOYMENT_MODES])
  deploymentMode?: 'SAAS' | 'ENTERPRISE_DEDICATED';

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsDateString()
  trialEndsAt?: string;

  @IsOptional()
  @IsBoolean()
  autoRenew?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  billingExternalRef?: string;

  @IsOptional()
  @IsObject()
  limitsOverride?: Record<string, number | null>;

  @IsOptional()
  @IsArray()
  @IsIn([...CORE_MODULE_CODES], { each: true })
  additionalModuleCodes?: string[];

  @IsOptional()
  @IsArray()
  @IsIn([...CORE_MODULE_CODES], { each: true })
  disabledModuleCodes?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateSubscriptionDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  planCode?: string;

  @IsOptional()
  @IsIn([...SUBSCRIPTION_STATUSES])
  status?: 'DRAFT' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'EXPIRED' | 'CANCELLED';

  @IsOptional()
  @IsIn([...DEPLOYMENT_MODES])
  deploymentMode?: 'SAAS' | 'ENTERPRISE_DEDICATED';

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @IsDateString()
  trialEndsAt?: string | null;

  @IsOptional()
  @IsBoolean()
  autoRenew?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  billingExternalRef?: string;

  @IsOptional()
  @IsObject()
  limitsOverride?: Record<string, number | null>;

  @IsOptional()
  @IsArray()
  @IsIn([...CORE_MODULE_CODES], { each: true })
  enabledModuleCodes?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class IssueLicenseDto {
  @IsUUID()
  organizationId!: string;

  @IsOptional()
  @IsUUID()
  subscriptionId?: string;

  @IsOptional()
  @IsUUID()
  installationId?: string;

  @IsOptional()
  @IsIn([...DEPLOYMENT_MODES])
  deploymentMode?: 'SAAS' | 'ENTERPRISE_DEDICATED';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  validityDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  gracePeriodHours?: number;
}

export class VerifyLicenseEnvelopeDto {
  @IsObject()
  envelope!: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  offlineMode?: boolean;

  @IsOptional()
  @IsUUID()
  installationId?: string;

  @IsOptional()
  @IsDateString()
  evaluationDate?: string;
}

export class RevokeLicenseDto {
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class RegisterInstallationDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  installationKey!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsIn([...DEPLOYMENT_MODES])
  deploymentMode!: 'SAAS' | 'ENTERPRISE_DEDICATED';

  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  coreVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  environmentLabel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  gracePeriodHours?: number;

  @IsOptional()
  @IsObject()
  capabilities?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  @IsIn([...CORE_MODULE_CODES], { each: true })
  enabledModules?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  idempotencyKey?: string;
}

export class TransitionInstallationDto {
  @IsIn([...INSTALLATION_STATUSES])
  targetStatus!:
    | 'PENDING'
    | 'VALIDATING'
    | 'CONFIGURING'
    | 'PROVISIONED'
    | 'DEGRADED'
    | 'SUSPENDED'
    | 'DECOMMISSIONED';

  @IsOptional()
  @IsIn([...INSTALLATION_HEALTH_STATUSES])
  healthStatus?: 'HEALTHY' | 'DEGRADED' | 'OFFLINE' | 'UNKNOWN';

  @IsOptional()
  @IsString()
  @MaxLength(400)
  message?: string;

  @IsOptional()
  @IsArray()
  @IsIn([...CORE_MODULE_CODES], { each: true })
  enabledModules?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  idempotencyKey?: string;
}

export class SyncInstallationHeartbeatDto {
  @IsOptional()
  @IsIn([...INSTALLATION_HEALTH_STATUSES])
  healthStatus?: 'HEALTHY' | 'DEGRADED' | 'OFFLINE' | 'UNKNOWN';

  @IsOptional()
  @IsString()
  @MaxLength(32)
  coreVersion?: string;

  @IsOptional()
  @IsObject()
  capabilities?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  licenseEnvelope?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  offlineSyncRecovery?: boolean;
}

const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class ListSubscriptionsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  organizationId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...SUBSCRIPTION_STATUSES])
  status?: string;
}

export class ListLicensesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  organizationId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...LICENSE_TOKEN_STATUSES])
  status?: string;
}

export class ListInstallationsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...DEPLOYMENT_MODES])
  deploymentMode?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...INSTALLATION_STATUSES])
  status?: string;
}
