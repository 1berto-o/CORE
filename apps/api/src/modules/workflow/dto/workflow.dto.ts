import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { WorkflowApprovalDecision, WorkflowInstanceStatus, WorkflowNodeType, WorkflowTaskStatus } from '@prisma/client';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { ConditionInput } from '../workflow-expression';

export class WorkflowNodeInputDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) nodeKey!: string;
  @ApiProperty({ enum: WorkflowNodeType }) @IsEnum(WorkflowNodeType) nodeType!: WorkflowNodeType;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) label!: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() posX?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() posY?: number;
  @ApiPropertyOptional() @IsOptional() @IsObject() configJson?: Record<string, unknown>;
}

export class WorkflowTransitionInputDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) edgeKey!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) fromNodeKey!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) toNodeKey!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) label?: string;
  @ApiPropertyOptional() @IsOptional() conditionExpr?: ConditionInput;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() priority?: number;
}

export class CreateWorkflowDefinitionDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(60) code!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) category?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) businessModule?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ownerUserId?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() preventSelfApproval?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) defaultSlaMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) escalationRoleCode?: string;

  @ApiPropertyOptional({ type: [WorkflowNodeInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkflowNodeInputDto)
  nodes?: WorkflowNodeInputDto[];

  @ApiPropertyOptional({ type: [WorkflowTransitionInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkflowTransitionInputDto)
  transitions?: WorkflowTransitionInputDto[];
}

export class UpdateWorkflowDraftDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) category?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) businessModule?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ownerUserId?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() preventSelfApproval?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) defaultSlaMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) escalationRoleCode?: string;

  @ApiProperty({ type: [WorkflowNodeInputDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkflowNodeInputDto)
  nodes!: WorkflowNodeInputDto[];

  @ApiProperty({ type: [WorkflowTransitionInputDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkflowTransitionInputDto)
  transitions!: WorkflowTransitionInputDto[];
}

export class CreateWorkflowVersionDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() sourceVersionId?: string;
}

export class StartWorkflowInstanceDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() definitionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) definitionCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() companyId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) businessModule?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) businessEntityType?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() businessEntityId?: string;
  @ApiPropertyOptional() @IsOptional() @IsObject() context?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) idempotencyKey?: string;
}

export class InstanceLifecycleDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class DecideWorkflowTaskDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'COMPLETED'] })
  @IsString()
  @IsNotEmpty()
  decision!: 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED' | 'COMPLETED' | WorkflowApprovalDecision;

  @ApiPropertyOptional() @IsOptional() @IsString() justification?: string;
  @ApiPropertyOptional() @IsOptional() @IsObject() payload?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsInt() version?: number;
}

export class DelegateWorkflowTaskDto {
  @ApiProperty() @IsUUID() targetUserId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class CommentWorkflowTaskDto {
  @ApiProperty() @IsString() @IsNotEmpty() body!: string;
}

export class UpdateWorkflowTaskSlaDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() dueAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() escalationAt?: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(300) reason!: string;
}

export class WorkflowInstanceQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: WorkflowInstanceStatus })
  @IsOptional()
  @IsEnum(WorkflowInstanceStatus)
  status?: WorkflowInstanceStatus;

  @ApiPropertyOptional() @IsOptional() @IsUUID() definitionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() businessModule?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() category?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() initiatorUserId?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
}

export class WorkflowTaskQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: WorkflowTaskStatus })
  @IsOptional()
  @IsEnum(WorkflowTaskStatus)
  status?: WorkflowTaskStatus;

  @ApiPropertyOptional() @IsOptional() @IsString() scope?: 'mine' | 'group' | 'all' | 'approvals';
  @ApiPropertyOptional() @IsOptional() @IsString() overdue?: 'true' | 'false';
}
