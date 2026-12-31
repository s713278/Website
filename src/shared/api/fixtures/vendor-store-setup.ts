/**
 * Demo-mode checkout options and storefront settings of one store. State lives in `./demo-state`;
 * these functions answer and refuse as the backend does, in wire shape, so the services' mappers
 * are the same in both modes. The vendor record's read is `demoVendorStoreProfile`.
 */

import { ApiError } from '@mithra/api-client'
import type { BusinessTypeSaveRequest, CheckoutOptionsRequest, StorefrontConfigRequest } from '../mappers/vendor-onboarding'
import { consumeDemoFailure, demoCatalog, demoStoreImage, demoStoreSetup } from './demo-state'
import { findDemoPlatformVendor } from './platform-vendors'
import { demoBusinessTypes } from './vendor-catalog'

/** Copied both ways, so neither a caller's draft nor a mapped answer shares rows with demo state. */
const answer = (row: Record<string, unknown>) => ({ data: structuredClone(row) })

function prepaidDetails(option: Record<string, unknown>): Record<string, unknown> | null {
  if (String(option.type).toUpperCase() !== 'PRE_PAID') return null
  return option.details && typeof option.details === 'object' ? option.details as Record<string, unknown> : {}
}

function withPreservedQr(options: unknown, previous: unknown, qrUrl: string | null): unknown {
  if (!Array.isArray(options)) return options
  const previousQr = Array.isArray(previous)
    ? previous.map((item) => item && typeof item === 'object' ? prepaidDetails(item as Record<string, unknown>) : null)
      .find((details) => details && typeof details.qr_code === 'string')?.qr_code
    : undefined
  const qr = qrUrl ?? (typeof previousQr === 'string' ? previousQr : null)
  if (!qr) return options
  return options.map((item) => {
    if (!item || typeof item !== 'object') return item
    const option = item as Record<string, unknown>
    const details = prepaidDetails(option)
    if (!details) return option
    return { ...option, details: { ...details, qr_code: typeof details.qr_code === 'string' ? details.qr_code : qr } }
  })
}

/** GET /v1/vendors/{vendor_id}/checkout_options: 404 until a checkout is saved. */
export function demoCheckoutOptions(vendorId: string | number) {
  consumeDemoFailure()
  const { checkout } = demoStoreSetup(vendorId)
  if (!checkout) {
    throw new ApiError('Checkout options not found.', 404, null, `/v1/vendors/${vendorId}/checkout_options`, 'not_found')
  }
  const qrUrl = demoStoreImage(String(vendorId), 'upiQr')
  return answer({
    ...checkout,
    payment_options: withPreservedQr(checkout.payment_options, checkout.payment_options, qrUrl),
  })
}

/** PUT /v1/vendors/{vendor_id}/checkout_options replaces the whole record, which reads back nested. */
export function saveDemoCheckoutOptions(vendorId: string | number, body: CheckoutOptionsRequest) {
  const setup = demoStoreSetup(vendorId)
  const previous = setup.checkout
  const { scheduling_strategy, scheduling_config, shipping_strategy_type, shipping_config, payment_options, ...rest } = body
  const mapped = payment_options?.map(({ is_default, ...option }) => ({ ...option, default: is_default }))
  setup.checkout = structuredClone({
    ...rest,
    delivery_options: { scheduling_strategy, scheduling_config, shipping_strategy_type, shipping_config },
    // Sent as `is_default`, read back as `default`. The backend keeps a previously uploaded QR.
    payment_options: withPreservedQr(mapped, previous?.payment_options, demoStoreImage(String(vendorId), 'upiQr')),
  })
}

/** First UPI QR upload creates PRE_PAID when checkout has none, matching the live backend. */
export function attachDemoUpiQr(vendorId: string | number, url: string) {
  const setup = demoStoreSetup(vendorId)
  const checkout = setup.checkout ?? {
    fulfillment_type: 'HOME_DELIVERY',
    payment_options: [],
  }
  const options = Array.isArray(checkout.payment_options) ? [...checkout.payment_options] : []
  const index = options.findIndex((item) => item && typeof item === 'object' && String((item as Record<string, unknown>).type).toUpperCase() === 'PRE_PAID')
  if (index === -1) {
    options.push({ type: 'PRE_PAID', label: 'Pre Paid', default: false, active: true, details: { qr_code: url } })
  } else {
    const current = options[index] as Record<string, unknown>
    const details = current.details && typeof current.details === 'object' ? current.details as Record<string, unknown> : {}
    options[index] = { ...current, details: { ...details, qr_code: url } }
  }
  setup.checkout = { ...checkout, payment_options: options }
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

/** PATCH /v1/vendors/{vendor_id}/business-type. */
export function saveDemoBusinessType(vendorId: string | number, body: BusinessTypeSaveRequest) {
  const { profile } = demoStoreSetup(vendorId)
  profile.business_type = body.business_type
  profile.business_type_id = demoBusinessTypes().find((type) => type.name === body.business_type)?.id ?? null
  const vendor = findDemoPlatformVendor(vendorId)
  if (vendor && body.business_type) vendor.business_type = body.business_type
}

/**
 * POST /v1/vendors/{vendor_id}/go-live: a sample vendor still in setup becomes active and awaits
 * approval. The regular demo vendor's context is fixed, so there is nothing to change for it.
 */
export function demoGoLive(vendorId: string | number) {
  // Seeded before the status changes, so a store in setup keeps its own checkout and catalog.
  demoStoreSetup(vendorId)
  demoCatalog(vendorId)
  const vendor = findDemoPlatformVendor(vendorId)
  if (vendor?.status !== 'INACTIVE') return
  vendor.status = 'ACTIVE'
  vendor.approval_status = 'PENDING'
}
