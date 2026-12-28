import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetHttpClient } from '../client/http';
import { fakeAdapter, memoryStorage } from '../client/testing';
import { subscriptionsService } from './subscriptions';

const guard = axios.defaults.adapter;
let server: ReturnType<typeof fakeAdapter>;

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  server = fakeAdapter(() => ({ status: 200, data: { success: true } }));
  axios.defaults.adapter = server.adapter;
  resetHttpClient();
});

afterEach(() => {
  axios.defaults.adapter = guard;
  resetHttpClient();
  vi.unstubAllGlobals();
});

describe('subscriptionsService.listByVendor', () => {
  it('forwards the query params and abort signal', async () => {
    const { signal } = new AbortController();
    const params = { status: 'ACTIVE', page_number: 1, page_size: 20 } as const;

    await subscriptionsService.listByVendor(7, params, { signal });

    expect(server.requests[0].url).toMatch(/\/v1\/vendors\/7\/subs$/);
    expect(server.requests[0].params).toEqual(params);
    expect(server.requests[0].signal).toBe(signal);
  });

  it('sends no params when called with only a vendor id', async () => {
    await subscriptionsService.listByVendor(7);

    expect(server.requests[0].params).toBeUndefined();
  });
});
