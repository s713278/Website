import type { AxiosError } from 'axios';

export type ApiErrorKind =
  | 'timeout'
  | 'network'
  /** The app aborted the request itself; not a failure, so it is never logged. */
  | 'cancelled'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'validation'
  | 'rate_limit'
  | 'server'
  | 'client'
  | 'unknown';

export class ApiError extends Error {
  status: number;
  code?: string;
  body: unknown;
  /** Request path/url (AC: url) */
  path?: string;
  url?: string;
  kind: ApiErrorKind;

  constructor(
    message: string,
    status: number,
    body?: unknown,
    path?: string,
    kind: ApiErrorKind = 'unknown',
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.path = path;
    this.url = path;
    this.kind = kind;
    this.code = extractErrorCode(body);
  }
}

function extractErrorCode(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const record = body as Record<string, unknown>;
  const code = record.reason_code ?? record.code ?? record.status;
  if (typeof code === 'string' && code.trim()) return code.trim();
  if (typeof code === 'number') return String(code);
  return undefined;
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** Matched against the whole key, ignoring case and underscores, so both spellings are covered. */
const SENSITIVE_KEYS = new Set([
  // Credentials and secrets
  'authorization', 'accesstoken', 'refreshtoken', 'token', 'password', 'otp', 'secret', 'apikey',
  'razorpaysignature',
  // Contact details
  'phone', 'phonenumber', 'displayphonenumber', 'mobile', 'mobilenumber', 'newmobilenumber',
  'oldmobilenumber', 'customermobile', 'contactnumber', 'whatsapp', 'whatsappnumber',
  'orderwhatsappnumber', 'supportwhatsappnumber', 'email', 'communicationemail', 'contact',
  'contacts', 'contactperson',
  // Payment and tax identifiers
  'upi', 'upiid', 'upiaccount', 'accountnumber', 'bankaccount', 'ifsc', 'ifsccode', 'pan',
  'pannumber', 'gst', 'gstin', 'gstnumber',
  // Addresses
  'address', 'address1', 'address2', 'addresses', 'addressmap', 'billingaddress',
  'businessaddress', 'deliveryaddress', 'mainaddress',
]);

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.has(key.replace(/_/g, '').toLowerCase());
}

/** Secrets and PII that free text can carry whatever key it sits under. */
const SENSITIVE_TEXT = [
  /\bBearer\s+[\w.~+/=-]+/gi,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, // JWT
  // Email address or UPI ID. The lookbehind stops a rescan from every character of a long run.
  /(?<![\w.+-])[\w.+-]+(?:@[\w.+-]+)+/g,
  /(?<!\d)(?:\+?91[\s-]?|0)?[6-9](?:[\s-]?\d){9}(?!\d)/g, // Indian mobile number
  /\d{10,}/g, // any other long number, such as a bank account
];

function redactText(text: string): string {
  return SENSITIVE_TEXT.reduce((result, pattern) => result.replace(pattern, '[Redacted]'), text);
}

