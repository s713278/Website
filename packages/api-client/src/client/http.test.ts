import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient, getClientConfig } from './config';
import { setApiErrorLogger } from './errors';
import { apiGet, apiPost, getHttp, resetHttpClient } from './http';
import { fakeAdapter, jwt, memoryStorage, type Reply } from './testing';
import { getAccessToken, setTokens } from './tokens';

const guard = axios.defaults.adapter;
const { baseURL, timeoutMs } = getClientConfig();
const valid = jwt({ exp: 4_102_444_800 });
const expired = jwt({ exp: 1 });
const renewed = jwt({ exp: 4_102_444_800, sub: 'renewed' });
const refreshed: Reply = { status: 200, data: { data: renewed } };

const onUnauthorized = vi.fn();
const onForbidden = vi.fn();

function serve(reply: Parameters<typeof fakeAdapter>[0]) {
  const server = fakeAdapter(reply);
  axios.defaults.adapter = server.adapter;
  resetHttpClient();
  return server;
}

const bearers = (server: ReturnType<typeof fakeAdapter>) =>
  server.apiCalls().map((config) => config.headers.Authorization);

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  setApiErrorLogger(null);
  configureApiClient({ onUnauthorized, onForbidden });
});

afterEach(() => {
  axios.defaults.adapter = guard;
  configureApiClient({ baseURL, timeoutMs, onUnauthorized: undefined, onForbidden: undefined });
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('configureApiClient', () => {
  it('is reflected by the next getHttp() call, with no tick in between', () => {
    getHttp();
    configureApiClient({ baseURL: 'https://rebuilt.test/api/', timeoutMs: 1234 });
    const { baseURL: rebuiltBase, timeout } = getHttp().defaults;
    expect({ rebuiltBase, timeout }).toEqual({ rebuiltBase: 'https://rebuilt.test/api', timeout: 1234 });
  });

  it('keeps one instance until something is reconfigured', () => {
    const first = getHttp();
    expect(getHttp()).toBe(first);
  });
});

describe('request headers', () => {
  it('sends the access token', async () => {
    const server = serve(() => ({ status: 200 }));
    setTokens(valid, 'refresh-1');
    await apiGet('/v1/a');
    expect(bearers(server)).toEqual([`Bearer ${valid}`]);
  });

  it('lets the browser set the Content-Type of a FormData body', async () => {
    const server = serve(() => ({ status: 200 }));
    await apiPost('/v1/upload', new FormData());
    expect(server.requests[0].data).toBeInstanceOf(FormData);
    expect(String(server.requests[0].headers['Content-Type'])).not.toContain('application/json');
  });

  it('neither sends a token nor refreshes when skipAuth is set', async () => {
    const server = serve(() => ({ status: 200 }));
    setTokens(expired, 'refresh-1');
    await apiGet('/v1/public', { skipAuth: true });
    expect(server.refreshCalls()).toHaveLength(0);
    expect(bearers(server)).toEqual([undefined]);
  });
});

describe('proactive refresh', () => {
  it('refreshes an expired access token before the request goes out', async () => {
    const server = serve((config) => (server.isRefresh(config) ? refreshed : { status: 200 }));
    setTokens(expired, 'refresh-1');
    await apiGet('/v1/a');
    expect(server.requests.map(server.isRefresh)).toEqual([true, false]);
    expect(bearers(server)).toEqual([`Bearer ${renewed}`]);
  });

  it('still sends the request when that refresh fails transiently', async () => {
    const server = serve((config) => (server.isRefresh(config) ? { status: 503 } : { status: 200 }));
    setTokens(expired, 'refresh-1');
    await apiGet('/v1/a');
    expect(bearers(server)).toEqual([`Bearer ${expired}`]);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});

describe('401 and 403', () => {
  it('refreshes once and retries once with the new token', async () => {
    const server = serve((config) => {
      if (server.isRefresh(config)) return refreshed;
      return server.apiCalls().length === 1 ? { status: 401 } : { status: 200, data: { ok: true } };
    });
    setTokens(valid, 'refresh-1');
    await expect(apiGet('/v1/a')).resolves.toEqual({ ok: true });
    expect(server.refreshCalls()).toHaveLength(1);
    expect(bearers(server)).toEqual([`Bearer ${valid}`, `Bearer ${renewed}`]);
  });

  it('gives up after a second 401', async () => {
    // Answers 200 from the fourth attempt, so a retry loop fails the test instead of hanging it.
    const server = serve((config) => {
      if (server.isRefresh(config)) return refreshed;
      return { status: server.apiCalls().length > 3 ? 200 : 401 };
    });
    setTokens(valid, 'refresh-1');
    await expect(apiGet('/v1/a')).rejects.toMatchObject({ status: 401 });
    expect(server.refreshCalls()).toHaveLength(1);
    expect(server.apiCalls()).toHaveLength(2);
  });

  it('calls onUnauthorized when the refresh is refused', async () => {
    const server = serve(() => ({ status: 401 }));
    setTokens(valid, 'refresh-1');
    await expect(apiGet('/v1/a')).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(server.apiCalls()).toHaveLength(1);
    expect(getAccessToken()).toBeNull();
  });

  it('reports a 403 to onForbidden and keeps the session', async () => {
    const server = serve(() => ({ status: 403 }));
    setTokens(valid, 'refresh-1');
    await expect(apiGet('/v1/a')).rejects.toMatchObject({ status: 403 });
    expect(onForbidden).toHaveBeenCalledWith('/v1/a');
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(server.refreshCalls()).toHaveLength(0);
    expect(getAccessToken()).toBe(valid);
  });
});

describe('timeouts', () => {
  const sentTimeouts = (server: ReturnType<typeof fakeAdapter>) => server.requests.map((config) => config.timeout);

  it('lets a request set its own, upload or not', async () => {
    const server = serve(() => ({ status: 200 }));
    await apiGet('/v1/slow', { timeoutMs: 90_000 });
    await apiPost('/v1/upload', new FormData(), { timeoutMs: 15_000 });
    expect(sentTimeouts(server)).toEqual([90_000, 15_000]);
  });

  it('never shortens a longer client timeout for an upload', async () => {
    const server = serve(() => ({ status: 200 }));
    configureApiClient({ timeoutMs: 120_000 });
    await apiPost('/v1/upload', new FormData());
    expect(sentTimeouts(server)).toEqual([120_000]);
  });
});

describe('response envelope', () => {
  it('rejects a 200 that says success: false', async () => {
    serve(() => ({ status: 200, data: { success: false, message: 'Shop is closed' } }));
    await expect(apiGet('/v1/a')).rejects.toMatchObject({ name: 'ApiError', message: 'Shop is closed' });
  });
});
