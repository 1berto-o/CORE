import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class PaginationQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Field to sort by' })
  @IsOptional()
  @IsString()
  sortBy?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'desc';
}

export function normalizePagination(query: { page?: number | string; pageSize?: number | string }) {
  const page = Math.max(1, Number(query.page ?? 1) || 1);
  const rawSize = Number(query.pageSize ?? 20) || 20;
  const pageSize = Math.min(100, Math.max(1, rawSize));
  return { page, pageSize };
}

export function buildPagination(page = 1, pageSize = 20, total: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export class CatalogItemsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['PRODUCT', 'SERVICE'] })
  @IsOptional()
  @IsIn(['PRODUCT', 'SERVICE'])
  type?: 'PRODUCT' | 'SERVICE';
}

export class BranchesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  companyId?: string;
}

export class PartnersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['CUSTOMER', 'SUPPLIER'] })
  @IsOptional()
  @IsIn(['CUSTOMER', 'SUPPLIER'])
  role?: 'CUSTOMER' | 'SUPPLIER';
}

export function safeOrderBy(
  sortBy: string | undefined,
  sortOrder: 'asc' | 'desc' = 'desc',
  allowed: string[],
  fallback = 'createdAt',
) {
  const field = sortBy && allowed.includes(sortBy) ? sortBy : fallback;
  return { [field]: sortOrder };
}
