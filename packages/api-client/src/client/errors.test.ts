import axios, { AxiosError, CanceledError } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiErrorFromResponse,
  assertApiSuccess,
  getErrorMessage,
  setApiErrorLogger,
  toApiError,
  toLoggableApiError,
  type ApiErrorLogger,
} from './errors';
import { apiGet, resetHttpClient } from './http';
import { fakeAdapter } from './testing';

const guard = axios.defaults.adapter;
const logger = vi.fn<ApiErrorLogger>();
// Spied before any setApiErrorLogger call would replace the default logger under test.
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setApiErrorLogger(null);
  axios.defaults.adapter = guard;
  resetHttpClient();
  logger.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('default logger', () => {
  // Must stay the first test in this file: later ones replace the default logger.
  it('prints a single readable line without a trailing object', () => {
    apiErrorFromResponse(500, { message: 'Boom' }, '/v1/a');

    expect(consoleError).toHaveBeenCalledWith('[api] server 500 /v1/a — Boom');
  });
});

describe('cancelled requests', () => {
  beforeEach(() => setApiErrorLogger(logger));

  it.each([
    ['an axios ERR_CANCELED', () => new CanceledError()],
    ['a DOMException AbortError', () => new DOMException('Aborted', 'AbortError')],
  ])('%s is classified cancelled and is not logged', (_name, make) => {
    const error = toApiError(make(), '/v1/a');

    expect(error.kind).toBe('cancelled');
    expect(logger).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('stays cancelled while the browser reports itself offline', () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(toApiError(new CanceledError()).kind).toBe('cancelled');
  });

  it('gives neutral copy rather than an offline or timeout message', () => {
    expect(getErrorMessage(new DOMException('Aborted', 'AbortError'))).toBe('The request was cancelled.');
  });

  it('does not log a request aborted through apiGet', async () => {
    const server = fakeAdapter(() => ({ status: 200 }));
    axios.defaults.adapter = server.adapter;
    resetHttpClient();
    const controller = new AbortController();

    const read = apiGet('/v1/a', { signal: controller.signal, skipAuth: true });
    controller.abort();

    await expect(read).rejects.toMatchObject({ name: 'ApiError', kind: 'cancelled' });
    expect(logger).not.toHaveBeenCalled();
    expect(server.requests).toHaveLength(0);
  });
});

describe('failures that are still logged', () => {
  beforeEach(() => setApiErrorLogger(logger));

  it.each([
    ['ECONNABORTED', () => new AxiosError('timeout of 15000ms exceeded', 'ECONNABORTED')],
    ['ETIMEDOUT', () => new AxiosError('connect failed', 'ETIMEDOUT')],
    ['a DOMException TimeoutError', () => new DOMException('signal timed out', 'TimeoutError')],
  ])('%s is a logged timeout', (_name, make) => {
    expect(toApiError(make(), '/v1/a').kind).toBe('timeout');
    expect(logger).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a 404', () => apiErrorFromResponse(404, {}, '/v1/a'), 'not_found'],
    ['a 500', () => apiErrorFromResponse(500, {}, '/v1/a'), 'server'],
    ['a real network error', () => toApiError(new AxiosError('Network Error', 'ERR_NETWORK'), '/v1/a'), 'network'],
  ])('%s', (_name, fail, kind) => {
    fail();
    expect(logger).toHaveBeenCalledWith(expect.objectContaining({ kind }));
  });

  it('a success: false envelope', () => {
    expect(() => assertApiSuccess({ success: false, message: 'Closed' }, '/v1/a')).toThrow(ApiError);
    expect(logger).toHaveBeenCalledWith(
      expect.objectContaining({ summary: '[api] validation 400 /v1/a — Closed' }),
    );
  });
});

describe('what the loggable copy may contain', () => {
  const loggable = (message: string, url: string, body?: unknown) =>
    toLoggableApiError(new ApiError(message, 400, body, url, 'validation'));
  const sampleJwtPayload = ['eyJ', 'zdWIi'].join('');
  const sampleJwt = [['eyJ', 'hbGci'].join(''), sampleJwtPayload, 'sig-part'].join('.');
  const sampleBearerValue = ['sample', '123', 'value'].join('');
  const sampleBearer = ['Bearer', sampleBearerValue].join(' ');

  it.each([
    ['a mobile number', 'Mobile 9876543210 is already registered', '9876543210'],
    ['a +91 number', 'Call +91 98765-43210 now', '98765-43210'],
    ['an account number', 'Account 123456789012 rejected', '123456789012'],
    ['an email', 'owner@example.test is taken', 'owner@example.test'],
    ['a UPI id', 'UPI shop.name@okbank is invalid', 'shop.name@okbank'],
    ['a token', `Bad token ${sampleJwt}`, sampleJwtPayload],
    ['a bearer value', `Rejected ${sampleBearer}`, sampleBearerValue],
  ])('masks %s in the message, summary and body strings', (_name, message, masked) => {
    const logged = loggable(message, '/v1/a', { message, errors: [message] });

    expect(JSON.stringify(logged)).not.toContain(masked);
    expect(logged.summary).toContain('[Redacted]');
  });

  it('masks every query value and a phone number in the path', () => {
    const logged = loggable('Nope', '/v1/users/9876543210/x?mobile=9123456780&search_key=Asha%20Rao&page=2');

    expect(logged.url).toBe('/v1/users/[Redacted]/x?mobile=[Redacted]&search_key=[Redacted]&page=[Redacted]');
    expect(logged.summary).toBe(`[api] validation 400 ${logged.url} — Nope`);
  });

  it('masks a number before truncating, so no part of it survives the cut', () => {
    const logged = loggable('Nope', '/v1/a', { note: `${'x'.repeat(195)} 9876543210` });
    expect(JSON.stringify(logged.body)).not.toContain('9876');
  });

  it('leaves ids, dates and ordinary copy readable', () => {
    const message = 'Order 2037 for store 666 closed on 2026-12-28 19:00';
    expect(loggable(message, '/v1/vendors/666/orders/2037').summary).toBe(
      `[api] validation 400 /v1/vendors/666/orders/2037 — ${message}`,
    );
  });

  // A pattern that rescans from every character takes seconds on this, with the page frozen.
  it('masks a long unbroken body string quickly', () => {
    const started = performance.now();
    loggable('Nope', '/v1/a', { detail: 'a'.repeat(50_000) });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('masks both of two addresses joined by a plus', () => {
    const logged = loggable('one@example.test+two@example.test', '/v1/a');
    expect(logged.summary).not.toContain('example.test');
  });

  it('keeps the summary on one line', () => {
    expect(loggable('one\ntwo', '/v1/a').summary).toBe('[api] validation 400 /v1/a — one two');
  });

  it('leaves the thrown error untouched for the UI', () => {
    const error = new ApiError('Mobile 9876543210 is taken', 400, {}, '/v1/a', 'validation');
    toLoggableApiError(error);
    expect(error.message).toBe('Mobile 9876543210 is taken');
  });
});
