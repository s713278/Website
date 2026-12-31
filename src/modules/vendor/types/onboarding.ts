import type {
  BusinessTypeReference,
  CategoryReference,
  OpenEnum,
  ProductReference,
} from '@/shared/api'

/**
 * The persisted draft's format. 5 records, per edited field, the saved value its edit started
 * from. A version-4 draft is still read and migrated (see `parsePersistedEnvelope`).
 */
export const ONBOARDING_DRAFT_VERSION = 5 as const
export const ONBOARDING_CONFIG = {
  /** Fallback only. The real limit comes from the vendor context's `limits`. */
  maxCategories: 2,
  /**
   * Fallbacks only, used when the vendor context omits a live product/size limit (and in
   * demo mode, which has no subscription). Deliberately generous: a real plan always sends
   * its own numbers, so these never bite a live vendor, and they must not newly cap the
   * demo/first-time flow that has never had a product or size limit.
   */
  maxProducts: 50,
  maxSkus: 200,
  /** Structural sanity bound for a stored draft — not a plan limit. */
  maxPersistedCategories: 50,
  businessTypePageSize: 9,
  /** Categories Step 4 shows per set. */
  categoryPageSize: 6,
  /**
   * Categories Step 4 reads per request: the whole flat catalog, since the list endpoint has no
   * search and Step 4 searches what is loaded. A larger catalog pages on through Show more.
   */
  categoryReadSize: 500,
  productPageSize: 6,
  businessTypeSearchDebounceMs: 650,
  draftSaveDelayMs: 1200,
} as const

export type OnboardingStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
/**
 * Which catalog a vendor is choosing from. `live` survives only as a transport name
 * (`isLiveApi`, `LIVE_PERSISTED_STEPS`); it never names a catalog source. See `CONTEXT.md`.
 */
export type CatalogSource = 'account' | 'sample'
/** A backend measurement type code. Open, because the platform can add types at any time. */
export type MeasurementType = string
export type FulfillmentType = 'HOME_DELIVERY' | 'STORE_PICKUP' | 'BOTH'
export type SchedulingStrategy =
  | 'FIXED_WINDOW'
  | 'CUSTOMER_SELECT_DATE'
  | 'PREDEFINED_DAYS'
  | 'INSTANT'
export type ShippingStrategy = 'FLAT' | 'ORDER_AMOUNT_THRESHOLD' | 'CALCULATED_AFTER_ORDER'
export type KnownPaymentType = 'PRE_PAID' | 'ONLINE' | 'CASH_ON_DELIVERY'
/** A saved store can hold methods setup does not offer, such as `IN_STORE_PAYMENT`. */
export type PaymentType = OpenEnum<KnownPaymentType>
export type OtpDigits = [string, string, string, string]
export type StorefrontThemePreset = 'WARM' | 'FRESH' | 'MINIMAL' | 'BOLD'
export type StorefrontButtonShape = 'PILL' | 'ROUNDED' | 'SQUARE'
export type StorefrontCardStyle = 'FLAT' | 'SHADOW' | 'BORDER'
export type Weekday =
  | 'MONDAY'
  | 'TUESDAY'
  | 'WEDNESDAY'
  | 'THURSDAY'
  | 'FRIDAY'
  | 'SATURDAY'
  | 'SUNDAY'

/**
 * A vendor-authored entry that exists only in the draft and has not yet been created in
 * the platform catalog. It carries a negative id from the pending band (see
 * `onboarding-pending-id.ts`) so draft-internal references keep working, and `pending: true`
 * so the persistence invariant can tell it from an account entry. On a successful create the
 * negative id is replaced by the returned positive one and `pending` is dropped.
 */
export type PendingEntry = {
  pending?: true
}

export type DraftCategory = CategoryReference & PendingEntry

export type SelectedProduct = ProductReference &
  PendingEntry & {
    categoryId: number
  }

export type DraftSku = {
  id: string
  productId: number
  name: string
  description: string
  skuType: 'ITEM'
  measurementType: MeasurementType
  unit: string
  quantity: number | null
  listPrice: number | null
  salePrice: number | null
  active: boolean
  homeDelivery: boolean
  storePickup: boolean
}

export type DeliverySlot = {
  id: string
  startTime: string
  endTime: string
}

