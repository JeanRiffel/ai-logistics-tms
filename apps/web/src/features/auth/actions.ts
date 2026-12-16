'use server';

import { redirect } from 'next/navigation';
import { getApiClient } from '@/lib/api/server';
import { SIGN_IN_PATH } from '@/lib/auth/paths';
import { deleteSession, saveSession } from '@/lib/auth/session';
import type { FormState } from '@/lib/forms/form-state';
import { signIn } from './sign-in';

export async function signInAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const result = await signIn(getApiClient(), formData);
  if (!result.ok) return result.state;
  await saveSession(result.session.token, new Date(result.session.expiresAt));
  redirect('/');
}

export async function signOutAction(): Promise<void> {
  try {
    await getApiClient().auth.signOut();
  } catch (error) {
    // The browser is signed out regardless; the session then ends by its own limits.
    console.error('API call failed: auth.signOut', error);
  }
  await deleteSession();
  redirect(SIGN_IN_PATH);
}
