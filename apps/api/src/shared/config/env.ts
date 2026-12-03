import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

/**
 * TRUST_PROXY: which proxies may set the client IP via `X-Forwarded-For`.
 * `false` (default) trusts none; an integer is a hop count; otherwise a comma-separated list of
 * trusted proxy IPs/CIDRs. A blanket `true` is rejected: it lets any client spoof its IP.
 */
const TrustProxySchema = z
  .string()
  .default('false')
  .transform((value, ctx): boolean | number | string[] => {
    const raw = value.trim();
    if (raw === '' || raw === 'false') return false;
    if (raw === 'true') {
      ctx.addIssue({
        code: 'custom',
        message: 'Use a hop count or a list of trusted proxy IPs/CIDRs; "true" trusts every client',
      });
      return z.NEVER;
    }
    if (/^\d+$/.test(raw)) return Number(raw);
    const entries = raw
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (!entries.every((entry) => /^[0-9a-fA-F:.]+(\/\d{1,3})?$/.test(entry))) {
      ctx.addIssue({ code: 'custom', message: 'Must be a hop count or a list of IPs/CIDRs' });
      return z.NEVER;
    }
    return entries;
  });

const EnvSchema = z.object({
  // No default: production-safe behavior depends on it, so a deployment that forgets it must not
  // silently run as development.
  NODE_ENV: z.enum(['development', 'test', 'production'], {
    error: (issue) =>
      issue.input === undefined ? 'Required: set it to development, test or production' : undefined,
  }),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3333),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  LOG_PRETTY: z.stringbool().optional(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'Must be a postgres:// URL' }),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  // Defaults to on outside production; production requires an explicit OPENAPI_ENABLED=true.
  OPENAPI_ENABLED: z.stringbool().optional(),
  RATE_LIMIT_ENABLED: z.stringbool().default(true),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  TRUST_PROXY: TrustProxySchema,
  APP_VERSION: z.string().optional(),
  npm_package_version: z.string().optional(),
});

export type LogLevel = (typeof LOG_LEVELS)[number];

/** Typed, validated application configuration. The rest of the code never reads `process.env`. */
export interface AppConfig {
  env: 'development' | 'test' | 'production';
  version: string;
  server: { host: string; port: number };
  log: { level: LogLevel; pretty: boolean };
  database: { url: string; poolMax: number };
  cors: { origins: string[] };
  openapi: { enabled: boolean };
  rateLimit: { enabled: boolean; max: number; windowSeconds: number };
  /** Passed to Fastify's `trustProxy`: false, a hop count, or trusted proxy IPs/CIDRs. */
  trustProxy: boolean | number | string[];
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    throw new ConfigError(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  const env = result.data;

  return {
    env: env.NODE_ENV,
    version: env.APP_VERSION ?? env.npm_package_version ?? '0.0.0',
    server: { host: env.HOST, port: env.PORT },
    log: { level: env.LOG_LEVEL, pretty: env.LOG_PRETTY ?? env.NODE_ENV === 'development' },
    database: { url: env.DATABASE_URL, poolMax: env.DATABASE_POOL_MAX },
    cors: { origins: env.CORS_ORIGINS },
    openapi: { enabled: env.OPENAPI_ENABLED ?? env.NODE_ENV !== 'production' },
    rateLimit: {
      enabled: env.RATE_LIMIT_ENABLED,
      max: env.RATE_LIMIT_MAX,
      windowSeconds: env.RATE_LIMIT_WINDOW_SECONDS,
    },
    trustProxy: env.TRUST_PROXY,
  };
}
