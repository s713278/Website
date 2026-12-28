import axios, {
  AxiosHeaders,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import { getClientConfig, getClientConfigVersion } from './config';
import { ApiError, assertApiSuccess, toApiError } from './errors';
import { refreshAccessToken } from './refresh';
import { getAccessToken, getRefreshToken, isAccessTokenExpired } from './tokens';
import type { ApiEnvelope, RequestConfig } from './types';

type RetryConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
  skipAuth?: boolean;
  skipRefresh?: boolean;
  timeoutMs?: number;
};

/** A 5 MB photo on a slow mobile uplink does not fit the ordinary timeout. */
const UPLOAD_TIMEOUT_MS = 60_000;

let http: AxiosInstance | null = null;
/** Config version `http` was built from. */
let httpVersion = -1;

function createHttp(): AxiosInstance {
  const { baseURL, timeoutMs } = getClientConfig();
  const instance = axios.create({
    baseURL,
    timeout: timeoutMs,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  });

  instance.interceptors.request.use(async (config: RetryConfig) => {
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      const headers = AxiosHeaders.from(config.headers ?? {});
      headers.delete('Content-Type');
      config.headers = headers;
      if (config.timeout) config.timeout = Math.max(config.timeout, UPLOAD_TIMEOUT_MS);
    }
    if (config.timeoutMs !== undefined) config.timeout = config.timeoutMs;

    if (!config.skipAuth) {
      let token = getAccessToken();

      // Access tokens live 600s, so a returning vendor usually holds an expired one.
      // Letting the 401 handler discover that costs a doomed request first — three
      // serial round trips to first paint instead of two. Refresh up front instead.
      // Single-flight means parallel requests still share one refresh, and the 401
      // handler below stays the backstop for revocation and for tokens this cannot read.
      if (!config.skipRefresh && isAccessTokenExpired(token) && getRefreshToken()) {
        try {
          token = await refreshAccessToken();
        } catch {
          // Transient refresh failure must not block the request. Send what we have and
          // let the 401 path try again rather than failing before reaching the server.
          token = getAccessToken();
        }
      }

      if (token) {
        config.headers = AxiosHeaders.from(config.headers ?? {});
        config.headers.set('Authorization', `Bearer ${token}`);
      }
    }
    return config;
  });

  instance.interceptors.response.use(
    (response) => response,
    async (error) => {
      const original = (error.config || {}) as RetryConfig;
      const status = error.response?.status;

      if (status === 401 && !original.skipAuth && !original.skipRefresh && !original._retry) {
        original._retry = true;
        let token: string | null = null;
        try {
          token = await refreshAccessToken();
        } catch (refreshError) {
          // Refresh now throws on transient failures so the session survives. Normalize it
          // here so callers never receive a raw axios error from the retry path.
          return Promise.reject(toApiError(refreshError, original.url));
        }
        if (token) {
          original.headers = original.headers || {};
          original.headers.Authorization = `Bearer ${token}`;
          return instance.request(original);
        }
        getClientConfig().onUnauthorized?.();
      }

      // Authenticated but not permitted. The session stays; the caller decides what to show.
      if (status === 403 && !original.skipAuth) {
        getClientConfig().onForbidden?.(original.url);
      }

      return Promise.reject(toApiError(error, original.url));
    },
  );

  return instance;
}

/** Lazily (re)build axios when configureApiClient changes base URL */
export function getHttp(): AxiosInstance {
  if (!http || httpVersion !== getClientConfigVersion()) {
    http = createHttp();
    httpVersion = getClientConfigVersion();
  }
  return http;
}

export function resetHttpClient() {
  http = null;
  httpVersion = -1;
}

function withFlags(config?: RequestConfig): AxiosRequestConfig {
  const next: AxiosRequestConfig & Pick<RequestConfig, 'skipAuth' | 'skipRefresh' | 'timeoutMs'> = {
    params: config?.params,
    signal: config?.signal,
    skipAuth: config?.skipAuth,
    skipRefresh: config?.skipRefresh,
    timeoutMs: config?.timeoutMs,
  };
  if (config?.headers) {
    next.headers = config.headers;
  }
  if (config?.responseType) {
    next.responseType = config.responseType;
  }
  return next;
}

export async function apiGet<T>(url: string, config?: RequestConfig): Promise<T> {
  try {
    const res = await getHttp().get<T>(url, withFlags(config));
    return assertApiSuccess(res.data, url);
  } catch (error) {
    throw toApiError(error, url);
  }
}

export async function apiPost<T>(url: string, body?: unknown, config?: RequestConfig): Promise<T> {
  try {
    const res = await getHttp().post<T>(url, body, withFlags(config));
    return assertApiSuccess(res.data, url);
  } catch (error) {
    throw toApiError(error, url);
  }
}

export async function apiPut<T>(url: string, body?: unknown, config?: RequestConfig): Promise<T> {
  try {
    const res = await getHttp().put<T>(url, body, withFlags(config));
    return assertApiSuccess(res.data, url);
  } catch (error) {
    throw toApiError(error, url);
  }
}

export async function apiPatch<T>(url: string, body?: unknown, config?: RequestConfig): Promise<T> {
  try {
    const res = await getHttp().patch<T>(url, body, withFlags(config));
    return assertApiSuccess(res.data, url);
  } catch (error) {
    throw toApiError(error, url);
  }
}

export async function apiDelete<T>(url: string, config?: RequestConfig): Promise<T> {
  try {
    const res = await getHttp().delete<T>(url, withFlags(config));
    return assertApiSuccess(res.data, url);
  } catch (error) {
    throw toApiError(error, url);
  }
}

export function unwrapData<T>(envelope: ApiEnvelope<T> | T): T {
  if (envelope && typeof envelope === 'object' && 'data' in (envelope as object)) {
    return (envelope as ApiEnvelope<T>).data as T;
  }
  return envelope as T;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    auth?: boolean;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    params?: Record<string, unknown>;
  } = {},
): Promise<T> {
  const method = (options.method || (options.body !== undefined ? 'POST' : 'GET')).toUpperCase();
  const config: RequestConfig = {
    skipAuth: options.auth === false,
    headers: options.headers,
    signal: options.signal,
    params: options.params,
  };

  try {
    switch (method) {
      case 'POST':
        return await apiPost<T>(path, options.body, config);
      case 'PUT':
        return await apiPut<T>(path, options.body, config);
      case 'PATCH':
        return await apiPatch<T>(path, options.body, config);
      case 'DELETE':
        return await apiDelete<T>(path, config);
      default:
        return await apiGet<T>(path, config);
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw toApiError(error, path);
  }
}
