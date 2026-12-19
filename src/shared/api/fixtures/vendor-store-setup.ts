/**
 * Demo-mode checkout options and storefront settings of one store. State lives in `./demo-state`;
 * these functions answer and refuse as the backend does, in wire shape, so the services' mappers
 * are the same in both modes. The vendor record's read is `demoVendorStoreProfile`.
 */

import { ApiError } from '@mithra/api-client'
import type { CheckoutOptionsRequest, StorefrontConfigRequest } from '../mappers/vendor-onboarding'
import { consumeDemoFailure, demoStoreSetup } from './demo-state'
import { findDemoPlatformVendor } from './platform-vendors'

/** Copied both ways, so neither a caller's draft nor a mapped answer shares rows with demo state. */
const answer = (row: Record<string, unknown>) => ({ data: structuredClone(row) })

/** GET /v1/vendors/{vendor_id}/checkout_options: 404 until a checkout is saved. */
export function demoCheckoutOptions(vendorId: string | number) {
  consumeDemoFailure()
  const { checkout } = demoStoreSetup(vendorId)
  if (!checkout) {
    throw new ApiError('Checkout options not found.', 404, null, `/v1/vendors/${vendorId}/checkout_options`, 'not_found')
  }
  return answer(checkout)
}

/** PUT /v1/vendors/{vendor_id}/checkout_options replaces the whole record, which reads back nested. */
export function saveDemoCheckoutOptions(vendorId: string | number, body: CheckoutOptionsRequest) {
  const { scheduling_strategy, scheduling_config, shipping_strategy_type, shipping_config, payment_options, ...rest } = body
  demoStoreSetup(vendorId).checkout = structuredClone({
    ...rest,
    delivery_options: { scheduling_strategy, scheduling_config, shipping_strategy_type, shipping_config },
    // Sent as `is_default`, read back as `default`.
    payment_options: payment_options?.map(({ is_default, ...option }) => ({ ...option, default: is_default })),
  })
}

/** GET /v1/vendors/{identifier}/storefront: 404 unless the store is open, whatever it has saved. */
export function demoStorefront(vendorId: string | number) {
  consumeDemoFailure()
  const { open, storefront } = demoStoreSetup(vendorId)
  if (!open || !storefront) {
    throw new ApiError('Storefront not found.', 404, null, `/v1/vendors/${vendorId}/storefront`, 'not_found')
  }
  return answer({ ...storefront, vendor_id: String(vendorId) })
}

/**
 * PUT /v1/vendors/{vendor_id}/storefront. Its store name is also the vendor record's, so the
 * context, Settings and the platform Vendors list show it on their next read.
 */
export function saveDemoStorefront(vendorId: string | number, body: StorefrontConfigRequest) {
  const setup = demoStoreSetup(vendorId)
  setup.storefront = structuredClone(body)
  if (!body.business_name) return
  setup.profile.business_name = body.business_name
  const vendor = findDemoPlatformVendor(vendorId)
  if (vendor) vendor.business_name = body.business_name
}
