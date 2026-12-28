import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetHttpClient } from '../client/http';
import { fakeAdapter, memoryStorage, type Reply } from '../client/testing';
import { getAccessToken, getRefreshToken, setTokens } from '../client/tokens';
import { signOut } from './auth';

const guard = axios.defaults.adapter;

function serve(reply: Reply = { status: 200, data: { success: true } }) {
  const server = fakeAdapter(() => reply);
  axios.defaults.adapter = server.adapter;
  resetHttpClient();
  return server;
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
});

afterEach(() => {
  axios.defaults.adapter = guard;
  resetHttpClient();
  vi.unstubAllGlobals();
});

describe('signOut', () => {
  it.each([
    ['both tokens', 'access-1', 'refresh-1'],
    ['only an access token', 'access-1', null],
    ['only a refresh token', null, 'refresh-1'],
  ])('sends the refresh token without a refresh retry given %s', async (_case, access, refresh) => {
    const server = serve();
    setTokens(access, refresh);

    await signOut();

    expect(server.requests).toHaveLength(1);
    expect(server.requests[0].url).toMatch(/\/v1\/auth\/signout$/);
    expect(JSON.parse(server.requests[0].data)).toEqual({ refresh_token: refresh });
    expect(server.requests[0]).toMatchObject({ method: 'post', skipRefresh: true });
    expect([getAccessToken(), getRefreshToken()]).toEqual([null, null]);
  });

  it('sends nothing without tokens', async () => {
    const server = serve();

    await signOut();

    expect(server.requests).toHaveLength(0);
  });

  it.each([401, 500])('clears the tokens and rejects on a %i', async (status) => {
    const server = serve({ status });
    setTokens('access-1', 'refresh-1');

    await expect(signOut()).rejects.toThrow();

    expect(server.requests).toHaveLength(1);
    expect([getAccessToken(), getRefreshToken()]).toEqual([null, null]);
  });
});
