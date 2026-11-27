import { PermissionCode } from '@core/contracts';

export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  sessionId: string;
  organizationId: string;
  companyId?: string | null;
  branchId?: string | null;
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
  perms: PermissionCode[];
  typ: 'access';
}

export interface JwtRefreshPayload {
  sub: string;
  sid: string;
  typ: 'refresh';
}
