import { describe, expect, it } from 'vitest'
import { ApiError } from '@/shared/api'
import { isLiveApi } from '@/shared/api'
import {
  availabilityForMissingStore,
  availabilityFromStoreError,
  classifyStorefrontAvailability,
  storefrontDemoStorePath,
} from './storefront-availability'

function storefrontError(reason: string, userMessage: string, failureReason = reason) {
  return new ApiError(userMessage, 404, {
    success: false,
    status: '404',
    failure_reason: failureReason,
    user_message: userMessage,
    api_details: [],
    reason_code: reason,
  }, '/v1/vendors/394/storefront', 'not_found')
}

describe('classifyStorefrontAvailability', () => {
  it('maps live storefront reason codes to inactive, pending, and not found', () => {
    expect(classifyStorefrontAvailability(storefrontError(
      'STORE_INACTIVE',
      'This store is not accepting orders today. Please check back later. We look forward to serving you again!',
      'Vendor storefront is inactive (status=INACTIVE, approval=APPROVED) for: 394',
    ))).toBe('inactive')
    expect(classifyStorefrontAvailability(storefrontError(
      'STORE_PENDING_APPROVAL',
      'This business has registered with MithraDirect and is currently awaiting approval. The store will be available to customers once the verification process is complete.',
      'Vendor storefront is pending approval (status=ACTIVE, approval=PENDING) for: 395',
    ))).toBe('pending')
    expect(classifyStorefrontAvailability(storefrontError(
      'STORE_NOT_FOUND',
      "Oops! We couldn't find this store. The store link you followed may be incorrect, unavailable, or the store may no longer exist.",
      'Vendor storefront not found for: 999999',
    ))).toBe('not_found')
  })

  it('treats a missing demo store and a generic 404 as not found', () => {
    expect(availabilityForMissingStore().kind).toBe('not_found')
    expect(classifyStorefrontAvailability(new ApiError('No data found!!', 404, {
      success: false,
      user_message: 'No data found!!',
    }, '/v1/vendors/1/storefront', 'not_found'))).toBe('not_found')
  })

  it('keeps transport failures retryable', () => {
    expect(classifyStorefrontAvailability(new ApiError('offline', 0, null, undefined, 'network'))).toBe('load_failed')
    expect(availabilityFromStoreError(new ApiError('offline', 0, null, undefined, 'network')).message).toMatch(
      /offline|try again/i,
    )
  })
})

describe('availabilityFromStoreError', () => {
  it('shows the backend user_message and hides technical failure_reason text', () => {
    const inactive = availabilityFromStoreError(storefrontError(
      'STORE_INACTIVE',
      'This store is not accepting orders today. Please check back later. We look forward to serving you again!',
      'Vendor storefront is inactive (status=INACTIVE, approval=APPROVED) for: 394',
    ))
    expect(inactive.title).toBe('Store not taking orders today')
    expect(inactive.message).toContain('not accepting orders today')
    expect(inactive.message).not.toContain('status=INACTIVE')
    expect(inactive.showRetry).toBe(false)
    expect(inactive.primaryLabel).toBe('Explore Demo Store')

    const pending = availabilityFromStoreError(storefrontError(
      'STORE_PENDING_APPROVAL',
      'This business has registered with MithraDirect and is currently awaiting approval. The store will be available to customers once the verification process is complete.',
    ))
    expect(pending.title).toBe('Coming soon')
    expect(pending.message).toContain('awaiting approval')
  })
})

describe('storefrontDemoStorePath', () => {
  it('opens the fixture shop in demo mode and the published SRK shop in live mode', () => {
    expect(storefrontDemoStorePath()).toBe(isLiveApi() ? '/stores/srk_store' : '/stores/r1')
  })
})
