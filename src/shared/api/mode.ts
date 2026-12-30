import { getClientConfig } from './config'

/** Live HTTP when VITE_USE_API is enabled, unless configureApiClient overrides it. */
export function isLiveApi() {
  return getClientConfig().useApi
}

/**
 * Plan and the console chrome show Live API billing: from the backend, or in local development demo
 * mode from the local Razorpay Test helper that stands in for it (`npm run dev:billing-helper`).
 */
export function usesLiveBilling() {
  return isLiveApi() || import.meta.env.DEV
}
