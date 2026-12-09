// Runs the database tests against the local Supabase stack started with `supabase start`.
import { execFileSync, spawnSync } from 'node:child_process';

const status = JSON.parse(execFileSync('supabase', ['status', '--output', 'json'], { encoding: 'utf8', shell: true }));
const env = {
  ...process.env,
  SUPABASE_TEST_URL: status.API_URL,
  SUPABASE_TEST_ANON_KEY: status.ANON_KEY ?? status.PUBLISHABLE_KEY,
  SUPABASE_TEST_SERVICE_KEY: status.SERVICE_ROLE_KEY ?? status.SECRET_KEY,
};
if (!env.SUPABASE_TEST_URL || !env.SUPABASE_TEST_ANON_KEY || !env.SUPABASE_TEST_SERVICE_KEY) {
  console.error('Local Supabase is not fully running (no API URL or keys). Run `supabase start` and try again.');
  process.exit(1);
}
const result = spawnSync('pnpm', ['vitest', 'run', 'src/server'], { stdio: 'inherit', env, shell: true });
process.exit(result.status ?? 1);
