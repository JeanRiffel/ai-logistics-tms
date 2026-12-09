import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  DEFAULT_DEMO_OPERATOR,
  DEVELOPMENT_API_URL,
  loadDemoOperator,
  loadServerEnv,
} from './env';

describe('loadServerEnv', () => {
  describe('in production', () => {
    it('fails clearly when API_URL is missing', () => {
      expect(() => loadServerEnv({ NODE_ENV: 'production' })).toThrow(ConfigError);
      expect(() => loadServerEnv({ NODE_ENV: 'production' })).toThrow(
        /API_URL is required in production/,
      );
    });

    it('treats an empty or blank API_URL as missing', () => {
      expect(() => loadServerEnv({ NODE_ENV: 'production', API_URL: '' })).toThrow(ConfigError);
      expect(() => loadServerEnv({ NODE_ENV: 'production', API_URL: '   ' })).toThrow(ConfigError);
    });

    it('accepts an explicit http(s) URL', () => {
      expect(loadServerEnv({ NODE_ENV: 'production', API_URL: 'https://api.example.com' })).toEqual(
        {
          apiUrl: 'https://api.example.com',
        },
      );
    });
  });

  describe('outside production', () => {
    it.each(['development', 'test'] as const)(
      'falls back to the local API when API_URL is missing (NODE_ENV=%s)',
      (nodeEnv) => {
        expect(loadServerEnv({ NODE_ENV: nodeEnv })).toEqual({ apiUrl: DEVELOPMENT_API_URL });
      },
    );

    it('uses API_URL when provided', () => {
      expect(loadServerEnv({ NODE_ENV: 'development', API_URL: 'http://127.0.0.1:4000' })).toEqual({
        apiUrl: 'http://127.0.0.1:4000',
      });
    });
  });

  it('rejects a malformed URL', () => {
    expect(() => loadServerEnv({ NODE_ENV: 'production', API_URL: 'api.example.com' })).toThrow(
      /API_URL is not a valid URL/,
    );
  });

  it('rejects a non-http protocol', () => {
    expect(() =>
      loadServerEnv({ NODE_ENV: 'development', API_URL: 'ftp://api.example.com' }),
    ).toThrow(/must use http or https/);
  });
});

describe('loadDemoOperator', () => {
  it('defaults to the demo name when unset or blank', () => {
    expect(loadDemoOperator({ NODE_ENV: 'production' })).toBe(DEFAULT_DEMO_OPERATOR);
    expect(loadDemoOperator({ NODE_ENV: 'development', DEMO_OPERATOR: '   ' })).toBe(
      DEFAULT_DEMO_OPERATOR,
    );
  });

  it('uses the configured name, trimmed', () => {
    expect(loadDemoOperator({ NODE_ENV: 'development', DEMO_OPERATOR: '  Ana Souza ' })).toBe(
      'Ana Souza',
    );
  });

  it('refuses a name the API would reject', () => {
    expect(() =>
      loadDemoOperator({ NODE_ENV: 'development', DEMO_OPERATOR: 'x'.repeat(101) }),
    ).toThrow(ConfigError);
  });

  it('refuses to act as the AI assistant', () => {
    expect(() => loadDemoOperator({ NODE_ENV: 'development', DEMO_OPERATOR: 'Assistant' })).toThrow(
      /cannot be "assistant"/,
    );
  });
});
