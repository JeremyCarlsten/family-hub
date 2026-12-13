/**
 * Bounds the proxy's session refresh. When the auth server can't be reached,
 * supabase-js retries with backoff for ~25s on every request; this gives up early
 * so the Guardian sees a clear error instead of a hung page.
 */
export type SessionCheck = 'ok' | 'unreachable';

export async function checkSession(
  getUser: () => Promise<{ error: unknown }>,
  options: { timeoutMs: number; isNetworkError: (error: unknown) => boolean },
): Promise<SessionCheck> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<SessionCheck>((resolve) => {
    timer = setTimeout(() => resolve('unreachable'), options.timeoutMs);
  });
  const attempt = getUser().then(
    ({ error }) => (error && options.isNetworkError(error) ? 'unreachable' : 'ok'),
    (error: unknown) => (options.isNetworkError(error) ? 'unreachable' : Promise.reject(error)),
  ) as Promise<SessionCheck>;
  try {
    return await Promise.race([attempt, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One-off probe of the auth server, for startup. Any HTTP answer counts as reachable;
 * only a network failure or timeout does not.
 */
export async function probeAuthServer(
  supabaseUrl: string,
  anonKey: string,
  options: { timeoutMs: number; fetch?: typeof fetch },
): Promise<SessionCheck> {
  const doFetch = options.fetch ?? fetch;
  try {
    await doFetch(new URL('/auth/v1/health', supabaseUrl), {
      headers: { apikey: anonKey },
      signal: AbortSignal.timeout(options.timeoutMs),
    });
    return 'ok';
  } catch {
    return 'unreachable';
  }
}