/** Keeps query keys for debugging; every value goes, since any of them may be a search for a person. */
function redactUrl(url: string): string {
  return redactText(url.replace(/([?&][^=&#]*=)[^&#]*/g, '$1[Redacted]'));
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[Truncated]';
  if (value == null) return value;
  if (typeof value === 'string') {
    // Redact before truncating, so a number cut at the limit does not survive in part.
    const text = redactText(value);
    return text.length > 200 ? `${text.slice(0, 200)}…` : text;
  }
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => scrubValue(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSensitiveKey(key) ? '[Redacted]' : scrubValue(entry, depth + 1);
    }
    return out;
  }
  return value;
}

/** Safe snapshot for console/telemetry — no tokens/PII fields. */
export function toLoggableApiError(error: ApiError) {
  const message = redactText(error.message);
  const path = error.url || error.path;
  const url = path ? redactUrl(path) : path;
  return {
    /** One readable line, for consoles that print an object as `[object Object]`. */
    summary: `[api] ${error.kind} ${error.status} ${url || '-'} — ${message}`.replace(/\s+/g, ' '),
    name: error.name,
    message,
    status: error.status,
    code: error.code === undefined ? undefined : redactText(error.code),
    kind: error.kind,
    url,
    body: scrubValue(error.body),
  };
}

export type ApiErrorLogger = (payload: ReturnType<typeof toLoggableApiError>) => void;

let apiErrorLogger: ApiErrorLogger | null = (payload) => {
  // Default hook point — replace via setApiErrorLogger (e.g. telemetry).
  console.error(payload.summary);
};

export function setApiErrorLogger(logger: ApiErrorLogger | null) {
  apiErrorLogger = logger;
}

export function logApiError(error: ApiError) {
  if (error.kind === 'cancelled') return;
  try {
    apiErrorLogger?.(toLoggableApiError(error));
  } catch {
    /* never throw from logger */
  }
}

function parseJsonObjectString(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/^\uFEFF/, '').trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function messageFromBody(body: unknown): string {
  if (!body) return '';
  const parsed = parseJsonObjectString(body);
  const source = parsed ?? body;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    return trimmed;
  }
  if (typeof source === 'object') {
    const record = source as Record<string, unknown>;
    // Prefer user_message for UI — failure_reason is often technical/internal.
    const candidates = [
      record.user_message,
      record.failure_reason,
      record.message,
      record.error,
    ];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    }
    if (Array.isArray(record.errors) && record.errors.length) {
      return record.errors
        .map((item) => {
          if (typeof item === 'string') return item;
          if (item && typeof item === 'object' && 'message' in item) {
            return String((item as { message?: string }).message || item);
          }
          return String(item);
        })
        .filter(Boolean)
        .join(', ');
    }
  }
  return '';
}

/** Backend failure_reason / user_message — show to users; only block HTML / stacks. */
function isUiSafeBackendReason(message: string): boolean {
  if (!message) return false;
  if (/<html|<!doctype/i.test(message)) return false;
  // Stack frames (not the word "exception" alone — 417 copy often says Expectation/Exception Failed)
  if (/\bat\s+[\w.$]+\(/.test(message)) return false;
  return true;
}

/** Prefer short backend copy; block stacks, HTML, and Axios generic status text. */
function isUiSafeMessage(message: string): boolean {
  if (!message || message.length > 180) return false;
  if (/stack|at\s+\w+\s*\(|<html|<!doctype/i.test(message)) return false;
  if (/^request failed with status code \d+/i.test(message)) return false;
  return true;
}

function sanitizeBackendReason(message: string): string {
  const firstLine = message.split(/\r?\n/)[0]?.trim() ?? message.trim();
  if (firstLine.length <= 220) return firstLine;
  return `${firstLine.slice(0, 217)}…`;
}

function kindFromStatus(status: number): ApiErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 422 || status === 400) return 'validation';
  if (status === 417) return 'validation';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server';
  if (status >= 400) return 'client';
  return 'unknown';
}

function fallbackForKind(kind: ApiErrorKind, status: number): string {
  switch (kind) {
    case 'cancelled':
      return 'The request was cancelled.';
    case 'timeout':
      return 'Request timed out. Please try again.';
    case 'network':
      return 'You appear to be offline. Check your connection and try again.';
    case 'unauthorized':
      return 'Your session expired. Please sign in again.';
    case 'forbidden':
      return 'You do not have permission to do that.';
    case 'not_found':
      return 'We could not find what you were looking for.';
    case 'validation':
      return 'Please check your details and try again.';
    case 'rate_limit':
      return 'Too many requests. Please wait a moment and try again.';
    case 'server':
      return 'Something went wrong on our side. Please try again later.';
    case 'client':
      return status ? `Request failed (${status}). Please try again.` : 'Request failed. Please try again.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

function resolveUserMessage(kind: ApiErrorKind, status: number, body: unknown, raw?: string): string {
  // Axios's own "canceled" is not copy, and there is no backend reply to quote.
  if (kind === 'cancelled') return fallbackForKind(kind, status);
  const fromBody = messageFromBody(body);
  // Always surface Mithra user_message (then failure_reason) when present.
  if (fromBody && isUiSafeBackendReason(fromBody)) return sanitizeBackendReason(fromBody);
  // Never surface Axios "Request failed with status code 401" — use mapped copy instead.
  if (
    raw &&
    isUiSafeMessage(raw) &&
    kind !== 'network' &&
    kind !== 'timeout' &&
    kind !== 'unauthorized'
  ) {
    return raw;
  }
  return fallbackForKind(kind, status);
}

/** Axios rejects an aborted request with `ERR_CANCELED`; `fetch` and `signal.reason` use `AbortError`. */
function isCancelledError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if ((error as AxiosError).code === 'ERR_CANCELED') return true;
  return error instanceof DOMException && error.name === 'AbortError';
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const ax = error as AxiosError & { code?: string };
  if (ax.code === 'ECONNABORTED' || ax.code === 'ETIMEDOUT') return true;
  if (ax.message && /timeout/i.test(ax.message)) return true;
  if (error instanceof DOMException && error.name === 'TimeoutError') return true;
  if (error instanceof Error && /timeout/i.test(error.message)) return true;
  return false;
}

function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!error || typeof error !== 'object') return false;
  const ax = error as AxiosError & { code?: string };
  if (ax.code === 'ERR_NETWORK' || ax.code === 'ENOTFOUND') return true;
  if (!ax.response && ax.isAxiosError && !isTimeoutError(error)) return true;
  if (error instanceof TypeError && /fetch|network|failed/i.test(error.message)) return true;
  return false;
}

