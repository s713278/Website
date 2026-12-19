import { getErrorMessage, isApiError, isLiveApi } from '@/shared/api'

/**
 * Customer-facing storefront availability when the public store payload cannot load.
  */
export type StorefrontAvailabilityKind =
  | 'not_found'
  | 'inactive'
  | 'pending'
  | 'load_failed'

export type StorefrontAvailability = {
  kind: StorefrontAvailabilityKind
  title: string
  message: string
  primaryLabel: string
  showRetry: boolean
}

export function storefrontDemoStorePath(): string {
  return isLiveApi() ? '/stores/srk_store' : '/stores/r1'
}

const TITLES: Record<StorefrontAvailabilityKind, string> = {
  not_found: 'Store not found',
  inactive: 'Store not taking orders today',
  pending: 'Coming soon',
  load_failed: 'Could not load this store',
}

const FALLBACK_MESSAGES: Record<StorefrontAvailabilityKind, string> = {
  not_found:
    "Oops! We couldn't find this store. The store link you followed may be incorrect, unavailable, or the store may no longer exist.",
  inactive:
    'This store is not accepting orders today. Please check back later. We look forward to serving you again!',
  pending:
    'This business has registered with MithraDirect and is currently awaiting approval. The store will be available to customers once the verification process is complete.',
  load_failed: 'Something went wrong while opening this shop. Please try again in a moment.',
}

const GENERIC_MESSAGES = /^(no data found!!?|store not found|could not load store)$/i

function reasonCodeFrom(error: unknown): string {
  if (!isApiError(error)) return ''
  if (error.code?.trim()) return error.code.trim().toUpperCase()
  if (error.body && typeof error.body === 'object' && 'reason_code' in error.body) {
    const code = (error.body as { reason_code?: unknown }).reason_code
    return typeof code === 'string' ? code.trim().toUpperCase() : ''
  }
  return ''
}

function userMessageFrom(error: unknown): string {
  if (isApiError(error) && error.body && typeof error.body === 'object' && 'user_message' in error.body) {
    const message = (error.body as { user_message?: unknown }).user_message
    if (typeof message === 'string' && message.trim() && !GENERIC_MESSAGES.test(message.trim())) {
      return message.trim()
    }
  }
  return ''
}

function kindFromReasonCode(code: string): StorefrontAvailabilityKind | null {
  if (code === 'STORE_INACTIVE') return 'inactive'
  if (code === 'STORE_PENDING_APPROVAL') return 'pending'
  if (code === 'STORE_NOT_FOUND') return 'not_found'
  return null
}

/** Map a storefront load failure to a customer-safe availability kind. */
export function classifyStorefrontAvailability(error: unknown): StorefrontAvailabilityKind {
  const fromCode = kindFromReasonCode(reasonCodeFrom(error))
  if (fromCode) return fromCode

  if (isApiError(error)) {
    if (error.status === 404 || error.kind === 'not_found') return 'not_found'
    return 'load_failed'
  }
  return 'load_failed'
}

export function storefrontAvailability(
  kind: StorefrontAvailabilityKind,
  apiMessage?: string,
): StorefrontAvailability {
  const message = apiMessage?.trim() && !GENERIC_MESSAGES.test(apiMessage.trim())
    ? apiMessage.trim()
    : FALLBACK_MESSAGES[kind]
  return {
    kind,
    title: TITLES[kind],
    message,
    primaryLabel: 'Explore Demo Store',
    showRetry: kind === 'load_failed' || kind === 'not_found',
  }
}

export function availabilityForMissingStore(): StorefrontAvailability {
  return storefrontAvailability('not_found')
}

export function availabilityFromStoreError(error: unknown): StorefrontAvailability {
  const kind = classifyStorefrontAvailability(error)
  if (kind === 'load_failed') {
    return storefrontAvailability(kind, getErrorMessage(error, FALLBACK_MESSAGES.load_failed))
  }
  return storefrontAvailability(kind, userMessageFrom(error))
}
