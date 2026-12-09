'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { guardianClient } from '@/server/supabase';

async function origin() {
  const h = await headers();
  return `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
}

export async function signInWithGoogle() {
  const db = await guardianClient();
  const { data, error } = await db.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${await origin()}/auth/callback` },
  });
  if (error || !data.url) redirect('/login?error=google');
  redirect(data.url);
}

export async function signInWithEmail(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  if (!email) redirect('/login?error=email');
  const db = await guardianClient();
  const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: `${await origin()}/auth/callback` } });
  // Same message whether or not the address is allowed, so the allowlist can't be probed.
  redirect(error && !/invite-only|signups not allowed|Database error/i.test(error.message) ? '/login?error=email' : '/login?sent=1');
}