/**
 * Normalize any failure to ApiError (status, code/message, url) and emit log hook once.
 */
export function toApiError(
  error: unknown,
  path?: string,
  status = 0,
  body?: unknown,
): ApiError {
  if (isApiError(error)) return error;

  let kind: ApiErrorKind;
  let nextStatus = status;
  let nextBody: unknown = body;
  let nextPath = path;
  let rawMessage = '';

  if ((error as AxiosError)?.isAxiosError) {
    const ax = error as AxiosError;
    nextStatus = ax.response?.status || status || 0;
    nextBody = ax.response?.data ?? body;
    nextPath = path || ax.config?.url;
    rawMessage = ax.message || '';

    if (isCancelledError(ax)) {
      kind = 'cancelled';
    } else if (isTimeoutError(ax)) {
      kind = 'timeout';
      nextStatus = nextStatus || 0;
    } else if (isNetworkError(ax)) {
      kind = 'network';
      nextStatus = nextStatus || 0;
    } else {
      kind = kindFromStatus(nextStatus);
    }
  } else if (isCancelledError(error)) {
    kind = 'cancelled';
  } else if (isTimeoutError(error)) {
    kind = 'timeout';
    rawMessage = error instanceof Error ? error.message : '';
  } else if (isNetworkError(error)) {
    kind = 'network';
    rawMessage = error instanceof Error ? error.message : '';
  } else if (error instanceof Error) {
    rawMessage = error.message;
    kind = kindFromStatus(nextStatus);
    if (!nextBody) nextBody = error;
  } else {
    nextBody = body ?? error;
    kind = kindFromStatus(nextStatus);
  }

  nextBody = parseJsonObjectString(nextBody) ?? nextBody;

  const message = resolveUserMessage(kind, nextStatus, nextBody, rawMessage);
  const apiError = new ApiError(message, nextStatus, nextBody, nextPath, kind);
  logApiError(apiError);
  return apiError;
}

export function apiErrorFromResponse(status: number, body: unknown, path?: string): ApiError {
  const normalizedBody = parseJsonObjectString(body) ?? body;
  const kind = kindFromStatus(status);
  const message = resolveUserMessage(kind, status, normalizedBody);
  const apiError = new ApiError(message, status, normalizedBody, path, kind);
  logApiError(apiError);
  return apiError;
}

/** UI-facing copy — never returns stack traces. */
export function getErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (isApiError(error)) return error.message || fallback;
  if ((error as AxiosError)?.isAxiosError || error instanceof Error) {
    return toApiError(error).message || fallback;
  }
  return fallback;
}

/**
 * Mithra envelopes sometimes return HTTP 200 with `success: false`.
 * Normalize those to ApiError so UI never treats them as success.
 */
export function assertApiSuccess<T>(data: T, path?: string): T {
  const envelope =
    parseJsonObjectString(data) ??
    (data && typeof data === 'object' ? (data as Record<string, unknown>) : null);
  if (envelope && 'success' in envelope && envelope.success === false) {
    const numericStatus =
      typeof envelope.status === 'number' && Number.isFinite(envelope.status)
        ? envelope.status
        : null;
    const label = String(envelope.status ?? envelope.reason_code ?? '');
    let status = numericStatus ?? 400;
    if (numericStatus == null) {
      if (/unauthorized/i.test(label)) status = 401;
      else if (/forbidden/i.test(label)) status = 403;
      else if (/not[_ ]?found/i.test(label)) status = 404;
      else if (/valid/i.test(label)) status = 422;
    }
    throw apiErrorFromResponse(status, envelope, path);
  }
  return data;
}
