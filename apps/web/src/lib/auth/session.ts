import 'server-only';
import { cookies } from 'next/headers';
import { isProduction } from '@/lib/config/env';
import { SESSION_COOKIE, sessionCookieOptions } from './cookie';

export async function readSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** Only in a Server Action or Route Handler: cookies cannot be written while rendering. */
export async function saveSession(token: string, expiresAt: Date): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt, isProduction()));
}

export async function deleteSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
