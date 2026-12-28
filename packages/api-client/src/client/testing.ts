/** Shared by the transport tests: in-memory storage, JWTs and an axios adapter that answers locally. */
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

export function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
    clear: () => entries.clear(),
  };
}

export function jwt(claims: Record<string, unknown>): string {
  const part = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${part({ alg: 'none' })}.${part(claims)}.signature`;
}

export type Reply = { status: number; data?: unknown };

export const REFRESH_PATH = '/v1/auth/refresh';

/** Records every request and answers through `reply`, rejecting non-2xx as axios adapters do. */
export function fakeAdapter(reply: (config: InternalAxiosRequestConfig) => Reply | Promise<Reply>) {
  const requests: InternalAxiosRequestConfig[] = [];
  const adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    // Snapshot headers: a retry reuses the config object and overwrites them.
    requests.push({ ...config, headers: new AxiosHeaders(config.headers) });
    const { status, data = {} } = await reply(config);
    const response: AxiosResponse = { status, data, statusText: '', headers: {}, config };
    if (status >= 200 && status < 300) return response;
    throw new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', config, null, response);
  };
  const isRefresh = (config: InternalAxiosRequestConfig) => Boolean(config.url?.endsWith(REFRESH_PATH));
  return {
    adapter,
    isRefresh,
    requests,
    refreshCalls: () => requests.filter(isRefresh),
    apiCalls: () => requests.filter((config) => !isRefresh(config)),
  };
}
