/**
 * Browser security headers sent with every response of the web app (see `next.config.ts`).
 *
 * The CSP is static (no nonces), so pages can still be prerendered. The price is
 * `'unsafe-inline'`: Next.js bootstraps hydration with inline scripts. `'unsafe-eval'` and
 * WebSockets are allowed only in development, where React and hot reload need them.
 * The browser never calls the API directly, so `'self'` is enough for `connect-src`.
 */
export function securityHeaders({ isProduction }: { isProduction: boolean }) {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isProduction ? '' : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${isProduction ? '' : ' ws:'}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isProduction ? ['upgrade-insecure-requests'] : []),
  ];

  return [
    { key: 'Content-Security-Policy', value: directives.join('; ') },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
    ...(isProduction
      ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
      : []),
  ];
}
