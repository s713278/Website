import { describe, expect, it } from 'vitest'
import { SAMPLE_MEASUREMENT_CATALOG } from '../data/onboarding-measurement-sample'
import {
  type BusinessTypeReference,
  type CheckoutOptionsSnapshot,
  type VendorCategoryRef,
  type VendorContext,
  type VendorProductRef,
  type VendorProfile,
  type VendorSkuRef,
} from '@/shared/api'
import { createEmptyOnboardingDraft, createEmptyRuntimeState } from '../data/onboarding-defaults'
import {
  accountBusinessType,
  applyBusinessType,
  applyCategories,
  applyCheckout,
  applyProducts,
  applyProfile,
  applyResumeFrame,
  applySkus,
  backendResumeStep,
  derivedResumeStep,
  earliestIncompleteStep,
  furthestSavedStep,
  isVendorApproved,
  isStoreSubmitted,
  measurementCatalogsForResume,
  resumeOrderWhatsapp,
  resumePaymentDetails,
  accountResumeState,
  stepLoadState,
  stepResources,
  type OnboardingResource,
  type ResourceStatus,
  type ResumeApplyOptions,
  type ServerOnboardingState,
} from './onboarding-resume'
import { ONBOARDING_DRAFT_VERSION, type OnboardingStep } from '../types/onboarding'
import { readinessIssues } from './onboarding-validation'
import { parsePersistedEnvelope, toPersistedDraft } from './onboarding-persistence'
import { deriveStoreState } from './store-state'

const BUSINESS_TYPE: BusinessTypeReference = {
  id: 7,
  name: 'Beverages & Juice Center',
  icon: null,
  displayOrder: 1,
}

function context(overrides: Partial<VendorContext> = {}): VendorContext {
  return {
    vendorId: '91',
    businessName: 'SK Organic Store',
    storeIdentifier: null,
    vendorStatus: 'INACTIVE',
    approvalStatus: 'PENDING',
    membershipRole: 'OWNER',
    onboarding: { status: 'IN_PROGRESS', description: 'Step 2 is completed', nextStep: null },
    subscription: {
      tier: 'SILVER',
      planName: 'Silver',
      status: 'TRIAL',
      currency: 'INR',
      monthlyPrice: 999,
      yearlyPrice: 9999,
      trialEndsAt: null,
      trialDays: null,
      limits: { maxCategories: 10, maxProducts: 50, maxSkus: 100, maxImages: 50 },
      usage: { categories: 2, products: 5, skus: 12, images: 3 },
    },
    eligibleFeatures: ['DASHBOARD'],
    ...overrides,
  }
}

const PROFILE: VendorProfile = {
  businessName: 'SK Organic Store',
  businessType: BUSINESS_TYPE.name,
  businessTypeId: BUSINESS_TYPE.id,
  contactNumber: '9876543210',
}

const CATEGORIES: VendorCategoryRef[] = [
  { vendorCategoryId: 501, platformCategoryId: 10, name: 'Juices', imageUrl: null },
]

const PRODUCTS: VendorProductRef[] = [
  { vendorProductId: 900, platformProductId: 31, platformCategoryId: 10, name: 'Orange Juice', measurementId: 2 },
]

const SKUS: VendorSkuRef[] = [
  {
    vendorProductId: 900,
    skuId: 4021,
    priceId: 8021,
    name: 'Orange Juice-1 L',
    size: '1 L',
    displayName: 'Orange Juice',
    description: 'Cold pressed',
    isActive: true,
    listPrice: 180,
    salePrice: 160,
    quantity: 1,
    unit: 'L',
  },
]

const CHECKOUT: CheckoutOptionsSnapshot = {
  fulfillmentType: 'HOME_DELIVERY',
  schedulingStrategy: 'FIXED_WINDOW',
  schedulingConfig: { min_delivery_days: 1, max_delivery_days: 4 },
  shippingStrategyType: 'ORDER_AMOUNT_THRESHOLD',
  shippingConfig: { deliveryCharge: 25, freeDeliveryThreshold: 500 },
  slots: [{ startTime: '09:00', endTime: '12:00' }],
  consentTitle: '',
  consentText: '',
  payments: [{ type: 'CASH_ON_DELIVERY', isDefault: true, details: {} }],
}

