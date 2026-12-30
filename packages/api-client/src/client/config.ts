function configuredApiBaseUrl(): string | undefined {
  // Vite inlines only the direct expression `import.meta.env.VITE_API_BASE_URL`.
  // Copying `import.meta` and reading `.env` later is undefined in a production
  // bundle, so every deployment falls back to the QA host.
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (typeof configured !== 'string') return undefined;
  const trimmed = configured.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function getApiBaseUrl(override?: string): string {
  if (override) return override.replace(/\/$/, '');
  return (configuredApiBaseUrl() || 'https://qa-api.mithradirect.com/api').replace(/\/$/, '');
}

export type ClientConfig = {
  baseURL: string;
  timeoutMs: number;
  /** 401 that refresh could not recover. The session is over. */
  onUnauthorized?: () => void;
  /**
   * 403 — authenticated, but not allowed to touch this resource. Deliberately separate
   * from onUnauthorized: signing the user out here would discard a valid session and any
   * unsaved work along with it.
   */
  onForbidden?: (path?: string) => void;
};

let clientConfig: ClientConfig = {
  baseURL: getApiBaseUrl(),
  timeoutMs: 15_000,
};

/** Bumped on every configure call so getHttp() knows to rebuild. */
let configVersion = 0;

export function getClientConfigVersion() {
  return configVersion;
}

export function configureApiClient(partial: Partial<ClientConfig>) {
  clientConfig = {
    ...clientConfig,
    ...partial,
    baseURL: (partial.baseURL || clientConfig.baseURL).replace(/\/$/, ''),
    timeoutMs: partial.timeoutMs ?? clientConfig.timeoutMs,
  };
  configVersion += 1;
  return getClientConfig();
}

export function getClientConfig(): ClientConfig {
  return { ...clientConfig };
}
