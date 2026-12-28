import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isRefreshing, refreshAccessToken } from './refresh';
import { fakeAdapter, jwt, memoryStorage, type Reply } from './testing';
import { getAccessToken, getRefreshToken, setTokens } from './tokens';

const guard = axios.defaults.adapter;
const fresh = jwt({ sub: 'fresh' });

/** Holds the refresh response until the test releases it, so callers can pile up behind it. */
function heldRefresh() {
  let release!: (reply: Reply | Error) => void;
  const held = new Promise<Reply | Error>((resolve) => {
    release = resolve;
  });
  const server = fakeAdapter(async () => {
    const reply = await held;
    if (reply instanceof Error) throw reply;
    return reply;
  });
  axios.defaults.adapter = server.adapter;
  return { server, release };
}

const threeCallers = () => Promise.allSettled([refreshAccessToken(), refreshAccessToken(), refreshAccessToken()]);

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  setTokens('stale', 'refresh-1');
});

afterEach(() => {
  axios.defaults.adapter = guard;
  vi.unstubAllGlobals();
});

describe('refreshAccessToken', () => {
  it('sends one refresh for concurrent callers and gives each the new token', async () => {
    const { server, release } = heldRefresh();
    const callers = threeCallers();
    expect(isRefreshing()).toBe(true);
    release({ status: 200, data: { success: true, data: fresh } });

    expect(await callers).toEqual(Array(3).fill({ status: 'fulfilled', value: fresh }));
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0].method).toBe('post');
    expect(server.requests[0].url).toMatch(/\/v1\/auth\/refresh$/);
    expect(JSON.parse(server.requests[0].data)).toEqual({ refresh_token: 'refresh-1' });
    expect([getAccessToken(), getRefreshToken()]).toEqual([fresh, 'refresh-1']);
    expect(isRefreshing()).toBe(false);
  });

  it('clears the access token and sends nothing without a refresh token', async () => {
    const { server } = heldRefresh();
    setTokens('stale', null);

    expect(await refreshAccessToken()).toBeNull();
    expect(getAccessToken()).toBeNull();
    expect(server.requests).toHaveLength(0);
  });

  it.each([400, 401, 403])('ends the session for every caller on a %i', async (status) => {
    const { release } = heldRefresh();
    const callers = threeCallers();
    release({ status });

    expect(await callers).toEqual(Array(3).fill({ status: 'fulfilled', value: null }));
    expect([getAccessToken(), getRefreshToken()]).toEqual([null, null]);
    expect(isRefreshing()).toBe(false);
  });

  it.each([
    ['a 503', { status: 503 }],
    ['a network error', new Error('Network Error')],
    ['a 200 with no recognisable token', { status: 200, data: { data: 'OK, thanks.' } }],
  ])('keeps the tokens and rejects every caller on %s', async (_case, reply) => {
    const { release } = heldRefresh();
    const callers = threeCallers();
    release(reply);

    expect((await callers).map((result) => result.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect([getAccessToken(), getRefreshToken()]).toEqual(['stale', 'refresh-1']);
    expect(isRefreshing()).toBe(false);
  });
});
