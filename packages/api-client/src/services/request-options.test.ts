import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetHttpClient } from '../client/http';
import { fakeAdapter, jwt, memoryStorage } from '../client/testing';
import { setTokens } from '../client/tokens';
import { ordersService } from './orders';
import { usersService } from './users';
import { vendorsService } from './vendors';

const guard = axios.defaults.adapter;
const token = jwt({ exp: 4_000_000_000 });
let server: ReturnType<typeof fakeAdapter>;

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  setTokens(token, 'refresh-token');
  server = fakeAdapter(() => ({ status: 200, data: { success: true } }));
  axios.defaults.adapter = server.adapter;
  resetHttpClient();
});

afterEach(() => {
  axios.defaults.adapter = guard;
  resetHttpClient();
  vi.unstubAllGlobals();
});

describe('vendorsService.getProductSkus', () => {
  it('sends no token by default, as the public storefront expects', async () => {
    await vendorsService.getProductSkus(7);

    expect(server.requests[0].headers.Authorization).toBeUndefined();
  });

  it('sends the token when the caller passes skipAuth: false', async () => {
    await vendorsService.getProductSkus(7, { skipAuth: false });

    expect(server.requests[0].headers.Authorization).toBe(`Bearer ${token}`);
  });
});

describe('usersService.patchProfile', () => {
  it('forwards the query params and abort signal', async () => {
    const { signal } = new AbortController();

    await usersService.patchProfile(7, { name: 'Asha' }, { params: { setAsDefault: false }, signal });

    expect(server.requests[0].params).toEqual({ setAsDefault: false });
    expect(server.requests[0].signal).toBe(signal);
  });
});

describe('ordersService vendor reads', () => {
  it('forwards the list params and abort signal', async () => {
    const { signal } = new AbortController();

    await ordersService.listByVendor(7, { page: 1, size: 5 }, { signal });

    expect(server.requests[0].url).toMatch(/\/v1\/vendors\/7\/orders\/$/);
    expect(server.requests[0].params).toEqual({ page: 1, size: 5 });
    expect(server.requests[0].signal).toBe(signal);
  });

  it('forwards the abort signal to the order items read', async () => {
    const { signal } = new AbortController();

    await ordersService.getItems(7, 9, { signal });

    expect(server.requests[0].url).toMatch(/\/v1\/vendors\/7\/orders\/9\/items$/);
    expect(server.requests[0].signal).toBe(signal);
  });
});
