import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jwt, memoryStorage } from './testing';
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  isAccessTokenExpired,
  parseTokenResponse,
  setTokens,
} from './tokens';

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('token store', () => {
  it('saves, reads and clears both tokens', () => {
    setTokens('access-1', 'refresh-1');
    expect([getAccessToken(), getRefreshToken()]).toEqual(['access-1', 'refresh-1']);
    clearTokens();
    expect([getAccessToken(), getRefreshToken()]).toEqual([null, null]);
  });

  it('leaves an omitted token alone and removes a null one', () => {
    setTokens('access-1', 'refresh-1');
    setTokens('access-2');
    expect([getAccessToken(), getRefreshToken()]).toEqual(['access-2', 'refresh-1']);
    setTokens(undefined, null);
    expect([getAccessToken(), getRefreshToken()]).toEqual(['access-2', null]);
  });

  it('degrades to signed out when storage throws', () => {
    const refuse = () => {
      throw new Error('storage blocked');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse });
    expect(() => setTokens('a', 'b')).not.toThrow();
    expect(() => clearTokens()).not.toThrow();
    expect([getAccessToken(), getRefreshToken()]).toEqual([null, null]);
  });
});

describe('isAccessTokenExpired', () => {
  const now = 1_700_000_000_000;
  const expiringIn = (seconds: number) => jwt({ exp: now / 1000 + seconds });

  it('counts a token with 30 seconds or less left as expired', () => {
    expect(isAccessTokenExpired(expiringIn(31), now)).toBe(false);
    expect(isAccessTokenExpired(expiringIn(30), now)).toBe(true);
    expect(isAccessTokenExpired(expiringIn(-1), now)).toBe(true);
    expect(isAccessTokenExpired(expiringIn(600), now)).toBe(false);
  });

  it('leaves a token it cannot judge to the 401 path', () => {
    for (const token of [null, undefined, '', 'opaque', 'a.%%%.c', jwt({ sub: '1' }), jwt({ exp: 'soon' })]) {
      expect(isAccessTokenExpired(token, now)).toBe(false);
    }
  });
});

describe('parseTokenResponse', () => {
  const bare = jwt({ sub: '1' });

  it.each([
    ['nested snake_case', { data: { access_token: 'a', refresh_token: 'r' } }, 'a', 'r'],
    ['nested camelCase', { data: { accessToken: 'a', refreshToken: 'r' } }, 'a', 'r'],
    ['root level', { access_token: 'a', refresh_token: 'r' }, 'a', 'r'],
    ['a bare JWT in data', { success: true, data: bare }, bare, null],
    ['a success sentence in data', { success: true, data: 'Store is live.' }, null, null],
    ['nothing', null, null, null],
  ])('reads %s', (_shape, payload, accessToken, refreshToken) => {
    expect(parseTokenResponse(payload)).toEqual({ accessToken, refreshToken });
  });
});
