import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import Redis from 'ioredis';

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtUnix: number;
  backend: 'redis' | 'memory_fallback';
}

/**
 * Atomic Redis Sliding Window (ZSET + Lua) rate limiter.
 * Prevents fixed-window boundary bursts (2x bypass at :59/:01) and non-atomic INCR/EXPIRE races.
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local nowMs = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', nowMs - windowMs)
local count = redis.call('ZCARD', key)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local resetMs = nowMs + windowMs
  if oldest and oldest[2] then
    resetMs = tonumber(oldest[2]) + windowMs
  end
  redis.call('PEXPIRE', key, windowMs + 5000)
  return {0, count, 0, math.ceil(resetMs / 1000)}
end

redis.call('ZADD', key, nowMs, member)
redis.call('PEXPIRE', key, windowMs + 5000)
local nextCount = count + 1
return {1, nextCount, math.max(0, limit - nextCount), math.ceil((nowMs + windowMs) / 1000)}
`;

@Injectable()
export class IntegrationRateLimitService implements OnModuleDestroy {
  private readonly logger = new Logger(IntegrationRateLimitService.name);
  private redis: Redis | null = null;
  private readonly memoryWindows = new Map<string, number[]>();
  private readonly isProduction: boolean;

  constructor(private readonly config: ConfigService) {
    const nodeEnv =
      this.config.get<string>('app.nodeEnv') || process.env.NODE_ENV || 'development';
    this.isProduction = nodeEnv === 'production';

    const redisUrl = this.config.get<string>('redis.url') || process.env.REDIS_URL;
    if (redisUrl) {
      try {
        this.redis = new Redis(redisUrl, {
          maxRetriesPerRequest: 1,
          lazyConnect: true,
          enableOfflineQueue: false,
        });
        this.redis.on('error', (err) => {
          this.logger.debug(`Redis rate-limit error: ${err.message}`);
        });
      } catch {
        this.redis = null;
      }
    } else if (this.isProduction) {
      this.logger.error(
        'REDIS_URL não configurado em produção; chamadas de integração sujeitas a rate limit serão recusadas.',
      );
    }
  }

  async onModuleDestroy() {
    if (this.redis) {
      try {
        await this.redis.quit();
      } catch {
        this.redis.disconnect();
      }
    }
  }

  async consume(
    organizationId: string,
    appId: string,
    limitPerMinute: number,
  ): Promise<RateLimitCheckResult> {
    return this.consumeKey(
      `core:int:rl:sw:${organizationId}:${appId}`,
      limitPerMinute,
      60_000,
    );
  }

  async consumeTokenEndpoint(
    clientId: string,
    limitPerMinute = 60,
  ): Promise<RateLimitCheckResult> {
    return this.consumeKey(
      `core:int:rl:oauth:${clientId}`,
      limitPerMinute,
      60_000,
    );
  }

  private async consumeKey(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<RateLimitCheckResult> {
    const nowMs = Date.now();
    const member = `${nowMs}:${crypto.randomUUID()}`;

    if (this.redis) {
      try {
        if (this.redis.status === 'wait') {
          await this.redis.connect();
        }
        const raw = (await this.redis.eval(
          SLIDING_WINDOW_LUA,
          1,
          key,
          String(nowMs),
          String(windowMs),
          String(limit),
          member,
        )) as [number, number, number, number];

        if (Array.isArray(raw) && raw.length >= 4) {
          return {
            allowed: Number(raw[0]) === 1,
            limit,
            remaining: Number(raw[2]),
            resetAtUnix: Number(raw[3]),
            backend: 'redis',
          };
        }
        throw new Error('Invalid Redis sliding-window response');
      } catch (err) {
        if (this.isProduction) {
          this.logger.error(
            `Redis rate limiter indisponível em produção (${err instanceof Error ? err.message : 'unknown'}). Operação negada.`,
          );
          throw new ServiceUnavailableException(
            'Serviço de controle de taxa distribuído indisponível. Tente novamente em instantes.',
          );
        }
        this.logger.warn(
          `Redis sliding-window unavailable in non-production, falling back to local memory window: ${err instanceof Error ? err.message : 'unknown'}`,
        );
      }
    } else if (this.isProduction) {
      throw new ServiceUnavailableException(
        'Redis obrigatório para rate limiting de integrações em produção.',
      );
    }

    // Non-production fallback preserves exact sliding-window semantics per process
    const cutoff = nowMs - windowMs;
    const timestamps = (this.memoryWindows.get(key) || []).filter((ts) => ts > cutoff);
    if (timestamps.length >= limit) {
      this.memoryWindows.set(key, timestamps);
      const oldest = timestamps[0] ?? nowMs;
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAtUnix: Math.ceil((oldest + windowMs) / 1000),
        backend: 'memory_fallback',
      };
    }

    timestamps.push(nowMs);
    this.memoryWindows.set(key, timestamps);
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - timestamps.length),
      resetAtUnix: Math.ceil((nowMs + windowMs) / 1000),
      backend: 'memory_fallback',
    };
  }
}
