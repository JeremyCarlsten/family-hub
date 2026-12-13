/** Runs once when the server starts: warn right away if Supabase auth can't be reached. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return;

  const { probeAuthServer } = await import('@/server/session-check');
  const result = await probeAuthServer(url, key, { timeoutMs: 2000 });
  if (result === 'unreachable') {
    console.error(
      `\n⚠ Supabase auth is unreachable at ${url}. Sign-in will fail until it is running.\n` +
        `  Local dev: start Docker Desktop, then run \`npx supabase start\`.\n`,
    );
  }
}
