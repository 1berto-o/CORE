import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthContext } from '../../modules/auth/auth.types';

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<{ user?: AuthContext }>();
  return request.user;
});
