import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@/lib/auth/cookie';
import { SIGN_IN_PATH } from '@/lib/auth/paths';

/**
 * Sends visitors without a session cookie to sign in. It only looks for the cookie: whether the
 * session is valid is the API's answer to each call (ADR-009).
 */
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === SIGN_IN_PATH) return NextResponse.next();
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  // A Server Action's client cannot follow an HTTP redirect; its API call answers `401` instead.
  if (request.headers.has('next-action')) return NextResponse.next();
  // `303`, so a form posted without JavaScript is followed with a `GET`.
  return NextResponse.redirect(new URL(SIGN_IN_PATH, request.url), 303);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
