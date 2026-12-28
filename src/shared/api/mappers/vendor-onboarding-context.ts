import { isRecord } from './wire-primitives'
import {
  InvalidVendorContextError,
  lenientInteger,
  lenientNumber,
  lenientString,
  lenientStringList,
} from './vendor-onboarding-shared'

/* -------------------------------------------------------------------------
 * Vendor context
 *
 * `GET /v1/vendors/{vendor_id}/context` is declared as a generic APIResponse,
 * so nothing about `data` is guaranteed by the contract. Everything below is
 * validated leniently: only `vendor_id` is fatal, because without it there is
 * no vendor to scope calls to. Missing optional fields become null rather than
 * throwing, so a backend that adds or omits a field cannot break the wizard.
 * ---------------------------------------------------------------------- */

export type VendorOnboardingStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'UNKNOWN'

export type VendorSubscriptionLimits = {
  maxCategories: number | null
  maxProducts: number | null
  maxSkus: number | null
  maxImages: number | null
}

export type VendorSubscriptionUsage = {
  categories: number | null
  products: number | null
  skus: number | null
  images: number | null
}

/**
 * What the vendor's account holds, summarised for the setup phone preview. Requested from the
 * backend (docs/API_GAPS.md); `null` until the context carries it. Display only: it never
 * stands in for the account's catalog in a setup draft.
 */
export type VendorCatalogPreview = {
  categories: { id: number; name: string }[]
  products: { id: number; name: string; categoryId: number | null; imageUrl: string | null; price: number | null }[]
  activeSkuCount: number
}

export type VendorContext = {
  vendorId: string
  /** Existing envelopes may omit the offset; billing validates it before use. */
  serverTime?: string | null
  /** Proposed subscription addition, kept raw for strict billing-only validation. */
  billing?: unknown
  /** Ordinary hydration is lenient; billing needs to know whether capabilities were supplied. */
  billingCapabilitiesValid?: boolean
  businessName: string | null
  storeIdentifier: string | null
  vendorStatus: string | null
  approvalStatus: string | null
  /** Membership role within the store, e.g. OWNER. Not an authentication role. */
  membershipRole: string | null
  onboarding: {
    status: VendorOnboardingStatus
    description: string | null
    /**
     * 1-based over the ten wizard steps; `11` means setup is complete.
     *
     * The checked-in OpenAPI *example* omits this field, which is why it was once
     * believed not to exist — but the deployed API returns it from both
     * `GET /v1/vendors/{id}/context` and `POST /v1/auth/verify-otp` (per vendor, under
     * `vendors[].onboarding`), with identical values. It is the authoritative resume
     * position: see `backendResumeStep` in `modules/vendor/lib/onboarding-resume.ts`,
     * and docs/API_GAPS.md for the verification that settled it. Resource-derived
     * resume is a fallback for this field disappearing, not a second opinion.
     */
    nextStep: number | null
  }
  subscription: {
    tier: string | null
    planName: string | null
    status: string | null
    currency: string | null
    monthlyPrice: number | null
    yearlyPrice: number | null
    /**
     * The backend's persisted trial expiry: `trial_ends_at`, or `trial.ends_at` in the
     * 24 September lifecycle shape. Never substituted with a locally computed deadline.
     */
    trialEndsAt: string | null
    trialDays: number | null
    limits: VendorSubscriptionLimits
    usage: VendorSubscriptionUsage
  }
  eligibleFeatures: string[]
  /** Absent in hand-built contexts; the mapper always sets it. */
  catalogPreview?: VendorCatalogPreview | null
}

function mapOnboardingStatus(value: unknown): VendorOnboardingStatus {
  const raw = lenientString(value)?.toUpperCase()
  if (raw === 'NOT_STARTED' || raw === 'IN_PROGRESS' || raw === 'COMPLETED') return raw
  return 'UNKNOWN'
}

/**
 * The `onboarding` block, which the vendor context and each `verify-otp` `vendors[]` entry carry
 * in the same shape. Anything missing or unrecognised maps to `UNKNOWN` / `null`.
 */
export function mapVendorOnboardingProgress(value: unknown): VendorContext['onboarding'] {
  const onboarding = isRecord(value) ? value : {}
  return {
    status: mapOnboardingStatus(onboarding.status),
    description: lenientString(onboarding.description),
    nextStep: lenientInteger(onboarding.next_step),
  }
}

