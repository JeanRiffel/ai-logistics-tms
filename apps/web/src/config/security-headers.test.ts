import { describe, expect, it } from 'vitest';
import { securityHeaders } from './security-headers';

const asMap = (isProduction: boolean) =>
  new Map(securityHeaders({ isProduction }).map(({ key, value }) => [key, value]));

describe('securityHeaders', () => {
  it.each([true, false])('sends the baseline headers (production: %s)', (isProduction) => {
    const headers = asMap(isProduction);

    expect(headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    expect(headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('Permissions-Policy')).toContain('camera=()');
  });

  it('adds HSTS only in production', () => {
    expect(asMap(true).get('Strict-Transport-Security')).toBe(
      'max-age=31536000; includeSubDomains',
    );
    expect(asMap(false).has('Strict-Transport-Security')).toBe(false);
  });

  it('allows eval and WebSockets only in development', () => {
    expect(asMap(true).get('Content-Security-Policy')).not.toContain('unsafe-eval');
    expect(asMap(true).get('Content-Security-Policy')).not.toContain('ws:');
    expect(asMap(false).get('Content-Security-Policy')).toContain("'unsafe-eval'");
    expect(asMap(false).get('Content-Security-Policy')).toContain('ws:');
  });
});
