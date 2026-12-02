import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CoreModuleCode } from '@core/contracts';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { REQUIRE_MODULE_KEY } from '../decorators/require-module.decorator';
import { AuthContext } from '../../modules/auth/auth.types';
import { EntitlementService } from '../../modules/control-plane/entitlement.service';

@Injectable()
export class ModuleEntitlementGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const moduleCode = this.reflector.getAllAndOverride<CoreModuleCode>(REQUIRE_MODULE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!moduleCode) return true;

    const request = context.switchToHttp().getRequest<{ user?: AuthContext; method?: string }>();
    if (!request.user?.organizationId) return true;

    await this.entitlements.assertModuleAccess(request.user.organizationId, moduleCode, {
      httpMethod: request.method,
    });
    return true;
  }
}
