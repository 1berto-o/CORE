import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRE_PLATFORM_ADMIN_KEY } from '../decorators/require-platform-admin.decorator';
import { AuthContext } from '../../modules/auth/auth.types';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<boolean>(REQUIRE_PLATFORM_ADMIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;

    const request = context.switchToHttp().getRequest<{ user?: AuthContext }>();
    if (!request.user?.isPlatformAdmin) {
      throw new ForbiddenException(
        'Platform administrator privileges required for Control Plane global operations',
      );
    }
    return true;
  }
}
