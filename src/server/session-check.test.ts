import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkSession, probeAuthServer } from './session-check';

class NetworkError extends Error {}
const options = { timeoutMs: 3000, isNetworkError: (e: unknown) => e instanceof NetworkError };

describe('checkSession', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is ok when the auth server answers, even with no signed-in user', async () => {
    await expect(checkSession(async () => ({ error: new Error('Auth session missing') }), options)).resolves.toBe('ok');
  });

  it('is unreachable when the auth server cannot be reached', async () => {
    await expect(checkSession(async () => ({ error: new NetworkError('fetch failed') }), options)).resolves.toBe('unreachable');
  });

  it('gives up at the deadline instead of waiting out retries', async () => {
    const result = checkSession(() => new Promise(() => {}), options);
    await vi.advanceTimersByTimeAsync(3000);
    await expect(result).resolves.toBe('unreachable');
  });

  it('rethrows errors that are not about reachability', async () => {
    await expect(checkSession(async () => { throw new Error('bug'); }, options)).rejects.toThrow('bug');
  });
});

describe('probeAuthServer', () => {
  const url = 'http://127.0.0.1:54321';

  it('is ok when the auth server answers with any status', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 401 }));
    await expect(probeAuthServer(url, 'key', { timeoutMs: 100, fetch })).resolves.toBe('ok');
    expect(fetch).toHaveBeenCalledWith(new URL('/auth/v1/health', url), expect.objectContaining({ headers: { apikey: 'key' } }));
  });

  it('is unreachable when the connection fails', async () => {
    const fetch = vi.fn(async () => { throw new TypeError('fetch failed'); });
    await expect(probeAuthServer(url, 'key', { timeoutMs: 100, fetch })).resolves.toBe('unreachable');
  });
});
