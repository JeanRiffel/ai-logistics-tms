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

const DATABASE_SSL_MODES = ['disable', 'require', 'verify-full'] as const;
/** `sslmode` values (or `ssl=true`) that guarantee an encrypted connection. */
const ENCRYPTED_URL_SSL_MODES = ['require', 'verify-ca', 'verify-full', 'true'];

export type DatabaseSslMode = (typeof DATABASE_SSL_MODES)[number];

/** Whether the connection will be encrypted. `DATABASE_SSL` wins over the URL, as in postgres.js. */
function usesDatabaseTls(url: string, override: DatabaseSslMode | undefined): boolean {
  if (override !== undefined) return override !== 'disable';
  const query = new URL(url).searchParams;
  return ENCRYPTED_URL_SSL_MODES.includes(query.get('sslmode') ?? query.get('ssl') ?? '');
}

const EnvSchema = z.object({
  // No default: production-safe behavior depends on it, so a deployment that forgets it must not
  // silently run as development.
  NODE_ENV: z.enum(['development', 'test', 'production'], {
    error: (issue) =>
      issue.input === undefined ? 'Required: set it to development, test or production' : undefined,
  }),
  // Loopback by default: the API has no authentication yet. Containers must set HOST=0.0.0.0.
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3333),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  LOG_PRETTY: z.stringbool().optional(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'Must be a postgres:// URL' }),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  // Overrides the URL's `sslmode`. Production requires an encrypted connection.
  DATABASE_SSL: z.enum(DATABASE_SSL_MODES).optional(),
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
  // The API has no authentication yet; production must acknowledge that explicitly.
  ALLOW_UNAUTHENTICATED_API: z.stringbool().default(false),
  // Encrypts the carriers' tracking signing secrets (ADR-008): 32 bytes as 64 hex characters.
  TRACKING_SECRET_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'Must be 64 hexadecimal characters (32 bytes)')
    .optional(),
  TRACKING_UNMATCHED_LIMIT: z.coerce.number().int().positive().default(1000),
  TRACKING_UNMATCHED_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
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
  /** `ssl` is set only when `DATABASE_SSL` is; otherwise the URL decides. */
  database: { url: string; poolMax: number; ssl?: DatabaseSslMode };
  cors: { origins: string[] };
  openapi: { enabled: boolean };
  rateLimit: { enabled: boolean; max: number; windowSeconds: number };
  tracking: {
    /** Hex key that encrypts the carriers' signing secrets. */
    secretKey: string;
    /** Unmatched events accepted per carrier in 24 hours. */
    unmatchedLimit: number;
    unmatchedRetentionDays: number;
  };
  /** Passed to Fastify's `trustProxy`: false, a hop count, or trusted proxy IPs/CIDRs. */
  trustProxy: boolean | number | string[];
}

/** Public, so it protects nothing: for development and tests only. Production requires its own. */
const DEVELOPMENT_TRACKING_SECRET_KEY = '00'.repeat(32);

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    throw new ConfigError(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  const env = result.data;
  if (env.NODE_ENV === 'production' && !usesDatabaseTls(env.DATABASE_URL, env.DATABASE_SSL)) {
    throw new ConfigError(
      'Invalid environment configuration:\n' +
        'Production requires TLS for the database: set DATABASE_SSL to "require" or ' +
        '"verify-full", or add sslmode=require to DATABASE_URL.',
    );
  }
  if (env.NODE_ENV === 'production' && !env.ALLOW_UNAUTHENTICATED_API) {
    throw new ConfigError(
      'Invalid environment configuration:\n' +
        'The API has no authentication yet: every caller can read and change all data. ' +
        'Set ALLOW_UNAUTHENTICATED_API=true to run it in production anyway.',
    );
  }

  if (env.NODE_ENV === 'production' && !env.TRACKING_SECRET_KEY) {
    throw new ConfigError(
      'Invalid environment configuration:\n' +
        'Production requires TRACKING_SECRET_KEY (for example `openssl rand -hex 32`).',
    );
  }

  return {
    env: env.NODE_ENV,
    version: env.APP_VERSION ?? env.npm_package_version ?? '0.0.0',
    server: { host: env.HOST, port: env.PORT },
    log: { level: env.LOG_LEVEL, pretty: env.LOG_PRETTY ?? env.NODE_ENV === 'development' },
    database: {
      url: env.DATABASE_URL,
      poolMax: env.DATABASE_POOL_MAX,
      ...(env.DATABASE_SSL && { ssl: env.DATABASE_SSL }),
    },
    cors: { origins: env.CORS_ORIGINS },
    openapi: { enabled: env.OPENAPI_ENABLED ?? env.NODE_ENV !== 'production' },
    rateLimit: {
      enabled: env.RATE_LIMIT_ENABLED,
      max: env.RATE_LIMIT_MAX,
      windowSeconds: env.RATE_LIMIT_WINDOW_SECONDS,
    },
    trustProxy: env.TRUST_PROXY,
    tracking: {
      secretKey: env.TRACKING_SECRET_KEY ?? DEVELOPMENT_TRACKING_SECRET_KEY,
      unmatchedLimit: env.TRACKING_UNMATCHED_LIMIT,
      unmatchedRetentionDays: env.TRACKING_UNMATCHED_RETENTION_DAYS,
    },
  };
}

/** The secret `pnpm tracking:send` signs with, when it plays a carrier (ADR-008). */
export function loadCarrierSecret(source: NodeJS.ProcessEnv = process.env): string | undefined {
  return source.CARRIER_SECRET;
}

/** The password `pnpm users:*` sets; when unset, one is generated and printed once. */
export function loadUserPassword(source: NodeJS.ProcessEnv = process.env): string | undefined {
  return source.USER_PASSWORD;
}
