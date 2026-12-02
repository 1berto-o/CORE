import { PermissionCode } from '@core/contracts';

export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  sessionId: string;
  organizationId: string;
  companyId?: string | null;
  branchId?: string | null;
  isPlatformAdmin?: boolean;
  permissions: PermissionCode[];
}

export interface JwtAccessPayload {
  sub: string;
  sid: string;
  email: string;
  name: string;
  org: string;
  company?: string | null;
  branch?: string | null;
  /** @deprecated omitted from new tokens — permissions resolve server-side via session */
  perms?: PermissionCode[];
  typ: 'access';
}

export interface JwtRefreshPayload {
  sub: string;
  sid: string;
  typ: 'refresh';
}
