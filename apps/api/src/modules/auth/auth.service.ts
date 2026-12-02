import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  parseDurationToMs,
  verifyPassword,
} from '../../common/utils/security.util';
import { AuthorizationService } from './authorization.service';
import { AuthContext, JwtAccessPayload, JwtRefreshPayload } from './auth.types';
import { LoginDto } from './dto/login.dto';
import { SwitchContextDto } from './dto/switch-context.dto';

const ACCESS_COOKIE = 'core_access';
const REFRESH_COOKIE = 'core_refresh';
const CSRF_COOKIE = 'core_csrf';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly authorization: AuthorizationService,
  ) {}

  private cookieOptions(maxAgeMs: number) {
    return {
      httpOnly: true,
      secure: this.config.get<boolean>('auth.cookieSecure') ?? false,
      sameSite: this.config.get<'lax' | 'strict' | 'none'>('auth.cookieSameSite') ?? 'lax',
      path: '/',
      maxAge: maxAgeMs,
    };
  }

  private setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
    const accessTtl = parseDurationToMs(this.config.get<string>('auth.accessTtl') || '15m');
    const refreshTtl = parseDurationToMs(this.config.get<string>('auth.refreshTtl') || '7d');
    res.cookie(ACCESS_COOKIE, accessToken, this.cookieOptions(accessTtl));
    res.cookie(REFRESH_COOKIE, refreshToken, this.cookieOptions(refreshTtl));
    const csrf = generateSecureToken(24);
    res.cookie(CSRF_COOKIE, csrf, {
      ...this.cookieOptions(refreshTtl),
      httpOnly: false,
    });
  }

  clearAuthCookies(res: Response) {
    res.clearCookie(ACCESS_COOKIE, { path: '/' });
    res.clearCookie(REFRESH_COOKIE, { path: '/' });
    res.clearCookie(CSRF_COOKIE, { path: '/' });
  }

  async login(dto: LoginDto, res: Response, ip?: string, userAgent?: string) {
    const user = await this.prisma.user.findFirst({
      where: { email: dto.email.toLowerCase(), deletedAt: null },
    });

    // Anti-enumeration: same message for missing user / bad password
    const invalidMsg = 'Invalid credentials';

    if (!user || user.status !== 'ACTIVE') {
      await this.delay();
      throw new UnauthorizedException(invalidMsg);
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException('Account temporarily locked due to failed login attempts');
    }

    const valid = await verifyPassword(user.passwordHash, dto.password);
    if (!valid) {
      const maxAttempts = this.config.get<number>('auth.loginMaxAttempts') || 5;
      const lockMinutes = this.config.get<number>('auth.loginLockoutMinutes') || 15;
      const failed = user.failedLoginCount + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failed,
          lockedUntil: failed >= maxAttempts ? new Date(Date.now() + lockMinutes * 60_000) : null,
        },
      });
      await this.prisma.accessLog.create({
        data: {
          userId: user.id,
          event: 'login_failed',
          success: false,
          ipAddress: ip,
          userAgent,
        },
      });
      throw new UnauthorizedException(invalidMsg);
    }

    const membership = await this.prisma.organizationMembership.findFirst({
      where: { userId: user.id, status: 'ACTIVE' },
      include: { organization: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    if (!membership) {
      throw new ForbiddenException('User has no organization membership');
    }

    let companyId: string | null = null;
    let branchId: string | null = null;
    // Prefer oldest memberships (seed/demo companies) so ephemeral E2E companies
    // do not steal the default context and break warehouse-backed flows.
    const companyMemberships = await this.prisma.companyMembership.findMany({
      where: { userId: user.id, organizationId: membership.organizationId, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
    });
    let companyMembership = companyMemberships[0] ?? null;
    for (const cm of companyMemberships) {
      const hasWarehouse = await this.prisma.warehouse.findFirst({
        where: {
          organizationId: membership.organizationId,
          companyId: cm.companyId,
          status: 'ACTIVE',
          deletedAt: null,
        },
        select: { id: true },
      });
      if (hasWarehouse) {
        companyMembership = cm;
        break;
      }
    }
    if (companyMembership) {
      companyId = companyMembership.companyId;
      const branchMembership = await this.prisma.branchMembership.findFirst({
        where: {
          userId: user.id,
          companyId: companyMembership.companyId,
          status: 'ACTIVE',
        },
        orderBy: { createdAt: 'asc' },
      });
      branchId = branchMembership?.branchId ?? null;
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const tokens = await this.issueSession({
      userId: user.id,
      email: user.email,
      name: user.name,
      organizationId: membership.organizationId,
      companyId,
      branchId,
      ip,
      userAgent,
    });

    this.setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

    await this.prisma.accessLog.create({
      data: {
        userId: user.id,
        event: 'login_success',
        success: true,
        ipAddress: ip,
        userAgent,
        metadata: { organizationId: membership.organizationId },
      },
    });

    return this.buildSessionView(user.id, membership.organizationId, companyId, branchId);
  }

  async logout(ctx: AuthContext, res: Response) {
    await this.prisma.session.updateMany({
      where: { id: ctx.sessionId, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    this.clearAuthCookies(res);
    return { success: true };
  }

  async refresh(refreshToken: string | undefined, res: Response, ip?: string, userAgent?: string) {
    if (!refreshToken) throw new UnauthorizedException('Missing refresh token');

    let payload: JwtRefreshPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtRefreshPayload>(refreshToken, {
        secret: this.config.get<string>('auth.refreshSecret'),
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (payload.typ !== 'refresh') throw new UnauthorizedException('Invalid token type');

    const session = await this.prisma.session.findUnique({ where: { id: payload.sid } });
    if (!session || session.userId !== payload.sub) {
      throw new UnauthorizedException('Session not found');
    }

    const tokenHash = hashToken(refreshToken);
    if (session.refreshTokenHash !== tokenHash) {
      // Reuse detection: revoke all sessions for user
      await this.prisma.session.updateMany({
        where: { userId: session.userId, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    if (session.status !== 'ACTIVE' || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Session expired or revoked');
    }

    const user = await this.prisma.user.findFirst({
      where: { id: session.userId, status: 'ACTIVE', deletedAt: null },
    });
    if (!user) throw new UnauthorizedException('User inactive');

    // Rotate refresh token
    await this.prisma.session.update({
      where: { id: session.id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });

    const tokens = await this.issueSession({
      userId: user.id,
      email: user.email,
      name: user.name,
      organizationId: session.organizationId!,
      companyId: session.companyId,
      branchId: session.branchId,
      ip,
      userAgent,
      replacedSessionId: session.id,
    });

    this.setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
    return this.buildSessionView(
      user.id,
      session.organizationId!,
      session.companyId,
      session.branchId,
    );
  }

  async switchContext(ctx: AuthContext, dto: SwitchContextDto, res: Response) {
    await this.authorization.assertOrganizationAccess(ctx.userId, dto.organizationId);
    if (dto.companyId) {
      await this.authorization.assertCompanyAccess(ctx.userId, dto.organizationId, dto.companyId);
    }
    if (dto.companyId && dto.branchId) {
      await this.authorization.assertBranchAccess(
        ctx.userId,
        dto.organizationId,
        dto.companyId,
        dto.branchId,
      );
    }

    await this.prisma.session.update({
      where: { id: ctx.sessionId },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });

    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    const tokens = await this.issueSession({
      userId: user.id,
      email: user.email,
      name: user.name,
      organizationId: dto.organizationId,
      companyId: dto.companyId ?? null,
      branchId: dto.branchId ?? null,
    });
    this.setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
    return this.buildSessionView(
      user.id,
      dto.organizationId,
      dto.companyId ?? null,
      dto.branchId ?? null,
    );
  }

  async me(ctx: AuthContext) {
    return this.buildSessionView(ctx.userId, ctx.organizationId, ctx.companyId, ctx.branchId);
  }

  async requestPasswordReset(email: string) {
    // Always return success to prevent enumeration
    const user = await this.prisma.user.findFirst({
      where: { email: email.toLowerCase(), deletedAt: null, status: 'ACTIVE' },
    });
    if (user) {
      const token = generateSecureToken(32);
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordResetTokenHash: hashToken(token),
          passwordResetExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      // Email integration placeholder — token would be emailed
      if (process.env.NODE_ENV === 'development') {
        return { success: true, devResetToken: token };
      }
    }
    return { success: true };
  }

  private async issueSession(params: {
    userId: string;
    email: string;
    name: string;
    organizationId: string;
    companyId?: string | null;
    branchId?: string | null;
    ip?: string;
    userAgent?: string;
    replacedSessionId?: string;
  }) {
    const permissions = await this.authorization.resolvePermissions(
      params.userId,
      params.organizationId,
      params.companyId,
      params.branchId,
    );

    const refreshTtl = parseDurationToMs(this.config.get<string>('auth.refreshTtl') || '7d');
    const refreshTtlStr = (this.config.get<string>('auth.refreshTtl') || '7d') as
      | `${number}d`
      | `${number}h`
      | `${number}m`
      | `${number}s`;
    const accessTtlStr = (this.config.get<string>('auth.accessTtl') || '15m') as
      | `${number}d`
      | `${number}h`
      | `${number}m`
      | `${number}s`;

    const refreshToken = await this.jwt.signAsync(
      { sub: params.userId, typ: 'refresh' } satisfies Omit<JwtRefreshPayload, 'sid'>,
      {
        secret: this.config.get<string>('auth.refreshSecret'),
        expiresIn: refreshTtlStr,
      },
    );

    // Create session first without sid in refresh — we need session id
    const session = await this.prisma.session.create({
      data: {
        userId: params.userId,
        organizationId: params.organizationId,
        companyId: params.companyId ?? null,
        branchId: params.branchId ?? null,
        refreshTokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + refreshTtl),
        ipAddress: params.ip,
        userAgent: params.userAgent,
        replacedById: params.replacedSessionId,
      },
    });

    // Re-sign refresh with sid
    const refreshWithSid = await this.jwt.signAsync(
      { sub: params.userId, sid: session.id, typ: 'refresh' } satisfies JwtRefreshPayload,
      {
        secret: this.config.get<string>('auth.refreshSecret'),
        expiresIn: refreshTtlStr,
      },
    );
    await this.prisma.session.update({
      where: { id: session.id },
      data: { refreshTokenHash: hashToken(refreshWithSid) },
    });

    // Permissions stay out of the cookie JWT (browser ~4KB limit); resolved on validateAccessToken.
    const accessPayload: JwtAccessPayload = {
      sub: params.userId,
      sid: session.id,
      email: params.email,
      name: params.name,
      org: params.organizationId,
      company: params.companyId ?? null,
      branch: params.branchId ?? null,
      typ: 'access',
    };

    const accessToken = await this.jwt.signAsync(accessPayload, {
      secret: this.config.get<string>('auth.accessSecret'),
      expiresIn: accessTtlStr,
    });

    return { accessToken, refreshToken: refreshWithSid, sessionId: session.id, permissions };
  }

  async buildSessionView(
    userId: string,
    organizationId: string,
    companyId?: string | null,
    branchId?: string | null,
  ) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
    });
    const company = companyId
      ? await this.prisma.company.findUnique({ where: { id: companyId } })
      : null;
    const branch = branchId
      ? await this.prisma.branch.findUnique({ where: { id: branchId } })
      : null;

    const memberships = await this.prisma.organizationMembership.findMany({
      where: { userId, status: 'ACTIVE' },
      include: { organization: true },
    });

    const access = await this.authorization.resolveAccess(
      userId,
      organizationId,
      companyId,
      branchId,
    );

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        status: user.status,
        isPlatformAdmin: access.isPlatformAdmin,
        permissions: access.permissions,
      },
      context: {
        organizationId: organization.id,
        organizationName: organization.name,
        companyId: company?.id ?? null,
        companyName: company?.tradeName || company?.legalName || null,
        branchId: branch?.id ?? null,
        branchName: branch?.name ?? null,
      },
      organizations: memberships.map((m) => ({
        id: m.organization.id,
        name: m.organization.name,
        slug: m.organization.slug,
      })),
    };
  }

  async validateAccessToken(token: string): Promise<AuthContext> {
    let payload: JwtAccessPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtAccessPayload>(token, {
        secret: this.config.get<string>('auth.accessSecret'),
      });
    } catch {
      throw new UnauthorizedException('Invalid access token');
    }
    if (payload.typ !== 'access') throw new UnauthorizedException('Invalid token type');

    const session = await this.prisma.session.findUnique({ where: { id: payload.sid } });
    if (!session || session.status !== 'ACTIVE' || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Session revoked or expired');
    }

    const organizationId = session.organizationId || payload.org;
    const companyId = session.companyId ?? payload.company ?? null;
    const branchId = session.branchId ?? payload.branch ?? null;
    const access = await this.authorization.resolveAccess(
      payload.sub,
      organizationId,
      companyId,
      branchId,
    );

    return {
      userId: payload.sub,
      email: payload.email,
      name: payload.name,
      sessionId: payload.sid,
      organizationId,
      companyId,
      branchId,
      isPlatformAdmin: access.isPlatformAdmin,
      permissions: access.permissions,
    };
  }

  async hashPassword(password: string) {
    return hashPassword(
      password,
      this.config.get<number>('auth.argon2Memory'),
      this.config.get<number>('auth.argon2Time'),
    );
  }

  private async delay() {
    await new Promise((r) => setTimeout(r, 80 + Math.floor(Math.random() * 120)));
  }
}

export { ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE };
