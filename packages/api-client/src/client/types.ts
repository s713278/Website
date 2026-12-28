/**
 * A backend string enum that stays open: editors still suggest the known literals, and a value
 * added by a later backend release is still accepted.
 */
export type OpenEnum<T extends string> = T | (string & {});

export type ApiEnvelope<T = unknown> = {
  message?: string;
  timestamp?: string;
  success?: boolean;
  status?: number;
  data?: T;
};

export type TokenPair = {
  accessToken: string;
  refreshToken?: string | null;
};

export type AuthTokensResponse = {
  access_token?: string;
  refresh_token?: string;
  token?: string;
  accessToken?: string;
  refreshToken?: string;
};

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type RequestConfig = {
  /** Skip Authorization header (public endpoints) */
  skipAuth?: boolean;
  /** Skip 401 → refresh retry */
  skipRefresh?: boolean;
  headers?: Record<string, string>;
  params?: Record<string, unknown>;
  responseType?: 'json' | 'text' | 'blob';
  signal?: AbortSignal;
  /** Overrides the client's timeout for this request */
  timeoutMs?: number;
};
