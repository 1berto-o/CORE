import { ForbiddenException } from '@nestjs/common';
import { AuthorizationService } from './authorization.service';
import { AuthContext } from './auth.types';
import { PERMISSIONS } from '@core/contracts';

describe('AuthorizationService.assertPermissions', () => {
  const service = new AuthorizationService({} as never);

  const base: AuthContext = {
    userId: 'u1',
    email: 'a@b.com',
    name: 'A',
    sessionId: 's1',
    organizationId: 'o1',
    permissions: [PERMISSIONS.USERS_READ, PERMISSIONS.COMPANIES_READ],
  };

  it('allows when all permissions present', () => {
    expect(() =>
      service.assertPermissions(base, [PERMISSIONS.USERS_READ]),
    ).not.toThrow();
  });

  it('denies when permission missing', () => {
    expect(() =>
      service.assertPermissions(base, [PERMISSIONS.USERS_CREATE]),
    ).toThrow(ForbiddenException);
  });
});
