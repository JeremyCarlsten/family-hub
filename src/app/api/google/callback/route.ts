import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/server/env';
import { listGoogleCalendars } from '@/server/google-calendar';
import { encryptSecret } from '@/server/secrets';
import { requireGuardian } from '@/server/session';
import { serviceClient } from '@/server/supabase';

/** Finish the Google grant: keep the refresh token encrypted, server-side only. */
export async function GET(request: NextRequest) {
  const { user, householdId } = await requireGuardian();
  const params = request.nextUrl.searchParams;
  const done = (status: string) => {
    const res = NextResponse.redirect(new URL(`/household?tab=calendars&google=${status}`, request.url));
    res.cookies.delete({ name: 'google_oauth_state', path: '/api/google' });
    return res;
  };
  const expected = request.cookies.get('google_oauth_state')?.value;
  if (!expected || params.get('state') !== expected || !params.get('code')) return done('failed');

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.get('code')!,
      client_id: env.google.clientId,
      client_secret: env.google.clientSecret,
      redirect_uri: new URL('/api/google/callback', request.url).toString(),
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) return done('failed');
  const tokens = (await tokenRes.json()) as { access_token: string; refresh_token?: string };
  if (!tokens.refresh_token) return done('failed');

  const calendars = await listGoogleCalendars(tokens.access_token).catch(() => []);
  const service = serviceClient();
  const tokenSaved = await service.from('calendar_tokens').upsert({
    user_id: user.id,
    provider: 'google',
    encrypted_refresh_token: encryptSecret(tokens.refresh_token, env.google.tokenKey),
  });
  const connectionSaved = await service.from('calendar_connections').upsert({
    user_id: user.id,
    household_id: householdId,
    provider: 'google',
    account_email: calendars.find((c) => c.id.includes('@') && !c.id.endsWith('calendar.google.com'))?.id ?? user.email ?? null,
  });
  return done(tokenSaved.error || connectionSaved.error ? 'failed' : 'connected');
}
