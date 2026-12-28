import { apiGet, apiPost, unwrapData } from '../client/http';
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  parseTokenResponse,
  setTokens,
} from '../client/tokens';
import type { ApiEnvelope } from '../client/types';

export type MobileSignUpRequest = {
  country_code: string;
  mobile_number: string;
  reg_platform: string;
  user_role?: string;
};

export type OTPVerificationRequest = {
  country_code: string;
  mobile_number: number | string;
  otp: string;
};

export type RefreshTokenRequest = {
  refresh_token: string;
};

/** POST /v1/auth/request-otp */
export async function requestOtp(body: MobileSignUpRequest) {
  return apiPost<ApiEnvelope>('/v1/auth/request-otp', body, { skipAuth: true });
}

/** POST /v1/auth/verify-otp — stores nothing; the caller judges the response before adopting its tokens. */
export async function verifyOtp(body: OTPVerificationRequest) {
  return apiPost<ApiEnvelope<Record<string, unknown>>>('/v1/auth/verify-otp', body, {
    skipAuth: true,
  });
}

/** POST /v1/auth/refresh */
export async function refreshToken(body: RefreshTokenRequest) {
  const res = await apiPost<ApiEnvelope<Record<string, unknown>>>('/v1/auth/refresh', body, {
    skipAuth: true,
    skipRefresh: true,
  });
  const parsed = parseTokenResponse(res);
  if (parsed.accessToken) setTokens(parsed.accessToken, parsed.refreshToken ?? body.refresh_token);
  return res;
}

/** GET /v1/auth/profile */
export async function getProfile<T = unknown>() {
  return apiGet<ApiEnvelope<T>>('/v1/auth/profile');
}

/** POST /v1/auth/signout — local tokens are cleared even when the request fails. */
export async function signOut() {
  try {
    const refresh = getRefreshToken();
    if (getAccessToken() || refresh) {
      // No refresh retry: a dead session must not be revived just to end it.
      await apiPost('/v1/auth/signout', { refresh_token: refresh }, { skipRefresh: true });
    }
  } finally {
    clearTokens();
  }
}

export const authService = {
  requestOtp,
  verifyOtp,
  refreshToken,
  getProfile,
  signOut,
  unwrap: unwrapData,
};