describe('measurementCatalogsForResume', () => {
  it('keeps sample units for size authoring but not product metadata after a failed read', () => {
    expect(measurementCatalogsForResume(null)).toEqual({
      measurements: SAMPLE_MEASUREMENT_CATALOG,
      productMeasurementCatalog: [],
    })

    expect(measurementCatalogsForResume(SAMPLE_MEASUREMENT_CATALOG)).toEqual({
      measurements: SAMPLE_MEASUREMENT_CATALOG,
      productMeasurementCatalog: SAMPLE_MEASUREMENT_CATALOG,
    })
  })
})

/** A vendor who has saved everything the account can hold, but has not submitted. */
function fullState(overrides: Partial<ServerOnboardingState> = {}): ServerOnboardingState {
  return {
    context: context(),
    profile: PROFILE,
    categories: CATEGORIES,
    products: PRODUCTS,
    skus: SKUS,
    checkout: CHECKOUT,
    ...overrides,
  }
}

/** Every applier in dependency order over the whole state, as the wizard composes them. */
function composeByHand(state: ServerOnboardingState) {
  const options = { edited: new Set<OnboardingStep>(), submitted: isStoreSubmitted(state) }
  let draft = applyResumeFrame(createEmptyOnboardingDraft(), derivedResumeStep(state), options)
  draft = applyProfile(draft, state.profile, options)
  draft = applyBusinessType(draft, accountBusinessType(state.profile, derivedResumeStep(state) > 3), options)
  draft = applyCategories(draft, state.categories, options)
  draft = applyProducts(draft, state.products, options)
  draft = applySkus(draft, state.skus, state.products, SAMPLE_MEASUREMENT_CATALOG, options)
  draft = applyCheckout(draft, state.checkout, options)
  return { draft, orderWhatsapp: resumeOrderWhatsapp(state.profile) }
}

const SUBMITTED_CONTEXT = context({
  vendorStatus: 'ACTIVE',
  storeIdentifier: 'sk-organic-store',
  approvalStatus: 'PENDING',
  onboarding: { status: 'COMPLETED', nextStep: 11, description: null },
})

describe('submission and approval', () => {
  it('reads submission from vendor_status and approval from approval_status', () => {
    expect(isStoreSubmitted(fullState({ context: SUBMITTED_CONTEXT }))).toBe(true)
    expect(isVendorApproved(fullState({ context: SUBMITTED_CONTEXT }))).toBe(false)
    expect(isVendorApproved(fullState({ context: context({ approvalStatus: 'APPROVED' }) }))).toBe(true)
    expect(isStoreSubmitted(fullState())).toBe(false)
  })

  it('keeps pending size creation unapproved even when the console opens the same submitted store', () => {
    // These readings must disagree: the backend still refuses size creation with HTTP 417
    // while pending. Sharing the console's temporary coercion would reopen a failing control.
    const state = fullState({ context: SUBMITTED_CONTEXT })

    expect(deriveStoreState(state.context)).toBe('OPEN')
    expect(isVendorApproved(state)).toBe(false)
  })
})

describe('earliestIncompleteStep', () => {
  it('reports the first step with nothing saved behind it', () => {
    expect(earliestIncompleteStep(fullState({ profile: { ...PROFILE, businessType: 'Others', businessTypeId: 30 } }))).toBe(3)
    expect(earliestIncompleteStep(fullState({ categories: [] }))).toBe(4)
    expect(earliestIncompleteStep(fullState({ products: [] }))).toBe(5)
    expect(earliestIncompleteStep(fullState({ skus: [] }))).toBe(6)
    expect(earliestIncompleteStep(fullState({ checkout: null }))).toBe(7)
    expect(earliestIncompleteStep(fullState({ checkout: { ...CHECKOUT, payments: [] } }))).toBe(8)
  })

  it('stops at 9 for a vendor who has saved everything but not submitted', () => {
    // Branding cannot be read back before approval, so Step 9 is always re-confirmed.
    expect(earliestIncompleteStep(fullState())).toBe(9)
  })

  it('reports 10 once the store is submitted', () => {
    expect(earliestIncompleteStep(fullState({ context: SUBMITTED_CONTEXT }))).toBe(10)
  })
})

/** `onboarding.next_step`, as both /verify-otp and /context return it. */
function withNextStep(nextStep: number | null, overrides: Partial<ServerOnboardingState> = {}) {
  const base = fullState(overrides)
  return {
    ...base,
    context: { ...base.context, onboarding: { ...base.context.onboarding, nextStep } },
  }
}

