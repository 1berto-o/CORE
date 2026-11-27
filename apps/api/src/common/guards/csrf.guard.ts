import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { CSRF_COOKIE } from '../../modules/auth/auth.service';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<Request & { cookies?: Record<string, string> }>();
    if (SAFE.has(request.method.toUpperCase())) return true;
    // Login/refresh/password-reset are public POSTs without CSRF cookie yet
    if (isPublic) return true;

    const cookie = request.cookies?.[CSRF_COOKIE];
    const header = request.headers['x-csrf-token'];
    if (!cookie || !header || cookie !== header) {
      throw new ForbiddenException('Invalid CSRF token');
    }
    return true;
  }
}
