import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthService, REFRESH_COOKIE } from './auth.service';
import { AuthContext } from './auth.types';
import { LoginDto } from './dto/login.dto';
import { PasswordResetRequestDto } from './dto/password-reset.dto';
import { SwitchContextDto } from './dto/switch-context.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  @ApiOperation({ summary: 'Authenticate and establish secure session cookies' })
  login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    return this.authService.login(dto, res, req.ip, req.headers['user-agent']);
  }

  @Post('logout')
  @ApiCookieAuth()
  logout(@CurrentUser() user: AuthContext, @Res({ passthrough: true }) res: Response) {
    return this.authService.logout(user, res);
  }

  @Public()
  @Post('refresh')
  refresh(
    @Req() req: Request & { cookies?: Record<string, string> },
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.refresh(
      req.cookies?.[REFRESH_COOKIE],
      res,
      req.ip,
      req.headers['user-agent'],
    );
  }

  @Get('me')
  @ApiCookieAuth()
  me(@CurrentUser() user: AuthContext) {
    return this.authService.me(user);
  }

  @Post('switch-context')
  @ApiCookieAuth()
  switchContext(
    @CurrentUser() user: AuthContext,
    @Body() dto: SwitchContextDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.switchContext(user, dto, res);
  }

  @Public()
  @Post('password-reset/request')
  requestPasswordReset(@Body() dto: PasswordResetRequestDto) {
    return this.authService.requestPasswordReset(dto.email);
  }
}
