import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().default('CORE'),
  APP_URL: z.string().default('http://localhost:5173'),
  API_URL: z.string().default('http://localhost:3000'),
  API_PREFIX: z.string().default('api/v1'),
  API_PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_PASSWORD: z.string().optional().default(''),
  MINIO_ENDPOINT: z.string().default('localhost'),
  MINIO_PORT: z.coerce.number().default(9000),
  MINIO_ACCESS_KEY: z.string().min(1),
  MINIO_SECRET_KEY: z.string().min(1),
  MINIO_BUCKET: z.string().default('core-files'),
  MINIO_USE_SSL: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('7d'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  ARGON2_MEMORY_COST: z.coerce.number().default(65536),
  ARGON2_TIME_COST: z.coerce.number().default(3),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().default(15),
  CSRF_SECRET: z.string().min(16),
  WORKER_INTERNAL_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
    .refine((v) => v === undefined || v.length >= 32, {
      message: 'WORKER_INTERNAL_SECRET must be at least 32 characters when configured',
    }),
  WORKER_HMAC_LEGACY_FALLBACK: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  INTEGRATION_ENCRYPTION_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
    .refine((v) => v === undefined || v.length >= 32, {
      message: 'INTEGRATION_ENCRYPTION_KEY must be at least 32 characters when configured',
    }),
  INTEGRATION_TOKEN_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
    .refine((v) => v === undefined || v.length >= 32, {
      message: 'INTEGRATION_TOKEN_SECRET must be at least 32 characters when configured',
    }),
  INTEGRATION_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  INTEGRATION_ALLOW_PRIVATE_WEBHOOKS: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  INTEGRATION_WEBHOOK_TIMEOUT_MAX_MS: z.coerce.number().int().min(1000).max(30000).default(15000),
  CORE_DEPLOYMENT_MODE: z.enum(['SAAS', 'ENTERPRISE_DEDICATED']).default('SAAS'),
  CORE_INSTALLATION_KEY: z.string().min(3).max(120).default('core-saas-primary'),
  CORE_VERSION: z.string().min(3).max(32).default('1.15.0'),
  CONTROL_PLANE_URL: z.string().optional().default(''),
  CONTROL_PLANE_LICENSE_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
    .refine((v) => v === undefined || v.length >= 32, {
      message: 'CONTROL_PLANE_LICENSE_SECRET must be at least 32 characters when configured',
    }),
  CONTROL_PLANE_LICENSE_PREVIOUS_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
    .refine((v) => v === undefined || v.length >= 32, {
      message: 'CONTROL_PLANE_LICENSE_PREVIOUS_SECRET must be at least 32 characters when configured',
    }),
  CONTROL_PLANE_LICENSE_KEY_ID: z.string().min(3).max(64).default('cp-key-v1'),
  LICENSE_GRACE_PERIOD_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  ENTITLEMENT_CACHE_TTL_SECONDS: z.coerce.number().int().min(5).max(3600).default(60),
  ENTITLEMENT_LEGACY_FALLBACK: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  LOG_LEVEL: z.string().default('info'),
  LOG_FORMAT: z.enum(['pretty', 'json']).default('pretty'),
  SEED_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const data = parsed.data;
  if (data.NODE_ENV === 'production') {
    if (data.WORKER_INTERNAL_SECRET && data.WORKER_INTERNAL_SECRET === data.JWT_ACCESS_SECRET) {
      throw new Error('Invalid environment configuration: WORKER_INTERNAL_SECRET must differ from JWT_ACCESS_SECRET in production');
    }
    if (data.INTEGRATION_TOKEN_SECRET && data.INTEGRATION_TOKEN_SECRET === data.JWT_ACCESS_SECRET) {
      throw new Error('Invalid environment configuration: INTEGRATION_TOKEN_SECRET must differ from JWT_ACCESS_SECRET in production');
    }
    if (data.CONTROL_PLANE_LICENSE_SECRET && data.CONTROL_PLANE_LICENSE_SECRET === data.JWT_ACCESS_SECRET) {
      throw new Error('Invalid environment configuration: CONTROL_PLANE_LICENSE_SECRET must differ from JWT_ACCESS_SECRET in production');
    }
    if (data.CORE_DEPLOYMENT_MODE === 'ENTERPRISE_DEDICATED' && !data.CONTROL_PLANE_LICENSE_SECRET) {
      throw new Error('Invalid environment configuration: CONTROL_PLANE_LICENSE_SECRET is required for ENTERPRISE_DEDICATED in production');
    }
  }
  return data;
}
