import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.js';

const DATABASE_URL = 'postgres://tms:tms@localhost:5432/tms';

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig({ DATABASE_URL });

    expect(config).toMatchObject({
      env: 'development',
      server: { host: '0.0.0.0', port: 3333 },
      log: { level: 'info', pretty: true },
      database: { url: DATABASE_URL, poolMax: 10 },
      cors: { origins: ['http://localhost:3000'] },
      openapi: { enabled: true },
    });
  });

  it('coerces and parses string values', () => {
    const config = loadConfig({
      DATABASE_URL,
      NODE_ENV: 'production',
      PORT: '8080',
      OPENAPI_ENABLED: 'false',
      CORS_ORIGINS: 'https://a.example, https://b.example',
    });

    expect(config.server.port).toBe(8080);
    expect(config.log.pretty).toBe(false);
    expect(config.openapi.enabled).toBe(false);
    expect(config.cors.origins).toEqual(['https://a.example', 'https://b.example']);
  });

  it.each(['development', 'test'] as const)('enables OpenAPI by default in %s', (NODE_ENV) => {
    expect(loadConfig({ DATABASE_URL, NODE_ENV }).openapi.enabled).toBe(true);
  });

  it('disables OpenAPI by default in production', () => {
    expect(loadConfig({ DATABASE_URL, NODE_ENV: 'production' }).openapi.enabled).toBe(false);
  });

  it('lets an explicit OPENAPI_ENABLED override the environment default', () => {
    const production = { DATABASE_URL, NODE_ENV: 'production' } as const;

    expect(loadConfig({ ...production, OPENAPI_ENABLED: 'true' }).openapi.enabled).toBe(true);
    expect(loadConfig({ DATABASE_URL, OPENAPI_ENABLED: 'false' }).openapi.enabled).toBe(false);
  });

  it('fails fast with a readable message on invalid configuration', () => {
    expect(() => loadConfig({ DATABASE_URL: 'mysql://nope', PORT: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });
});