export type DeliveryDraft = {
  fulfillmentType: FulfillmentType
  schedulingStrategy: SchedulingStrategy
  fixedWindow: {
    minDeliveryDays: number
    maxDeliveryDays: number
  }
  customerSelectDate: {
    minAdvanceBookingDays: number
    maxAdvanceBookingDays: number
    cutoffTime: string
  }
  predefinedDays: {
    days: Weekday[]
    maxOrdersPerDay: number
  }
  instant: {
    minPrepTimeMinutes: number
    maxPrepTimeMinutes: number
    operatingUntil: string
    orderCutoffTime: string
  }
  shippingStrategy: ShippingStrategy
  shipping: {
    charge: number
    freeDeliveryThreshold: number
  }
  slots: DeliverySlot[]
  consentTitle: string
  consentText: string
}

export type PaymentOptionDraft = {
  type: PaymentType
  /** The backend's wording for a method setup does not offer, sent back on save. */
  label?: string
  enabled: boolean
  isDefault: boolean
}

export type PaymentDetailsRuntime = {
  upiId: string
  upiAccountHolderName: string
  bankAccountHolderName: string
  bankAccountNumber: string
  bankIfscCode: string
  bankName: string
}

export type StorefrontBadgeDraft = {
  id: string
  icon: string
  title: string
  subtitle: string
  enabled: boolean
}

export type StorefrontDraft = {
  storeName: string
  tagline: string
  businessLocation: string
  instagram: string
  primaryColor: string
  accentColor: string
  backgroundColor: string
  textColor: string
  fontFamily: string
  themePreset: StorefrontThemePreset | null
  buttonShape: StorefrontButtonShape
  cardStyle: StorefrontCardStyle
  welcomeMessage: string
  announcementBar: string
  heroBadges: string[]
  trustStrip: StorefrontBadgeDraft[]
}

/**
 * Account-confirmed submission. Never persisted: approval state belongs to the server,
 * and a stale local copy would let the wizard claim a store is public when it is not.
 */
export type StoreSubmission = {
  storeIdentifier: string | null
  approvalStatus: string | null
  vendorStatus: string | null
}

export type PublicationDraft = {
  state: 'draft' | 'prototype-complete'
  draftSlug: string | null
  completedAt: string | null
}

export type VendorOnboardingDraftV1 = {
  version: typeof ONBOARDING_DRAFT_VERSION
  currentStep: OnboardingStep
  completedSteps: OnboardingStep[]
  catalogSource: CatalogSource
  maskedPhone: string | null
  mobileVerified: boolean
  business: {
    businessType: BusinessTypeReference | null
    businessName: string
  }
  categories: DraftCategory[]
  products: SelectedProduct[]
  skus: DraftSku[]
  delivery: DeliveryDraft
  payments: PaymentOptionDraft[]
  storefront: StorefrontDraft
  publication: PublicationDraft
}

export type OnboardingRuntimeState = {
  phone: string
  otpDigits: OtpDigits
  orderWhatsapp: string
  supportWhatsapp: string
  paymentDetails: PaymentDetailsRuntime
  logoFile: File | null
  logoUrl: string | null
  bannerFile: File | null
  bannerUrl: string | null
  savedLogoUrl: string | null
  savedBannerUrl: string | null
  upiQrFile: File | null
  upiQrUrl: string | null
  savedUpiQrUrl: string | null
}

export type PersistedOnboardingDraftV1 = Omit<VendorOnboardingDraftV1, 'maskedPhone'>

export type LocalPreviewSnapshotV1 = {
  slug: string
  completedAt: string
  draft: PersistedOnboardingDraftV1
}

/** An unsaved field: when it was last edited (ms), and the saved value its edit started from. */
export type DraftFieldEdit = { at: number; saved?: unknown }

