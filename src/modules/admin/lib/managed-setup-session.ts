import { createStore } from 'zustand/vanilla'
import { createEmptyOnboardingDraft } from '@/modules/vendor/data/onboarding-defaults'
import { invalidateReferenceCache } from '@/modules/vendor/lib/onboarding-catalog-cache'
import {
  mergeAccountFields,
  RESOURCE_FIELDS,
  withoutSteps,
  type DraftField,
  type FieldEdits,
} from '@/modules/vendor/lib/onboarding-draft-merge'
import { mergeRuntimeRecord } from '@/modules/vendor/lib/onboarding-freshness'
import { checkoutWriteInput, completedBefore, stepSnapshot, type SavedBaselines } from '@/modules/vendor/lib/onboarding-progress'
import { invalidateOnboardingResources } from '@/modules/vendor/lib/onboarding-resource-cache'
import {
  applyCategories,
  applyCheckout,
  applyProducts,
  applySkus,
  backendResumeStep,
  checkoutBaselines,
  loadAccountResource,
  loadPlatformMeasurements,
} from '@/modules/vendor/lib/onboarding-resume'
import { savedCatalog, stepSaveDraft } from '@/modules/vendor/lib/onboarding-saved-catalog'
import { isAccountSkuId, serverSkuIdOf } from '@/modules/vendor/lib/onboarding-sku-id'
import { persistStep, savedResources, stepErrorField } from '@/modules/vendor/lib/onboarding-sync'
import { announceAccountWrite, pageAwayEpoch } from '@/modules/vendor/lib/page-away'
import { deriveStoreState } from '@/modules/vendor/lib/store-state'
import { invalidateVendorContext, vendorContextIsCurrent } from '@/modules/vendor/lib/vendor-context-cache'
import { createOnboardingStore } from '@/modules/vendor/store/onboarding-store'
import type {
  OnboardingRuntimeState,
  OnboardingStep,
  ValidationIssue,
  VendorOnboardingDraftV1,
} from '@/modules/vendor/types/onboarding'
import {
  getErrorMessage,
  vendorOnboardingService,
  type CheckoutOptionsSnapshot,
  type VendorCategoryRef,
  type VendorContext,
  type VendorProductRef,
  type VendorSkuRef,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import {
  awaitingApproval,
  isUntouchedSize,
  type ManagedSetupResource,
  type ManagedSetupSection,
} from './managed-setup-sections'

/** `ended`: the workspace closed or the session changed, so there is nobody to tell. */
export type ManagedSetupSaveOutcome =
  | { kind: 'saved' }
  | { kind: 'invalid'; issues: ValidationIssue[] }
  | { kind: 'failed'; issue: ValidationIssue }
  | { kind: 'locked'; message: string }
  | { kind: 'ended' }

type AccountReads = {
  categories?: VendorCategoryRef[]
  products?: VendorProductRef[]
  sizes?: { skus: VendorSkuRef[]; products: VendorProductRef[] }
  /** `null` is an answer too: no checkout is saved yet. */
  checkout?: CheckoutOptionsSnapshot | null
}

/** What sections need to know of the account beyond the draft and its saved copy. */
export type ManagedSetupAccount = {
  /** Whether a checkout is saved. Taken as saved until a read says otherwise. */
  checkoutSaved: boolean
}

/** The account's own copy, whatever is edited here. */
const ACCOUNT_COPY = { edited: new Set<OnboardingStep>(), submitted: false }

/**
 * One visit to a managed store's setup: its in-memory draft, the account reads behind it and the
 * saves made from it. It belongs to the store it was created for and the administrator signed in
 * when it started; once either has gone, nothing more is applied or written.
 *
 * Reads are merged field by field with unsaved edits, as in a vendor's own setup, and a section's
 * save sends only that section, so unsaved edits elsewhere stay where they are.
 */
export function createManagedSetupSession(vendorId: string, refreshContext: () => Promise<VendorContext>) {
  const store = createOnboardingStore('memory')
  const account = createStore<ManagedSetupAccount>(() => ({ checkoutSaved: true }))
  let active = false
  let ownerId: string | null = null
  let context: VendorContext | null = null
  let measurementsLoaded = false
  /** The away count (`page-away`) each resource was read at. */
  const readAt: Partial<Record<ManagedSetupResource, number>> = {}
  /** Resources a failed save may have changed in ways not read back. */
  const unsettled = new Set<ManagedSetupResource>()
  /** Saves that have landed or failed; a read begun before one may predate it. */
  let writes = 0

  /** The administrator who started the visit is still the one signed in. */
  const ownerSignedIn = () => {
    const user = useAuthStore.getState().user
    return user?.id === ownerId && user.role === 'admin'
  }

  const isCurrent = () => active && ownerSignedIn()

  /** Payment details live outside the draft: as typed, unless given. */
  const writeDraft = (
    draft: VendorOnboardingDraftV1,
    edits: FieldEdits,
    paymentDetails = store.getState().runtime.paymentDetails,
  ) => {
    store.getState().applyResumedDraft(draft, 10, { paymentDetails }, { frameApplied: false, edits })
  }

  const applyContext = (next: VendorContext) => {
    context = next
    const state = store.getState()
    const { limits, usage } = next.subscription
    state.setCategoryLimit(limits.maxCategories)
    state.setProductLimit(limits.maxProducts)
    state.setSkuLimit(limits.maxSkus)
    state.setAccountCatalog({ skuUsage: usage.skus })
    // Only these follow a submitted store's rules: sizes locked while approval is awaited, even
    // when suspended, then edited in place once open. Any other store is edited as one setting up.
    const open = deriveStoreState(next, { coercePendingApproval: false }) === 'OPEN'
    state.setStoreSubmission(awaitingApproval(next) || open
      ? { storeIdentifier: next.storeIdentifier, approvalStatus: next.approvalStatus, vendorStatus: next.vendorStatus }
      : null)
    const completedSteps = completedBefore(backendResumeStep(next) ?? 3)
    writeDraft({
      ...state.draft,
      completedSteps: [...new Set([...state.draft.completedSteps, ...completedSteps])].sort((a, b) => a - b),
    }, state.fieldEdits)
  }

  /**
   * The account's sizes with the products they belong to. The size list leaves out switched-off
   * sizes, so those this visit knows are read by id: they stay editable and keep counting.
   */
  const readSizes = async (): Promise<NonNullable<AccountReads['sizes']>> => {
    const [listed, products] = await Promise.all([
      loadAccountResource(vendorId, 'skus'),
      loadAccountResource(vendorId, 'products'),
    ])
    const listedIds = new Set(listed.map((sku) => sku.skuId))
    const unlisted = await Promise.all(store.getState().accountCatalog.skuIds
      .filter((id) => !listedIds.has(id))
      .map((id) => vendorOnboardingService.getVendorSku(vendorId, id, { withPrice: true })))
    return { skus: [...listed, ...unlisted.filter((sku): sku is VendorSkuRef => sku !== null)], products }
  }

  const applyReads = (reads: AccountReads) => {
    const state = store.getState()
    const empty = createEmptyOnboardingDraft()
    const baselines: SavedBaselines = {}
    let { draft, fieldEdits: edits } = state
    let { paymentDetails } = state.runtime
    const merge = (accountCopy: VendorOnboardingDraftV1, fields: readonly DraftField[]) => {
      ({ draft, edits } = mergeAccountFields({ local: draft, account: accountCopy, fields, edits, submitted: false }))
    }
    if (reads.categories) {
      merge(applyCategories(draft, reads.categories, ACCOUNT_COPY), RESOURCE_FIELDS.categories)
      baselines[4] = { categories: applyCategories(empty, reads.categories, ACCOUNT_COPY).categories }
      state.setAccountCatalog({ categoryIds: reads.categories.map((item) => item.platformCategoryId) })
    }
    if (reads.products) {
      merge(applyProducts(draft, reads.products, ACCOUNT_COPY), RESOURCE_FIELDS.products)
      baselines[5] = { products: applyProducts(empty, reads.products, ACCOUNT_COPY).products }
      state.setAccountCatalog({ productIds: reads.products.map((item) => item.platformProductId) })
    }
    if (reads.sizes) {
      const { skus, products } = reads.sizes
      const measurements = state.measurementCatalog
      // An empty starter row gives way to sizes the account now holds; Sizes adds it back if needed.
      draft = { ...draft, skus: draft.skus.filter((sku) => !isUntouchedSize(sku, measurements)) }
      merge(applySkus(draft, skus, products, measurements, ACCOUNT_COPY), RESOURCE_FIELDS.skus)
      baselines[6] = { skus: applySkus(empty, skus, products, measurements, ACCOUNT_COPY).skus }
      state.setAccountCatalog({ skuIds: skus.map((sku) => sku.skuId) })
    }
    if (reads.checkout !== undefined) {
      merge(applyCheckout(draft, reads.checkout, ACCOUNT_COPY), RESOURCE_FIELDS.checkout)
      const saved = checkoutBaselines(reads.checkout)
      // Before the first read nothing can have been typed, so what is there counts as saved.
      const known = state.savedBaselines[8]?.paymentDetails ?? paymentDetails
      paymentDetails = mergeRuntimeRecord(paymentDetails, known, saved[8]!.paymentDetails)
      Object.assign(baselines, saved)
      account.setState({ checkoutSaved: reads.checkout !== null })
    }
    state.recordSavedBaselines(baselines)
    writeDraft(draft, edits, paymentDetails)
  }

  const missingReads = (section: ManagedSetupSection) => {
    const now = pageAwayEpoch(vendorId)
    return section.resources.filter((resource) => readAt[resource] !== now)
  }

  const isLoaded = (section: ManagedSetupSection) => context !== null && vendorContextIsCurrent(vendorId)
    && !missingReads(section).length && (measurementsLoaded || !section.usesMeasurements)

  /** Read what the section still needs and merge it in. Rejects if a read fails, applying none. */
  const load = async (section: ManagedSetupSection): Promise<void> => {
    if (!vendorContextIsCurrent(vendorId)) {
      const fresh = await refreshContext()
      if (!isCurrent()) return
      applyContext(fresh)
    }
    for (;;) {
      const missing = missingReads(section)
      const now = pageAwayEpoch(vendorId)
      const startedAt = writes
      const wants = (resource: ManagedSetupResource) => missing.includes(resource)
      const [measurements, categories, products, sizes, checkout] = await Promise.all([
        section.usesMeasurements && !measurementsLoaded ? loadPlatformMeasurements() : undefined,
        wants('categories') ? loadAccountResource(vendorId, 'categories') : undefined,
        wants('products') ? loadAccountResource(vendorId, 'products') : undefined,
        wants('skus') ? readSizes() : undefined,
        wants('checkout') ? loadAccountResource(vendorId, 'checkout') : undefined,
      ])
      if (!isCurrent()) return
      if (measurements) {
        store.getState().setMeasurementCatalog(measurements)
        store.getState().setProductMeasurementCatalog(measurements)
        measurementsLoaded = true
      }
      // A save landed meanwhile, so these may be from before it.
      if (startedAt !== writes) continue
      applyReads({ categories, products, sizes, checkout })
      for (const resource of missing) readAt[resource] = now
      return
    }
  }

  /** What any write attempt may have made stale: here, in the shell's account and in other tabs. */
  const accountWritten = (section: ManagedSetupSection, authored: boolean) => {
    writes += 1
    invalidateOnboardingResources(vendorId, savedResources(section.step))
    if (authored) invalidateReferenceCache()
    invalidateVendorContext(vendorId)
    announceAccountWrite(vendorId)
    // Plan usage and store state, for this workspace and every managed screen after it. A failed
    // read leaves the context marked stale, and the next load or save reads it again.
    if (ownerSignedIn()) void refreshContext().catch(() => undefined)
  }

  /**
   * After a size save that failed part way: what the account now holds becomes the saved copy, and
   * a row whose size did get stored takes that size's id, so a retry updates it instead of adding
   * it again. What was typed stays.
   */
  const settleSizes = async () => {
    const { skus, products } = await readSizes()
    if (!isCurrent()) return
    const state = store.getState()
    const saved = applySkus(createEmptyOnboardingDraft(), skus, products, state.measurementCatalog, ACCOUNT_COPY).skus
    const claimed = new Set(state.draft.skus.map((sku) => sku.id))
    const skuIdByDraftId: Record<string, number> = {}
    for (const sku of state.draft.skus) {
      if (isAccountSkuId(sku.id)) continue
      const stored = saved.find((item) => !claimed.has(item.id) && item.productId === sku.productId
        && item.quantity === sku.quantity && item.unit === sku.unit
        && item.listPrice === sku.listPrice && item.salePrice === sku.salePrice)
      if (!stored) continue
      claimed.add(stored.id)
      skuIdByDraftId[sku.id] = serverSkuIdOf(stored.id)!
    }
    state.recordAssignment({ skuIds: skus.map((sku) => sku.skuId), skuIdByDraftId })
    state.recordSavedBaselines({ 6: { skus: saved } })
    const { draft, fieldEdits } = store.getState()
    if (fieldEdits.skus) writeDraft(draft, { ...fieldEdits, skus: { ...fieldEdits.skus, saved } })
  }

  /** Keep what a failed save did store out of reach of a discard, and off a retry. */
  const keepStoredPart = async (section: ManagedSetupSection) => {
    if (section.step === 7 || section.step === 8) {
      // Stored whole or not at all, and either section may write it next: read it again first.
      delete readAt.checkout
      return
    }
    for (const resource of savedResources(section.step)) unsettled.add(resource as ManagedSetupResource)
    const { categories, products } = savedCatalog(store.getState())
    const { recordSavedBaselines } = store.getState()
    if (section.step === 4) recordSavedBaselines({ 4: { categories } })
    if (section.step === 5) recordSavedBaselines({ 5: { products } })
    if (section.step !== 6) return
    try {
      await settleSizes()
      unsettled.delete('skus')
    } catch {
      // Still unsettled: a retry reads the account itself, and a discard reads it again.
    }
  }

  const failure = (section: ManagedSetupSection, error: unknown): ManagedSetupSaveOutcome => ({
    kind: 'failed',
    issue: {
      step: section.step,
      field: stepErrorField(section.step),
      message: getErrorMessage(error, `Could not save ${section.label.toLowerCase()}. Please try again.`),
    },
  })

  const save = async (section: ManagedSetupSection): Promise<ManagedSetupSaveOutcome> => {
    if (!isCurrent()) return { kind: 'ended' }
    // Another tab or device may have changed the account while this page was away.
    if (!isLoaded(section)) {
      try {
        await load(section)
      } catch (error) {
        return isCurrent() ? failure(section, error) : { kind: 'ended' }
      }
    }
    if (!isCurrent() || !context) return { kind: 'ended' }
    const locked = section.lock(context)
    if (locked) return { kind: 'locked', message: locked }
    const issues = section.validate(store.getState())
    if (issues.length) return { kind: 'invalid', issues }

    const { step } = section
    const state = store.getState()
    // Delivery and Payments share one write, and loading the section recorded the other's saved values.
    const sent = step === 7 || step === 8
      ? checkoutWriteInput(step, state.draft, state.runtime, state.savedBaselines)!
      : { draft: stepSaveDraft(step, state), runtime: state.runtime }
    let authored = false
    const assertCurrent = () => {
      if (!isCurrent()) throw new Error('This store is no longer open here, so saving stopped.')
    }
    try {
      await persistStep(step, vendorId, sent.draft, sent.runtime, (assignment) => {
        if (isCurrent()) store.getState().recordAssignment(assignment)
      }, (entry) => {
        authored = true
        // Throws before the entry is assigned: the steps make no such check themselves.
        assertCurrent()
        store.getState().recordCreatedEntry(entry)
      }, state.accountCatalog.skuIds, {}, isCurrent)
    } catch (error) {
      accountWritten(section, authored)
      if (!isCurrent()) return { kind: 'ended' }
      await keepStoredPart(section)
      return isCurrent() ? failure(section, error) : { kind: 'ended' }
    }
    accountWritten(section, authored)
    if (!isCurrent()) return { kind: 'ended' }
    for (const resource of savedResources(step)) unsettled.delete(resource as ManagedSetupResource)
    const latest = store.getState()
    if (step === 7 || step === 8) {
      latest.recordSavedBaselines({ 7: stepSnapshot(7, sent.draft, sent.runtime), 8: stepSnapshot(8, sent.draft, sent.runtime) })
      account.setState({ checkoutSaved: true })
    } else {
      // Read after the save: authored entries and new sizes have taken their stored ids.
      latest.recordSavedBaselines({ [step]: stepSnapshot(step, stepSaveDraft(step, latest), latest.runtime) })
    }
    latest.completeStep(step, latest.draft.currentStep)
    return { kind: 'saved' }
  }

  /**
   * Put the section back to its saved copy. Returns whether everything it needs is still loaded;
   * after a failed save that could not be read back, it must be loaded again.
   */
  const discard = (section: ManagedSetupSection): boolean => {
    const state = store.getState()
    const baseline = state.savedBaselines[section.step] as
      (Partial<VendorOnboardingDraftV1> & Partial<Pick<OnboardingRuntimeState, 'paymentDetails'>>) | undefined
    if (baseline) {
      const { paymentDetails, ...saved } = baseline
      const draft = { ...state.draft, ...saved }
      // Unsaved picks under what just left go with it; anything saved stays, whatever it is under.
      const keep = { products: new Set(state.savedBaselines[5]?.products.map((item) => item.id)), skus: new Set(state.savedBaselines[6]?.skus.map((item) => item.id)) }
      const products = draft.products.filter((product) => keep.products.has(product.id)
        || draft.categories.some((category) => category.id === product.categoryId))
      const skus = draft.skus.filter((sku) => keep.skus.has(sku.id) || products.some((product) => product.id === sku.productId))
      writeDraft({ ...draft, products, skus }, withoutSteps(state.fieldEdits, [section.step]), paymentDetails)
    }
    for (const resource of section.resources) if (unsettled.delete(resource)) delete readAt[resource]
    return isLoaded(section)
  }

  return {
    store,
    account,
    /** Begin the visit. Lists and account data from an earlier one are read again. */
    start() {
      active = true
      ownerId = useAuthStore.getState().user?.id ?? null
      invalidateOnboardingResources(vendorId, ['categories', 'products', 'skus', 'checkout'])
      invalidateReferenceCache()
    },
    end() {
      active = false
    },
    applyContext,
    /** Make the section the one being edited; `false` when it must be loaded first. */
    open(section: ManagedSetupSection): boolean {
      store.getState().goToStep(section.step)
      return isLoaded(section)
    },
    load,
    save,
    discard,
  }
}

export type ManagedSetupSession = ReturnType<typeof createManagedSetupSession>