/** Lenient: an entry without a usable id and name is dropped; a missing block maps to null. */
function mapCatalogPreview(value: unknown): VendorCatalogPreview | null {
  if (!isRecord(value)) return null
  const records = (list: unknown) => (Array.isArray(list) ? list.filter(isRecord) : [])
  return {
    categories: records(value.categories).flatMap((category) => {
      const id = lenientInteger(category.id)
      const name = lenientString(category.name)
      return id !== null && name !== null ? [{ id, name }] : []
    }),
    products: records(value.products).flatMap((product) => {
      const id = lenientInteger(product.id)
      const name = lenientString(product.name)
      if (id === null || name === null) return []
      return [{
        id,
        name,
        categoryId: lenientInteger(product.category_id),
        imageUrl: lenientString(product.image_url),
        price: lenientNumber(product.price),
      }]
    }),
    activeSkuCount: lenientInteger(value.active_sku_count) ?? 0,
  }
}

export function mapVendorContext(payload: unknown): VendorContext {
  if (!isRecord(payload) || !isRecord(payload.data)) throw new InvalidVendorContextError()

  const data = payload.data
  const vendorId = lenientInteger(data.vendor_id) ?? lenientString(data.vendor_id)
  if (vendorId == null || String(vendorId).trim() === '') throw new InvalidVendorContextError()

  const subscription = isRecord(data.subscription) ? data.subscription : {}
  // Since 29 September the context is flat: `limits` sit at the top level and there is no
  // `subscription` block. The nested shape stays for the demo seed and older payloads.
  const limits = isRecord(data.limits) ? data.limits : isRecord(subscription.limits) ? subscription.limits : {}
  const usage = isRecord(subscription.usage) ? subscription.usage : {}
  // The 24 September lifecycle shape moves plan and trial facts into nested objects and renames
  // `eligible_features`; read either shape until the backend confirms which one is final.
  const plan = isRecord(subscription.plan) ? subscription.plan : {}
  const trial = isRecord(subscription.trial) ? subscription.trial : {}
  const features = Array.isArray(data.eligible_features) ? data.eligible_features : data.features

  return {
    vendorId: String(vendorId),
    serverTime: lenientString(payload.timestamp),
    billing: subscription.billing ?? null,
    billingCapabilitiesValid: Array.isArray(features) && features.every((feature) => typeof feature === 'string' && !!feature.trim()),
    businessName: lenientString(data.business_name),
    storeIdentifier: lenientString(data.store_identifier),
    vendorStatus: lenientString(data.vendor_status),
    approvalStatus: lenientString(data.approval_status),
    membershipRole: lenientString(data.role),
    onboarding: mapVendorOnboardingProgress(data.onboarding),
    subscription: {
      tier: lenientString(subscription.tier),
      planName: lenientString(subscription.plan_name) ?? lenientString(plan.plan_name),
      status: lenientString(subscription.status),
      currency: lenientString(subscription.currency) ?? lenientString(plan.currency),
      monthlyPrice: lenientNumber(subscription.monthly_price),
      yearlyPrice: lenientNumber(subscription.yearly_price),
      trialEndsAt: lenientString(subscription.trial_ends_at) ?? lenientString(trial.ends_at),
      trialDays: lenientInteger(subscription.trial_days) ?? lenientInteger(trial.days_total),
      limits: {
        maxCategories: lenientInteger(limits.max_categories),
        maxProducts: lenientInteger(limits.max_products),
        maxSkus: lenientInteger(limits.max_skus),
        maxImages: lenientInteger(limits.max_images_per_product) ?? lenientInteger(limits.max_images),
      },
      usage: {
        categories: lenientInteger(usage.categories),
        products: lenientInteger(usage.products),
        skus: lenientInteger(usage.skus),
        images: lenientInteger(usage.images),
      },
    },
    eligibleFeatures: lenientStringList(features),
    catalogPreview: mapCatalogPreview(data.catalog_preview),
  }
}

export type VendorProfile = {
  businessName: string
  /** Display string, e.g. "Beverages & Juice Center" — not an id. */
  businessType: string | null
  /**
   * Id as in `GET /v1/business-types/`; omitted when the type matches no master entry. A
   * never-configured vendor still reports the `"Others"` id (MFPS-172, QA 16 Nov 2026).
   */
  businessTypeId: number | null
  contactNumber: string
}

/**
 * `GET /v1/vendors/{id}`.
 *
 * Typed as a bare `APIResponseObject` in the contract, but the deployed API returns the
 * profile fields below — this is the only read that exposes `business_type` and
 * `business_type_id`, which Step 3 needs. Verified live; do not "simplify" it away because the
 * schema looks empty. An unusable `business_type_id` reads as null.
 */
export function mapVendorProfile(payload: unknown): VendorProfile {
  if (!isRecord(payload) || !isRecord(payload.data)) throw new InvalidVendorContextError()
  const data = payload.data
  const typeId = lenientInteger(data.business_type_id)
  return {
    businessName: lenientString(data.business_name) ?? '',
    businessType: lenientString(data.business_type),
    businessTypeId: typeId !== null && typeId > 0 ? typeId : null,
    contactNumber: lenientString(data.contact_number) ?? '',
  }
}
