import { NextResponse, type NextRequest } from 'next/server';
import { guardianClient } from '@/server/supabase';

export async function POST(request: NextRequest) {
  const db = await guardianClient();
  await db.auth.signOut();
  return NextResponse.redirect(new URL('/login', request.url), { status: 303 });
}
