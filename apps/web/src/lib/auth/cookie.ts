/** Name of the cookie holding the API session token (ADR-009). */
export const SESSION_COOKIE = 'tms_session';

/** Options of that cookie: out of reach of browser scripts, and over TLS only in production. */
export function sessionCookieOptions(expiresAt: Date, isProduction: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    path: '/',
    expires: expiresAt,
  } as const;
}