describe('backendResumeStep — the backend pointer decides', () => {
  it('opens where the backend says, not where the resources imply', () => {
    // The case that proves the point. Verified on a submitted account: three products,
    // two priced, delivery and payments saved. The account "looks" incomplete at Step 6;
    // the vendor genuinely finished Step 8 and the backend reports 9.
    const stranded = withNextStep(9, {
      products: [
        ...PRODUCTS,
        { vendorProductId: 901, platformProductId: 32, platformCategoryId: 10, name: 'Apple Juice', measurementId: 2 },
      ],
    })

    expect(earliestIncompleteStep(stranded)).toBe(6)
    expect(backendResumeStep(stranded.context)).toBe(9)
  })

  it('takes next_step verbatim across the setup range', () => {
    for (const step of [3, 4, 5, 6, 7, 8, 9, 10] as const) {
      expect(backendResumeStep(withNextStep(step).context)).toBe(step)
    }
  })

  it('treats a post-setup pointer as the review step', () => {
    // The backend reports 11 once setup is complete.
    expect(backendResumeStep(withNextStep(11).context)).toBe(10)
    expect(backendResumeStep(withNextStep(99).context)).toBe(10)
  })

  it('never sends a signed-in vendor back to the identity steps', () => {
    // Steps 1-2 establish the session that is already established.
    expect(backendResumeStep(withNextStep(1).context)).toBe(3)
    expect(backendResumeStep(withNextStep(2).context)).toBe(3)
  })

  it('resumes unfinished setup even when the store is active', () => {
    const submitted = withNextStep(6, {
      context: {
        ...SUBMITTED_CONTEXT,
        onboarding: { ...SUBMITTED_CONTEXT.onboarding, nextStep: 6 },
      },
    })
    expect(isStoreSubmitted(submitted)).toBe(false)
    expect(backendResumeStep(submitted.context)).toBe(6)
  })

  it('falls back to the derivation only when the field is missing', () => {
    expect(backendResumeStep(withNextStep(null).context)).toBeNull()
  })
})

describe('derivedResumeStep — fallback only, if the contract drops next_step', () => {
  it('still keeps a vendor past Step 6 despite an unpriced product', () => {
    // Products cannot be unassigned (403, Admin only), so a leftover unpriced product is
    // permanent. Reopening Step 6 for it would discard Steps 7 and 8 on every visit.
    const stranded = fullState({
      products: [
        ...PRODUCTS,
        { vendorProductId: 901, platformProductId: 32, platformCategoryId: 10, name: 'Apple Juice', measurementId: 2 },
      ],
    })

    expect(earliestIncompleteStep(stranded)).toBe(6)
    expect(furthestSavedStep(stranded)).toBe(8)
    expect(derivedResumeStep(stranded)).toBe(9)
  })

  it('reports the furthest step the account can prove', () => {
    expect(furthestSavedStep(fullState({ profile: { ...PROFILE, businessType: 'Others', businessTypeId: 30 }, categories: [], products: [], skus: [], checkout: null }))).toBeNull()
    expect(furthestSavedStep(fullState({ categories: [], products: [], skus: [], checkout: null }))).toBe(3)
    expect(furthestSavedStep(fullState({ products: [], skus: [], checkout: null }))).toBe(4)
    expect(furthestSavedStep(fullState({ skus: [], checkout: null }))).toBe(5)
    expect(furthestSavedStep(fullState({ checkout: null }))).toBe(6)
    expect(furthestSavedStep(fullState({ checkout: { ...CHECKOUT, payments: [] } }))).toBe(7)
    expect(furthestSavedStep(fullState())).toBe(8)
    expect(furthestSavedStep(fullState({ context: SUBMITTED_CONTEXT }))).toBe(10)
  })

  it('never runs ahead of a genuine gap at the front of setup', () => {
    // Nothing saved past categories, so there is no work to protect: open at the gap.
    const early = fullState({ products: [], skus: [], checkout: null })
    expect(derivedResumeStep(early)).toBe(5)
  })

  it('stops at 9 before submission, and 10 afterwards', () => {
    expect(derivedResumeStep(fullState())).toBe(9)
    expect(derivedResumeStep(fullState({ context: SUBMITTED_CONTEXT }))).toBe(10)
  })

  it('opens a brand-new account at Step 3', () => {
    expect(derivedResumeStep(fullState({
      profile: { ...PROFILE, businessType: 'Others', businessTypeId: 30 }, categories: [], products: [], skus: [], checkout: null,
    }))).toBe(3)
  })
})

