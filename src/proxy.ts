import { createServerClient } from '@supabase/ssr';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { checkSession } from '@/server/session-check';

const SESSION_CHECK_TIMEOUT_MS = 3000;

/** Keep Guardians' Supabase sessions fresh on app pages. Device endpoints are excluded. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });
  const session = await checkSession(() => supabase.auth.getUser(), {
    timeoutMs: SESSION_CHECK_TIMEOUT_MS,
    isNetworkError: isAuthRetryableFetchError,
  });
  if (session === 'unreachable') {
    console.error(`Supabase auth unreachable at ${url}. Is it running? (npx supabase start)`);
    return new NextResponse('Sign-in is unavailable right now: the auth server could not be reached.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '10' },
    });
  }
  return response;
}

export const config = {
  matcher: ['/((?!api/display|api/renders|_next/static|_next/image|favicon.ico).*)'],
};
