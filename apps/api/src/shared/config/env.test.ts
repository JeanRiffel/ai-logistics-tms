import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.js';

const DATABASE_URL = 'postgres://tms:tms@localhost:5432/tms';
/** The smallest valid environment. */
const KEY = 'ef'.repeat(32);
const BASE = { NODE_ENV: 'development', DATABASE_URL };

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig(BASE);

    expect(config).toMatchObject({
      env: 'development',
      server: { host: '127.0.0.1', port: 3333 },
      log: { level: 'info', pretty: true },
      database: { url: DATABASE_URL, poolMax: 10 },
      cors: { origins: ['http://localhost:3000'] },
      openapi: { enabled: true },
      rateLimit: { enabled: true, max: 100, windowSeconds: 60 },
      trustProxy: false,
    });
  });

  it('coerces and parses string values', () => {
    const config = loadConfig({
      DATABASE_URL,
      NODE_ENV: 'production',
      DATABASE_SSL: 'require',
      ALLOW_UNAUTHENTICATED_API: 'true',
      TRACKING_SECRET_KEY: KEY,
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
    const config = loadConfig({
      DATABASE_URL,
      NODE_ENV: 'production',
      DATABASE_SSL: 'require',
      ALLOW_UNAUTHENTICATED_API: 'true',
      TRACKING_SECRET_KEY: KEY,
    });
    expect(config.openapi.enabled).toBe(false);
  });

  it('lets an explicit OPENAPI_ENABLED override the environment default', () => {
    const production = {
      DATABASE_URL,
      NODE_ENV: 'production',
      DATABASE_SSL: 'require',
      ALLOW_UNAUTHENTICATED_API: 'true',
      TRACKING_SECRET_KEY: KEY,
    } as const;

    expect(loadConfig({ ...production, OPENAPI_ENABLED: 'true' }).openapi.enabled).toBe(true);
    expect(loadConfig({ ...BASE, OPENAPI_ENABLED: 'false' }).openapi.enabled).toBe(false);
  });

  it('parses rate limit settings', () => {
    const config = loadConfig({
      ...BASE,
      RATE_LIMIT_ENABLED: 'false',
      RATE_LIMIT_MAX: '20',
      RATE_LIMIT_WINDOW_SECONDS: '10',
    });

    expect(config.rateLimit).toEqual({ enabled: false, max: 20, windowSeconds: 10 });
  });

  it.each(['0', '-1', 'abc'])('rejects RATE_LIMIT_MAX=%s', (RATE_LIMIT_MAX) => {
    expect(() => loadConfig({ ...BASE, RATE_LIMIT_MAX })).toThrow(/RATE_LIMIT_MAX/);
  });

  it.each([
    ['1', 1],
    ['10.0.0.0/8, 127.0.0.1', ['10.0.0.0/8', '127.0.0.1']],
    ['false', false],
  ])('parses TRUST_PROXY=%s', (TRUST_PROXY, expected) => {
    expect(loadConfig({ ...BASE, TRUST_PROXY }).trustProxy).toEqual(expected);
  });

  it.each(['true', 'nonsense'])('rejects TRUST_PROXY=%s', (TRUST_PROXY) => {
    expect(() => loadConfig({ ...BASE, TRUST_PROXY })).toThrow(/TRUST_PROXY/);
  });

  it('fails fast with a readable message on invalid configuration', () => {
    expect(() => loadConfig({ ...BASE, DATABASE_URL: 'mysql://nope', PORT: 'abc' })).toThrow(
      ConfigError,
    );
    expect(() => loadConfig({ NODE_ENV: 'development' })).toThrow(/DATABASE_URL/);
  });

  it.each([undefined, ''])('refuses to start when NODE_ENV is %j', (NODE_ENV) => {
    expect(() => loadConfig({ DATABASE_URL, NODE_ENV })).toThrow(ConfigError);
    expect(() => loadConfig({ DATABASE_URL, NODE_ENV })).toThrow(/NODE_ENV/);
  });

  it.each(['development', 'test', 'production'])('keeps an explicit NODE_ENV=%s', (NODE_ENV) => {
    const env = {
      DATABASE_URL,
      NODE_ENV,
      DATABASE_SSL: 'require',
      ALLOW_UNAUTHENTICATED_API: 'true',
      TRACKING_SECRET_KEY: KEY,
    };
    expect(loadConfig(env).env).toBe(NODE_ENV);
  });

  describe('bind address', () => {
    const production = {
      DATABASE_URL,
      NODE_ENV: 'production',
      DATABASE_SSL: 'require',
      ALLOW_UNAUTHENTICATED_API: 'true',
      TRACKING_SECRET_KEY: KEY,
    };

    it.each([BASE, { ...BASE, NODE_ENV: 'test' }, production])(
      'defaults HOST to loopback (%j)',
      (source) => {
        expect(loadConfig(source).server.host).toBe('127.0.0.1');
      },
    );

    it('binds every interface only when HOST is set explicitly', () => {
      expect(loadConfig({ ...BASE, HOST: '0.0.0.0' }).server.host).toBe('0.0.0.0');
      expect(loadConfig({ ...production, HOST: '0.0.0.0' }).server.host).toBe('0.0.0.0');
    });
  });

  describe('unauthenticated API in production', () => {
    const production = {
      DATABASE_URL,
      NODE_ENV: 'production',
      DATABASE_SSL: 'require',
      TRACKING_SECRET_KEY: KEY,
    };

    it.each([{}, { ALLOW_UNAUTHENTICATED_API: 'false' }])(
      'refuses to start without ALLOW_UNAUTHENTICATED_API=true (%j)',
      (overrides) => {
        expect(() => loadConfig({ ...production, ...overrides })).toThrow(ConfigError);
        expect(() => loadConfig({ ...production, ...overrides })).toThrow(
          /no authentication yet.*ALLOW_UNAUTHENTICATED_API=true/s,
        );
      },
    );

    it('starts when ALLOW_UNAUTHENTICATED_API=true', () => {
      expect(() => loadConfig({ ...production, ALLOW_UNAUTHENTICATED_API: 'true' })).not.toThrow();
    });

    it('does not require the flag outside production', () => {
      expect(() => loadConfig(BASE)).not.toThrow();
      expect(() => loadConfig({ ...BASE, NODE_ENV: 'test' })).not.toThrow();
    });
  });

  describe('database TLS', () => {
    const production = {
      NODE_ENV: 'production',
      DATABASE_URL,
      ALLOW_UNAUTHENTICATED_API: 'true',
      TRACKING_SECRET_KEY: KEY,
    };

    it('is optional outside production and leaves the URL in charge', () => {
      expect(loadConfig(BASE).database).not.toHaveProperty('ssl');
      expect(loadConfig({ ...BASE, DATABASE_SSL: 'disable' }).database.ssl).toBe('disable');
    });

    it.each([
      [{}],
      [{ DATABASE_SSL: 'disable' }],
      [{ DATABASE_URL: `${DATABASE_URL}?sslmode=disable` }],
      [{ DATABASE_URL: `${DATABASE_URL}?sslmode=prefer` }],
      [{ DATABASE_URL: `${DATABASE_URL}?sslmode=require`, DATABASE_SSL: 'disable' }],
    ])('refuses to start in production without TLS (%j)', (overrides) => {
      expect(() => loadConfig({ ...production, ...overrides })).toThrow(ConfigError);
      expect(() => loadConfig({ ...production, ...overrides })).toThrow(/DATABASE_SSL/);
    });

    it.each([
      [{ DATABASE_SSL: 'require' }],
      [{ DATABASE_SSL: 'verify-full' }],
      [{ DATABASE_URL: `${DATABASE_URL}?sslmode=require` }],
      [{ DATABASE_URL: `${DATABASE_URL}?sslmode=verify-full` }],
      [{ DATABASE_URL: `${DATABASE_URL}?ssl=true` }],
    ])('starts in production with TLS (%j)', (overrides) => {
      expect(() => loadConfig({ ...production, ...overrides })).not.toThrow();
    });

    it('rejects an unknown DATABASE_SSL value', () => {
      expect(() => loadConfig({ ...BASE, DATABASE_SSL: 'yes' })).toThrow(/DATABASE_SSL/);
    });
  });

  describe('tracking secret key', () => {
    const production = {
      DATABASE_URL,
      NODE_ENV: 'production',
      DATABASE_SSL: 'require',
      ALLOW_UNAUTHENTICATED_API: 'true',
    };

    it('is required in production', () => {
      expect(() => loadConfig(production)).toThrow(/TRACKING_SECRET_KEY/);
    });

    it.each(['short', 'zz'.repeat(32), 'ab'.repeat(33)])('refuses %j', (TRACKING_SECRET_KEY) => {
      expect(() => loadConfig({ ...BASE, TRACKING_SECRET_KEY })).toThrow(ConfigError);
    });

    it('has a development default and the documented limits', () => {
      expect(loadConfig(BASE).tracking).toEqual({
        secretKey: '00'.repeat(32),
        unmatchedLimit: 1000,
        unmatchedRetentionDays: 30,
      });
    });
  });
});