export type VendorOnboardingPersistedEnvelopeV1 = {
  version: typeof ONBOARDING_DRAFT_VERSION
  revision: number
  updatedAt: string
  /**
   * Vendor this draft belongs to, or `null` before verification.
   *
   * A draft is private to one signed-in vendor. Anything read back under a different
   * identity — including no session at all — is discarded rather than adopted, so one
   * vendor can never resume, see, or submit another vendor's selections.
   */
  ownerId: string | null
  furthestVisitedStep: OnboardingStep
  /**
   * Steps 3-9 whose part of the draft holds edits not yet written to the vendor account.
   *
   * The account is the record; this browser only buffers what has not reached it yet.
   * On entry the wizard takes the account copy for every step not listed here, and merges a
   * listed step's unsaved fields with it (`mergeAccountFields`), so a stale local copy can
   * never outlive one visit. Once the store is submitted the account wins for every step.
   */
  editedSteps?: OnboardingStep[]
  /**
   * Per edited field of Steps 3-9 (`DraftField` in `onboarding-draft-merge.ts`): when it was
   * last edited (ms) and, when known, the saved value its edit started from. Never a private
   * payment or contact value. A step listed in `editedSteps` with no field here has no known
   * saved values (a draft written before version 5).
   */
  edits?: Partial<Record<string, DraftFieldEdit>>
  draft: PersistedOnboardingDraftV1
  previewSnapshot: LocalPreviewSnapshotV1 | null
}

export type OnboardingPersistenceStatus =
  | 'loading'
  | 'idle'
  | 'saving'
  | 'saved'
  | 'unavailable'
  /**
   * A draft exists in this browser but no one is signed in to claim it.
   *
   * It is neither shown nor written to, and it is not deleted: an expired session is
   * not a decision to abandon work. Signing in as its owner restores it; signing in as
   * anyone else discards it.
   */
  | 'deferred'

export type ValidationIssue = {
  step: OnboardingStep
  field: string
  message: string
}

export const ONBOARDING_STEPS: ReadonlyArray<{
  step: OnboardingStep
  short: string
  title: string
  /** `{categoryLimit}` is replaced with the vendor's plan cap. */
  description: string
  /** A phrase within `description` to set in bold. */
  emphasis?: string
  /**
   * What Continue's save does that the vendor cannot take back here. The wizard shows it
   * beside Continue, and only while that Continue writes to the account.
   */
  saveNote?: string
}> = [
  { step: 1, short: 'Phone', title: 'Your WhatsApp number', description: 'Enter the number customers can use to contact you.' },
  { step: 2, short: 'Verify', title: 'Enter the OTP', description: 'Sent on WhatsApp to your number.' },
  { step: 3, short: 'Business', title: 'Choose your business type', description: 'Pick the option that best matches what you sell. Can’t find yours? Choose Others.', emphasis: 'Others' },
  { step: 4, short: 'Categories', title: 'Pick Categories', description: 'Choose up to {categoryLimit} — start small, add more later from your dashboard.', saveNote: 'Saved categories can’t be removed here.' },
  { step: 5, short: 'Products', title: 'Pick Products', description: 'Choose the products you sell.', saveNote: 'Saved products can only be made inactive.' },
  { step: 6, short: 'Prices', title: 'Set sizes and prices', description: 'Add one size and price for each product. Add another only for a different pack.' },
  { step: 7, short: 'Delivery', title: 'Set delivery and pickup', description: 'Choose how customers receive orders.' },
  { step: 8, short: 'Payments', title: 'Choose payment methods', description: 'Choose how customers pay, and pick one default.' },
  // Step 9 theme/text branding cannot be read back: the storefront read 404s until an
  // admin approves the store. The note stops a returning vendor concluding their branding
  // was never saved. Images restore separately. See docs/API_GAPS.md.
  { step: 9, short: 'Store', title: 'Add your store details', description: 'Add the details customers need.', saveNote: 'Saved now, but shown here only after approval.' },
  { step: 10, short: 'Review', title: 'Review your store', description: 'Check your store before submitting.' },
]

/**
 * The two catalog steps a submitted store can still grow: choose or author categories (4),
 * and choose or author products (5). A submitted store is read-only everywhere else, but
 * these keep taking additive writes within plan limits — nothing on the store may be
 * changed or removed, only added.
 *
 * Step 6 (sizes) requires approval: the backend rejects `POST /v1/vendors/{id}/skus`
 * with a 417 while a store is under review, so a new size cannot be created from here. A
 * product added while submitted stays sizeless until an administrator approves the store,
 * at which point sizing reopens. See `CONTEXT.md` ("Submitted", "Plan limit").
 */
export const ADDITIVE_CATALOG_STEPS = [4, 5] as const satisfies readonly OnboardingStep[]

export function isAdditiveCatalogStep(step: OnboardingStep, approved = false): boolean {
  return (ADDITIVE_CATALOG_STEPS as readonly OnboardingStep[]).includes(step) || (step === 6 && approved)
}