describe('the appliers over a whole account', () => {
  it('hydrates every step the account can supply', () => {
    const { draft } = composeByHand(fullState())

    expect(draft.currentStep).toBe(9)
    expect(draft.mobileVerified).toBe(true)
    expect(draft.business.businessType).toEqual({ ...BUSINESS_TYPE, displayOrder: null })
    expect(draft.categories.map((category) => category.id)).toEqual([10])
    expect(draft.products.map((product) => product.id)).toEqual([31])
    expect(draft.skus).toHaveLength(1)
    expect(draft.skus[0]).toMatchObject({ id: 'sku-4021', productId: 31, name: 'Orange Juice', salePrice: 160 })
    expect(draft.delivery.fixedWindow).toEqual({ minDeliveryDays: 1, maxDeliveryDays: 4 })
    expect(draft.delivery.slots).toEqual([{ id: 'slot-1', startTime: '09:00', endTime: '12:00' }])
    expect(draft.payments).toContainEqual({ type: 'CASH_ON_DELIVERY', enabled: true, isDefault: true })
    expect(draft.storefront.storeName).toBe('SK Organic Store')
  })

  it('preserves the hidden size fields the account supplies and defaults the rest', () => {
    // Step 6 no longer edits a size's name, description, or per-size fulfilment. Resume must
    // still carry the name and description the account holds so hiding the controls never
    // erases them, and default the fulfilment flags the SKU read never returns.
    const { draft } = composeByHand(fullState())

    expect(draft.skus[0]).toMatchObject({
      name: 'Orange Juice',
      description: 'Cold pressed',
      homeDelivery: true,
      storePickup: true,
    })
  })

  it("derives each SKU's measurement from its product and falls a stale unit back", () => {
    // The product is measured by VOLUME (id 2); a SKU stored in 'kg' predates that or was
    // written directly. Resume derives the measurement from the product and snaps the unit
    // to a valid one for it rather than resuming an off-product measurement.
    const { draft } = composeByHand(
      fullState({ skus: [{ ...SKUS[0], unit: 'kg' }] }),
    )

    expect(draft.skus[0].measurementType).toBe('VOLUME')
    expect(draft.skus[0].unit).toBe('L')
  })

  it('hydrates a submitted vendor too, not just an unfinished one', () => {
    // A submitted store still has to show its own catalog and settings on Steps 3-9.
    const { draft } = composeByHand(fullState({ context: SUBMITTED_CONTEXT }))

    expect(draft.currentStep).toBe(10)
    expect(draft.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(draft.categories).toHaveLength(1)
    expect(draft.products).toHaveLength(1)
    expect(draft.skus).toHaveLength(1)
    expect(draft.payments.find((payment) => payment.type === 'CASH_ON_DELIVERY')?.enabled).toBe(true)
  })

  it('restores the order WhatsApp number as a ten-digit national number', () => {
    // Nothing else can supply it: the storefront read 404s before approval, and runtime
    // state is never persisted. Step 9 now holds national digits, so that is what resume gives.
    const { orderWhatsapp } = composeByHand(fullState())
    expect(orderWhatsapp).toBe('9876543210')
  })

  it('strips a stored +91 country code back to the national number', () => {
    const { orderWhatsapp } = composeByHand(
      fullState({ profile: { ...PROFILE, contactNumber: '+919876543210' } }),
    )
    expect(orderWhatsapp).toBe('9876543210')
  })

  it('leaves the order number empty when the stored value is not an Indian mobile', () => {
    // An unconvertible number yields an empty field and the vendor simply re-enters it,
    // rather than seeding Step 9 with a value its validator would reject anyway.
    const { orderWhatsapp } = composeByHand(
      fullState({ profile: { ...PROFILE, contactNumber: '+14155552671' } }),
    )
    expect(orderWhatsapp).toBe('')
  })

  it('leaves an unconfigured vendor at Step 3 with an empty draft', () => {
    const { draft } = composeByHand(fullState({
      profile: { ...PROFILE, businessType: 'Others', businessTypeId: 30 }, categories: [], products: [], skus: [], checkout: null,
    }))

    expect(draft.currentStep).toBe(3)
    expect(draft.business.businessType).toBeNull()
    expect(draft.categories).toEqual([])
  })
})

describe('the account’s catalog artwork', () => {
  const icon = 'https://cdn.example.test/vendor/icon.svg'
  const imageUrl = 'https://cdn.example.test/vendor/image.jpg'
  const options = { edited: new Set<OnboardingStep>(), submitted: false }

  it('carries a category’s icon and image into the draft, or null', () => {
    const { categories } = applyCategories(createEmptyOnboardingDraft(), [
      { ...CATEGORIES[0], icon, imageUrl },
      { ...CATEGORIES[0], vendorCategoryId: 502, platformCategoryId: 11 },
    ], options)
    expect(categories[0]).toMatchObject({ id: 10, icon, imageUrl })
    expect(categories[1]).toMatchObject({ id: 11, icon: null, imageUrl: null })
  })

  it('carries a product’s icon and image into the draft, or null', () => {
    const { products } = applyProducts(createEmptyOnboardingDraft(), [
      { ...PRODUCTS[0], icon, imageUrl },
      { ...PRODUCTS[0], vendorProductId: 901, platformProductId: 32 },
    ], options)
    expect(products[0]).toMatchObject({ id: 31, icon, imageUrl })
    expect(products[1]).toMatchObject({ id: 32, icon: null, imageUrl: null })
  })

  it('stays readable as a stored draft', () => {
    let draft = applyCategories(createEmptyOnboardingDraft(), [{ ...CATEGORIES[0], icon, imageUrl }], options)
    draft = applyProducts(draft, [{ ...PRODUCTS[0], icon, imageUrl }], options)
    const stored = parsePersistedEnvelope({
      version: ONBOARDING_DRAFT_VERSION,
      ownerId: '91',
      revision: 1,
      updatedAt: '2026-08-28T00:00:00.000Z',
      furthestVisitedStep: 6,
      draft: toPersistedDraft(draft),
      previewSnapshot: null,
    })
    expect(stored?.draft.categories).toEqual(draft.categories)
    expect(stored?.draft.products).toEqual(draft.products)
  })
})

describe('a resumed draft is submittable', () => {
  it('raises no readiness issues once Step 9 branding is confirmed', () => {
    // The end-to-end guard: everything the account gave back has to survive the wizard's
    // own validators, or the vendor is blocked on Step 6 and Step 10 with no way forward.
    const resumed = composeByHand(fullState({ context: SUBMITTED_CONTEXT }))
    const runtime = {
      ...createEmptyRuntimeState(),
      orderWhatsapp: resumed.orderWhatsapp,
      paymentDetails: resumePaymentDetails(CHECKOUT, createEmptyRuntimeState().paymentDetails),
    }
    const draft = {
      ...resumed.draft,
      storefront: { ...resumed.draft.storefront, businessLocation: 'Indore' },
    }

    expect(readinessIssues(draft, runtime)).toEqual([])
  })
})

describe('a record without `business_type_id` still produces a loadable draft', () => {
  // A record without the id names no type, while the vendor's categories load fine.
  // Attributing those categories to business type `0` used to make the draft unpersistable —
  // the validator rejects a zero reference id — so it came back as "your saved draft is
  // damaged" on the next reload.
  function stateWithoutTypeId(): ServerOnboardingState {
    return fullState({ profile: { ...PROFILE, businessTypeId: null } })
  }

  it('records unknown attribution as null rather than zero', () => {
    const { draft } = composeByHand(stateWithoutTypeId())

    expect(draft.business.businessType).toBeNull()
    expect(draft.categories.length).toBeGreaterThan(0)
    for (const category of draft.categories) {
      expect(category.businessTypeId).toBeNull()
    }
  })

  it('round-trips through the draft validator', () => {
    const { draft } = composeByHand(stateWithoutTypeId())
    const envelope = {
      version: ONBOARDING_DRAFT_VERSION,
      revision: 1,
      updatedAt: new Date().toISOString(),
      ownerId: '91',
      furthestVisitedStep: draft.currentStep,
      editedSteps: [],
      draft: toPersistedDraft(draft),
      previewSnapshot: null,
    }

    expect(parsePersistedEnvelope(JSON.parse(JSON.stringify(envelope)))).not.toBeNull()
  })
})

describe('accountBusinessType', () => {
  const record = (id: number | null, name: string | null): VendorProfile => ({ ...PROFILE, businessTypeId: id, businessType: name })

  it('is the vendor record’s type id and name', () => {
    for (const stepSaved of [false, true]) {
      expect(accountBusinessType(record(1, ' Dairy '), stepSaved)).toEqual({ id: 1, name: 'Dairy', icon: null, displayOrder: null })
    }
  })

  it('counts Others only once Step 3 is saved', () => {
    expect(accountBusinessType(record(30, 'Others'), false)).toBeNull()
    expect(accountBusinessType(record(30, 'Others'), true)).toEqual({ id: 30, name: 'Others', icon: null, displayOrder: null })
  })

  it('is unknown without a type id, a name or a record', () => {
    expect(accountBusinessType(record(null, 'Dairy'), true)).toBeNull()
    expect(accountBusinessType(record(1, ' '), true)).toBeNull()
    expect(accountBusinessType(record(1, null), true)).toBeNull()
    expect(accountBusinessType(null, true)).toBeNull()
  })
})

describe('stepResources', () => {
  it.each([
    [1, false, [], false],
    [2, false, [], false],
    [3, false, ['profile'], false],
    [4, false, ['profile', 'categories'], false],
    [5, false, ['profile', 'categories', 'products'], true],
    [6, false, ['profile', 'categories', 'products', 'skus'], true],
    [7, false, ['checkout'], false],
    [8, false, ['checkout'], false],
    [9, false, ['profile', 'logo', 'banner'], false],
    [10, false, ['profile', 'categories', 'products', 'skus', 'checkout', 'logo', 'banner'], true],
    [10, true, ['profile'], false],
  ] as const)('Step %i (submitted: %s) needs %j, units %s', (step, submitted, account, units) => {
    expect(stepResources(step, { submitted })).toEqual({ account, units })
  })

  it('gives a submitted store the same sets as anyone else on Steps 3-9', () => {
    for (const step of [3, 4, 5, 6, 7, 8, 9] as const) {
      expect(stepResources(step, { submitted: true })).toEqual(stepResources(step, { submitted: false }))
    }
  })
})

describe('per-resource appliers', () => {
  const NONE: ResumeApplyOptions = { edited: new Set(), submitted: false }

  /** A local draft distinct from anything the account would produce. */
  function localDraft() {
    const draft = createEmptyOnboardingDraft()
    return {
      ...draft,
      currentStep: 5 as OnboardingStep,
      completedSteps: [1, 2, 3, 4] as OnboardingStep[],
      catalogSource: 'sample' as const,
      business: { businessType: { ...BUSINESS_TYPE, id: 99, name: 'Local' }, businessName: 'Local' },
      categories: [{ id: 77, name: 'Local', imageUrl: null, businessTypeId: 99, description: null, displayOrder: null }],
      products: [],
      skus: [],
      delivery: { ...draft.delivery, consentTitle: 'Local terms' },
      payments: draft.payments.map((option) => ({ ...option, enabled: true })),
      storefront: { ...draft.storefront, storeName: 'Local' },
    }
  }

  it.each([
    [3, (draft: ReturnType<typeof localDraft>, options: ResumeApplyOptions) => applyBusinessType(draft, BUSINESS_TYPE, options), 'business.businessType'],
    [4, (draft: ReturnType<typeof localDraft>, options: ResumeApplyOptions) => applyCategories(draft, CATEGORIES, options), 'categories'],
    [5, (draft: ReturnType<typeof localDraft>, options: ResumeApplyOptions) => applyProducts(draft, PRODUCTS, options), 'products'],
    [6, (draft: ReturnType<typeof localDraft>, options: ResumeApplyOptions) => applySkus(draft, SKUS, PRODUCTS, SAMPLE_MEASUREMENT_CATALOG, options), 'skus'],
    [7, (draft: ReturnType<typeof localDraft>, options: ResumeApplyOptions) => applyCheckout(draft, CHECKOUT, options), 'delivery'],
    [8, (draft: ReturnType<typeof localDraft>, options: ResumeApplyOptions) => applyCheckout(draft, CHECKOUT, options), 'payments'],
    [9, (draft: ReturnType<typeof localDraft>, options: ResumeApplyOptions) => applyProfile(draft, PROFILE, options), 'storefront'],
  ] as const)('leave Step %i untouched while it has unsaved edits, unless submitted', (step, apply, path) => {
    const pick = (draft: object) => path.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], draft)
    const local = localDraft()

    const kept = apply(local, { edited: new Set([step]), submitted: false })
    expect(pick(kept)).toEqual(pick(local))

    const applied = apply(local, { edited: new Set(), submitted: false })
    expect(pick(applied)).not.toEqual(pick(local))

    const submitted = apply(local, { edited: new Set([step]), submitted: true })
    expect(pick(submitted)).toEqual(pick(applied))
  })

  it('apply the other step of a shared checkout read when only one is edited', () => {
    const local = localDraft()

    const draft = applyCheckout(local, CHECKOUT, { edited: new Set([7]), submitted: false })

    expect(draft.delivery).toEqual(local.delivery)
    expect(draft.payments).toEqual(applyCheckout(local, CHECKOUT, NONE).payments)
  })

  it('resume a post-order charge vendor without turning it into a flat charge', () => {
    const draft = applyCheckout(
      createEmptyOnboardingDraft(),
      {
        ...CHECKOUT,
        shippingStrategyType: 'CALCULATED_AFTER_ORDER',
        shippingConfig: { deliveryCharge: null, freeDeliveryThreshold: null },
      },
      NONE,
    )

    expect(draft.delivery.shippingStrategy).toBe('CALCULATED_AFTER_ORDER')
  })

  it('keep the business names with Step 9 edits', () => {
    const local = localDraft()

    const draft = applyProfile(local, PROFILE, { edited: new Set([9]), submitted: false })

    expect(draft.business).toEqual(local.business)
  })

  // A saved Step 9 is no longer edited, but its storefront is unreadable before approval.
  it('keep the saved Step 9 location and tagline on resume, taking only the store name from the account', () => {
    const local = localDraft()
    const saved = { ...local, storefront: { ...local.storefront, businessLocation: 'Indiranagar', tagline: 'Fresh daily' } }

    const draft = applyProfile(saved, { ...PROFILE, businessName: 'Saved Store' }, NONE)

    expect(draft.storefront).toEqual({ ...saved.storefront, storeName: 'Saved Store' })
  })

  it('take the Step 9 store name from the vendor record', () => {
    const draft = applyProfile(localDraft(), { ...PROFILE, businessName: 'Saved Store' }, NONE)

    expect(draft.storefront.storeName).toBe('Saved Store')
    expect(draft.business.businessName).toBe('Saved Store')
  })

  it('take position and progress from the account even while a step is edited', () => {
    const local = localDraft()

    const framed = applyResumeFrame(local, 7, { edited: new Set([4]), submitted: false })

    expect(framed).toMatchObject({ currentStep: 7, completedSteps: [1, 2, 3, 4, 5, 6], mobileVerified: true })
    // An edited draft keeps its catalog source, so a sample draft stays refused at Continue.
    expect(framed.catalogSource).toBe('sample')
    expect(framed.categories).toBe(local.categories)
  })

  it('reset the fields no resource owns only when nothing is edited or the store is submitted', () => {
    const local = localDraft()

    for (const options of [NONE, { edited: new Set<OnboardingStep>([4]), submitted: true }]) {
      const framed = applyResumeFrame(local, 7, options)
      expect(framed).toMatchObject({
        currentStep: 7,
        completedSteps: [1, 2, 3, 4, 5, 6],
        mobileVerified: true,
        catalogSource: createEmptyOnboardingDraft().catalogSource,
      })
      // Resource sections are the appliers' business, not the frame's.
      expect(framed.categories).toBe(local.categories)
    }
  })

  it('give saved categories no business type', () => {
    const draft = applyCategories(createEmptyOnboardingDraft(), CATEGORIES, NONE)

    expect(draft.categories.map((category) => category.businessTypeId)).toEqual([null])
  })
})
describe('stepLoadState', () => {
  const ALL_LOADED = {
    profile: 'loaded', categories: 'loaded',
    products: 'loaded', skus: 'loaded', checkout: 'loaded', logo: 'loaded', banner: 'loaded', storefront: 'loaded',
  } as const
  const with_ = (changes: Partial<Record<OnboardingResource, ResourceStatus>>) => ({ ...ALL_LOADED, ...changes })

  it('is loaded once every resource the step lists is, and the units have settled', () => {
    expect(stepLoadState(6, { submitted: false, resources: ALL_LOADED, units: 'loaded' })).toBe('loaded')
    expect(stepLoadState(6, { submitted: false, resources: ALL_LOADED, units: 'failed' })).toBe('loaded')
    expect(stepLoadState(6, { submitted: false, resources: ALL_LOADED, units: 'loading' })).toBe('loading')
    expect(stepLoadState(4, { submitted: false, resources: ALL_LOADED, units: 'idle' })).toBe('loaded')
  })

  it('waits only on what the step lists', () => {
    const checkoutOnly = { ...with_({ profile: 'idle', categories: 'failed' }), checkout: 'loaded' as const }
    expect(stepLoadState(7, { submitted: false, resources: checkoutOnly, units: 'idle' })).toBe('loaded')
    expect(stepLoadState(7, { submitted: false, resources: with_({ checkout: 'loading' }), units: 'idle' })).toBe('loading')
    expect(stepLoadState(3, { submitted: false, resources: with_({ profile: 'idle' }), units: 'idle' })).toBe('loading')
  })

  it('keeps Step 9 and review independent of optional image reads without ignoring required failures', () => {
    expect(stepLoadState(9, { submitted: false, resources: with_({ logo: 'loading', banner: 'loading' }), units: 'idle' })).toBe('loaded')
    expect(stepLoadState(9, { submitted: false, resources: with_({ logo: 'failed', banner: 'failed' }), units: 'idle' })).toBe('loaded')
    expect(stepLoadState(9, { submitted: false, resources: with_({ profile: 'failed', logo: 'failed', banner: 'failed' }), units: 'idle' })).toBe('failed')
    expect(stepLoadState(10, { submitted: false, resources: with_({ logo: 'failed', banner: 'loading' }), units: 'loaded' })).toBe('loaded')
  })

  it('fails when a listed resource failed, even while another still loads', () => {
    const resources = with_({ categories: 'failed', products: 'loading' })
    expect(stepLoadState(5, { submitted: false, resources, units: 'loading' })).toBe('failed')
    expect(stepLoadState(10, { submitted: false, resources: with_({ checkout: 'failed' }), units: 'loaded' })).toBe('failed')
  })

  it('never blocks a submitted Step 10, and waits only on the profile there', () => {
    const resources = with_({ profile: 'failed', skus: 'failed' })
    expect(stepLoadState(10, { submitted: true, resources, units: 'idle' })).toBe('loaded')
    expect(stepLoadState(10, { submitted: true, resources: with_({ categories: 'loading', products: 'failed' }), units: 'loading' })).toBe('loaded')
    expect(stepLoadState(10, { submitted: true, resources: with_({ profile: 'loading' }), units: 'idle' })).toBe('loading')
  })

  it('treats the identity steps as loaded', () => {
    const idle = with_({ profile: 'idle' })
    expect(stepLoadState(1, { submitted: false, resources: idle, units: 'idle' })).toBe('loaded')
  })
})

