import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { Request, Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { verifyClientSecret } from './integration-crypto.util';
import { IntegrationRateLimitService } from './integration-rate-limit.service';
import { INTEGRATION_SCOPES_KEY } from './integration-scopes.decorator';

export interface IntegrationAuthContext {
  organizationId: string;
  appId: string;
  appName: string;
  credentialId: string;
  clientId: string;
  scopes: string[];
  authMethod: 'OAUTH_CLIENT_CREDENTIALS' | 'API_KEY_PAIR';
  correlationId: string;
}

export interface IntegrationJwtPayload {
  sub: string;
  org: string;
  app: string;
  cred: string;
  scopes: string[];
  typ: 'integration_access';
  aud: 'core-integrations-api';
}

export function resolveIntegrationTokenSecret(config: ConfigService): string {
  const dedicated =
    config.get<string>('integrations.tokenSecret') ||
    process.env.INTEGRATION_TOKEN_SECRET?.trim() ||
    '';
  if (dedicated && dedicated.length >= 32) {
    return dedicated;
  }
  const nodeEnv = config.get<string>('app.nodeEnv') || process.env.NODE_ENV || 'development';
  if (nodeEnv === 'production') {
    throw new UnauthorizedException('INTEGRATION_TOKEN_SECRET não configurado em produção.');
  }
  const csrf = config.get<string>('auth.csrfSecret') || process.env.CSRF_SECRET || 'core-dev-csrf';
  return crypto
    .createHash('sha256')
    .update(`core:integrations:oauth-jwt:${csrf}`, 'utf8')
    .digest('hex');
}

@Injectable()
export class IntegrationAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly rateLimit: IntegrationRateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<
      Request & { integrationAuth?: IntegrationAuthContext; id?: string }
    >();
    const res = context.switchToHttp().getResponse<Response>();
    const startMs = Date.now();
    const correlationId =
      (typeof req.headers['x-correlation-id'] === 'string' && req.headers['x-correlation-id']) ||
      (typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id']) ||
      req.id ||
      crypto.randomUUID();
    res.setHeader('X-Correlation-Id', correlationId);

    const requiredScopes =
      this.reflector.getAllAndOverride<string[]>(INTEGRATION_SCOPES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || [];

    let authCtx: IntegrationAuthContext | null = null;
    let errorCode: string | undefined;

    try {
      const authHeader = req.headers.authorization || '';
      const clientIdHeader =
        typeof req.headers['x-core-client-id'] === 'string'
          ? req.headers['x-core-client-id'].trim()
          : '';
      const clientSecretHeader =
        typeof req.headers['x-core-client-secret'] === 'string'
          ? req.headers['x-core-client-secret'].trim()
          : '';

      if (authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        let payload: IntegrationJwtPayload;
        try {
          payload = await this.jwt.verifyAsync<IntegrationJwtPayload>(token, {
            secret: resolveIntegrationTokenSecret(this.config),
          });
        } catch {
          errorCode = 'INVALID_INTEGRATION_TOKEN';
          throw new UnauthorizedException('Token de integração inválido ou expirado.');
        }

        if (payload.typ !== 'integration_access' || payload.aud !== 'core-integrations-api') {
          errorCode = 'INVALID_TOKEN_AUDIENCE';
          throw new UnauthorizedException(
            'Credenciais humanas não são aceitas na API pública de integrações.',
          );
        }

        const credential = await this.prisma.integrationCredential.findUnique({
          where: { id: payload.cred },
          include: { app: true },
        });
        if (
          !credential ||
          credential.status !== 'ACTIVE' ||
          (credential.expiresAt && credential.expiresAt < new Date()) ||
          credential.app.status !== 'ACTIVE'
        ) {
          errorCode = 'CREDENTIAL_INACTIVE';
          throw new UnauthorizedException('Credencial ou aplicação de integração suspensa/revogada.');
        }

        const effectiveScopes = credential.scopes.filter(
          (s) => credential.app.allowedScopes.includes(s) && payload.scopes.includes(s),
        );
        authCtx = {
          organizationId: credential.organizationId,
          appId: credential.appId,
          appName: credential.app.name,
          credentialId: credential.id,
          clientId: credential.clientId,
          scopes: effectiveScopes,
          authMethod: 'OAUTH_CLIENT_CREDENTIALS',
          correlationId,
        };
      } else if (
        (clientIdHeader && clientSecretHeader) ||
        authHeader.startsWith('ApiKey ')
      ) {
        let clientId = clientIdHeader;
        let clientSecret = clientSecretHeader;
        if (!clientId && authHeader.startsWith('ApiKey ')) {
          const rawPair = authHeader.slice(7).trim();
          const dotIdx = rawPair.indexOf('.');
          if (dotIdx > 0) {
            clientId = rawPair.slice(0, dotIdx);
            clientSecret = rawPair.slice(dotIdx + 1);
          }
        }

        if (!clientId || !clientSecret) {
          errorCode = 'MISSING_CREDENTIALS';
          throw new UnauthorizedException('Credenciais de integração ausentes.');
        }

        const credential = await this.prisma.integrationCredential.findUnique({
          where: { clientId },
          include: { app: true },
        });
        if (
          !credential ||
          !verifyClientSecret(clientSecret, credential.secretHash) ||
          credential.status !== 'ACTIVE' ||
          (credential.expiresAt && credential.expiresAt < new Date()) ||
          credential.app.status !== 'ACTIVE'
        ) {
          errorCode = 'INVALID_CREDENTIALS';
          throw new UnauthorizedException('Credenciais de integração inválidas, revogadas ou suspensas.');
        }

        const effectiveScopes = credential.scopes.filter((s) =>
          credential.app.allowedScopes.includes(s),
        );
        authCtx = {
          organizationId: credential.organizationId,
          appId: credential.appId,
          appName: credential.app.name,
          credentialId: credential.id,
          clientId: credential.clientId,
          scopes: effectiveScopes,
          authMethod: 'API_KEY_PAIR',
          correlationId,
        };
      } else {
        errorCode = 'UNAUTHENTICATED';
        throw new UnauthorizedException(
          'Autenticação obrigatória via Bearer Token (Client Credentials) ou X-Core-Client-Id/X-Core-Client-Secret.',
        );
      }

      // Never trust client-supplied organizationId overrides
      const headerOrg =
        typeof req.headers['x-organization-id'] === 'string'
          ? req.headers['x-organization-id'].trim()
          : '';
      const queryOrg =
        typeof req.query?.organizationId === 'string' ? req.query.organizationId.trim() : '';
      if (
        (headerOrg && headerOrg !== authCtx.organizationId) ||
        (queryOrg && queryOrg !== authCtx.organizationId)
      ) {
        errorCode = 'CROSS_ORG_FORBIDDEN';
        throw new ForbiddenException(
          'Acesso negado: organização solicitada diverge da organização proprietária da credencial.',
        );
      }

      // Rate limit per application & organization
      const appRecord = await this.prisma.integrationApp.findUnique({
        where: { id: authCtx.appId },
        select: { rateLimitPerMinute: true },
      });
      const limitPerMinute = appRecord?.rateLimitPerMinute ?? 120;
      const rl = await this.rateLimit.consume(authCtx.organizationId, authCtx.appId, limitPerMinute);
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
      res.setHeader('X-RateLimit-Reset', String(rl.resetAtUnix));
      res.setHeader('X-RateLimit-Policy', `${rl.limit};w=60;policy=sliding-window`);
      if (!rl.allowed) {
        errorCode = 'RATE_LIMIT_EXCEEDED';
        const retryAfter = Math.max(1, rl.resetAtUnix - Math.floor(Date.now() / 1000));
        res.setHeader('Retry-After', String(retryAfter));
        throw new HttpException(
          'Limite de requisições da aplicação excedido. Aguarde a próxima janela.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      // Default-deny scope enforcement
      if (requiredScopes.length > 0) {
        const missing = requiredScopes.filter((scope) => !authCtx!.scopes.includes(scope));
        if (missing.length > 0) {
          errorCode = 'INSUFFICIENT_SCOPE';
          throw new ForbiddenException(
            `Escopo insuficiente para esta operação. Requerido: ${missing.join(', ')}`,
          );
        }
      }

      req.integrationAuth = authCtx;

      // Update lastUsedAt asynchronously (non-blocking)
      void this.prisma.integrationCredential
        .update({ where: { id: authCtx.credentialId }, data: { lastUsedAt: new Date() } })
        .catch(() => undefined);
      void this.prisma.integrationApp
        .update({ where: { id: authCtx.appId }, data: { lastUsedAt: new Date() } })
        .catch(() => undefined);

      // Persist structured API access audit log after response completes
      res.once('finish', () => {
        if (!authCtx) return;
        const latencyMs = Math.max(0, Date.now() - startMs);
        void this.prisma.integrationApiRequestLog
          .create({
            data: {
              organizationId: authCtx.organizationId,
              appId: authCtx.appId,
              credentialId: authCtx.credentialId,
              correlationId,
              method: req.method.toUpperCase().slice(0, 12),
              path: (req.originalUrl || req.url).split('?')[0].slice(0, 300),
              statusCode: res.statusCode,
              latencyMs,
              scopesEvaluated: requiredScopes,
              ipAddress: (req.ip || '').slice(0, 64) || null,
              userAgent: (req.headers['user-agent'] || '').toString().slice(0, 255) || null,
              errorCode: res.statusCode >= 400 ? errorCode || `HTTP_${res.statusCode}` : null,
            },
          })
          .catch(() => undefined);
      });

      return true;
    } catch (err) {
      if (authCtx) {
        const latencyMs = Math.max(0, Date.now() - startMs);
        const statusCode = err instanceof HttpException ? err.getStatus() : 500;
        void this.prisma.integrationApiRequestLog
          .create({
            data: {
              organizationId: authCtx.organizationId,
              appId: authCtx.appId,
              credentialId: authCtx.credentialId,
              correlationId,
              method: req.method.toUpperCase().slice(0, 12),
              path: (req.originalUrl || req.url).split('?')[0].slice(0, 300),
              statusCode,
              latencyMs,
              scopesEvaluated: requiredScopes,
              ipAddress: (req.ip || '').slice(0, 64) || null,
              userAgent: (req.headers['user-agent'] || '').toString().slice(0, 255) || null,
              errorCode: errorCode || `HTTP_${statusCode}`,
            },
          })
          .catch(() => undefined);
      }
      throw err;
    }
  }
}
