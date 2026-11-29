import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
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
  };
}
