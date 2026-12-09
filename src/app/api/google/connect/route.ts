import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/server/env';
import { GOOGLE_CALENDAR_SCOPE } from '@/server/google-calendar';
import { requireGuardian } from '@/server/session';

/** Start a Guardian's read-only Google Calendar grant. */
export async function GET(request: NextRequest) {
  const { user } = await requireGuardian();
  if (!env.googleConfigured) return NextResponse.redirect(new URL('/household?tab=calendars&google=unconfigured', request.url));
  const state = randomBytes(24).toString('base64url');
  const consent = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  consent.search = new URLSearchParams({
    client_id: env.google.clientId,
    redirect_uri: new URL('/api/google/callback', request.url).toString(),
    response_type: 'code',
    scope: GOOGLE_CALENDAR_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
    ...(user.email && { login_hint: user.email }),
  }).toString();
  const response = NextResponse.redirect(consent);
  response.cookies.set('google_oauth_state', state, { httpOnly: true, secure: request.nextUrl.protocol === 'https:', sameSite: 'lax', maxAge: 600, path: '/api/google' });
  return response;
}
