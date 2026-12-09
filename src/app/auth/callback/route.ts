import { NextResponse, type NextRequest } from 'next/server';
import { guardianClient } from '@/server/supabase';

/** Completes Google or magic-link sign-in, then joins an invited Household if there is one. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  if (!code) return NextResponse.redirect(new URL('/login?error=callback', request.url));
  const db = await guardianClient();
  const { error } = await db.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL('/login?error=callback', request.url));
  await db.rpc('accept_guardian_invite');
  return NextResponse.redirect(new URL('/household', request.url));
}