describe('accountResumeState', () => {
  it('feeds the resource-derived resume step from the values read one by one', () => {
    const state = accountResumeState(context({ onboarding: { status: 'IN_PROGRESS', description: null, nextStep: null } }), {
      profile: { businessName: 'Store', businessType: BUSINESS_TYPE.name, businessTypeId: BUSINESS_TYPE.id, contactNumber: '' },
      categories: [],
      products: [],
      skus: [],
      checkout: null,
    })
    expect(derivedResumeStep(state)).toBe(4)
  })
})

describe('payment methods setup does not offer', () => {
  const saved = { ...CHECKOUT, payments: [
    { type: 'CASH_ON_DELIVERY', isDefault: false, details: {} },
    { type: 'IN_STORE_PAYMENT', label: 'Pay at the store', isDefault: true, details: {} },
    { type: 'ONLINE', isDefault: false, details: {} },
    { type: 'WALLET', isDefault: false, details: {} },
  ] }
  const methods = (draft: { payments: Array<{ type: string; enabled: boolean; isDefault: boolean; label?: string }> }) =>
    draft.payments.filter((payment) => payment.enabled).map(({ type, isDefault }) => [type, isDefault])
  const kept = [['CASH_ON_DELIVERY', false], ['IN_STORE_PAYMENT', true], ['ONLINE', false], ['WALLET', false]]

  it('keeps them on a regular vendor resume', () => {
    const draft = applyCheckout(createEmptyOnboardingDraft(), saved, { edited: new Set(), submitted: false })
    expect(methods(draft)).toEqual(kept)
    expect(draft.payments.find(({ type }) => type === 'IN_STORE_PAYMENT')?.label).toBe('Pay at the store')
    expect(readinessIssues(draft, createEmptyRuntimeState()).filter(({ step }) => step === 8)).toEqual([])
  })

})
