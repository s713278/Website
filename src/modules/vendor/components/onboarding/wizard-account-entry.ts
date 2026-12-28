import { useLayoutEffect, useRef, useState } from 'react'
import { getErrorMessage, isLiveApi, vendorOnboardingService, type MeasurementCatalog, type VendorContext, type VendorImageKind, type VendorProfile } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { readCategoryReferenceFirstPage, readProductReferenceFirstPage } from '../../hooks/use-onboarding-catalog'
import { useOnboardingDraftSession } from '../../hooks/use-onboarding-draft-session'
import { peekMeasurementCatalog } from '../../lib/measurement-catalog-cache'
import { categoryReferenceCacheKey, productReferenceCacheKey, readReferenceCache } from '../../lib/onboarding-catalog-cache'
import { invalidateOnboardingResources, peekOnboardingResource, type OnboardingResourceData } from '../../lib/onboarding-resource-cache'
import {
  accountBusinessType,
  accountResumeState,
  applyBusinessType,
  applyCategories,
  applyCheckout,
  applyProducts,
  applyProfile,
  applyResumeFrame,
  applySkus,
  applyStorefront,
  backendResumeStep,
  checkoutBaselines,
  derivedResumeStep,
  isStoreSubmitted,
  isVendorApproved,
  loadAccountResource,
  measurementCatalogsForResume,
  requiredStepResources,
  resumeOrderWhatsapp,
  resumePaymentDetails,
  resumeStorefrontWhatsapp,
  savedBusinessType,
  stepResources,
  type OnboardingResource,
} from '../../lib/onboarding-resume'
import { loadStepResources } from '../../lib/onboarding-server-state'
import { resumedCatalogFingerprints, stepSaveFingerprint } from '../../lib/onboarding-sync'
import { completedBefore, pendingSteps, stepSnapshot, type AccountStep, type SavedBaselines } from '../../lib/onboarding-progress'
import { savedCatalog, stepCatalog } from '../../lib/onboarding-saved-catalog'
import { RESOURCE_FIELDS, mergeAccountFields, pruneOrphans, stepFields, withSavedValues, withUnknownEdits, type DraftField } from '../../lib/onboarding-draft-merge'
import { createEmptyOnboardingDraft } from '../../data/onboarding-defaults'
import { invalidateVendorContext, loadVendorContext, peekVendorContext, vendorContextIsCurrent } from '../../lib/vendor-context-cache'
import { correctedStep, correctionReads, holdsStep, isCheckedPosition, ownRead, type CheckedPosition, type SavedSetup } from '../../lib/onboarding-progress-reset'
import { mergeRuntimeRecord, mergeRuntimeValue, revalidationReads } from '../../lib/onboarding-freshness'
import { announceAccountWrite, pageAwayEpoch } from '../../lib/page-away'
import { selectStoreIsApproved, selectStoreIsSubmitted, useOnboardingStore } from '../../store/onboarding-store'
import type { OnboardingStep } from '../../types/onboarding'
import type { AccountLoadView, OnboardingState } from './wizard-helpers'

const ACCOUNT_RESOURCES: readonly OnboardingResource[] = ['profile', 'categories', 'products', 'skus', 'checkout', 'logo', 'banner', 'storefront']
/** The steps whose draft each resource's applier fills. */
const RESOURCE_STEPS: Record<OnboardingResource, readonly OnboardingStep[]> = {
  profile: [3, 9], categories: [4], products: [5], skus: [6], checkout: [7, 8], logo: [9], banner: [9], storefront: [9],
}

const ACCOUNT_STEPS: readonly OnboardingStep[] = [3, 4, 5, 6, 7, 8, 9]

/**
 * Clear what an account write made stale in the shared caches: the written resources and the
 * vendor context (it carries `next_step`, plan usage and store state). Units are platform
 * data, so they stay. This browser's other tabs are told too, so their next write reads the
 * account again first.
 */
export function dropWrittenAccountData(vendorId: string, resources: readonly OnboardingResource[]) {
  invalidateOnboardingResources(vendorId, resources)
  invalidateVendorContext(vendorId)
  announceAccountWrite(vendorId)
}

export const IDLE_LOAD_VIEW: AccountLoadView = {
  context: 'idle',
  resources: {
    profile: 'idle', categories: 'idle', products: 'idle', skus: 'idle', checkout: 'idle', logo: 'idle', banner: 'idle', storefront: 'idle',
  },
  units: 'idle',
  categoryList: 'idle',
  productPanel: 'idle',
  correcting: null,
}

export type AccountEntry = {
  /** Start, or join, whatever the step needs that this visit has not read yet. */
  requestStep: (step: OnboardingStep) => void
  /** Start the step's account reads ahead of it opening, without touching this visit's view. */
  prefetchStep: (step: OnboardingStep) => void
  /** Re-read the context if it failed, and the step's failed resources. */
  retry: (step: OnboardingStep) => void
  retryImage: (kind: VendorImageKind) => void
  recordImage: (kind: VendorImageKind, url: string) => void
  /** Whether a write from the step must read the account again first: the page has been away since. */
  isStale: (step: OnboardingStep) => boolean
  /**
   * Read again what a write from the step is built from, and merge it in (`onboarding-freshness`).
   * `freshContext` reads the context even without an away, joining no earlier request.
   */
  revalidate: (step: OnboardingStep, options?: { freshContext?: boolean }) => Promise<RevalidationOutcome>
  cancel: () => void
}

/**
 * `current`: the write may go ahead on what the draft now holds; `typeSaved` when these reads
 * show Step 3 saved with the type the draft holds. `blocked`: the store was submitted or
 * approved elsewhere, so the visit is starting again.
 */
export type RevalidationOutcome = { kind: 'current'; typeSaved?: boolean } | { kind: 'blocked' } | { kind: 'failed'; error: unknown } | { kind: 'ended' }

/**
 * Whether the account changed beyond what a merge applies: submission, or a submitted store's
 * approval, which decide what is editable and where the wizard opens. Judged against what the
 * wizard holds, which this tab's own submission also updates. The visit then starts again.
 */
function accountStatusChanged(state: OnboardingState, next: VendorContext): boolean {
  const submitted = isStoreSubmitted({ context: next })
  return selectStoreIsSubmitted(state) !== submitted
    || (submitted && selectStoreIsApproved(state) !== isVendorApproved({ context: next }))
}

/**
 * Whether the account counts Step 3 as saved. The context is current after a write, so its
 * `next_step` decides; without one, only a named business type on the vendor record does.
 */
function stepThreeSaved(context: VendorContext, profile: VendorProfile | null, submitted: boolean): boolean {
  if (submitted || isStoreSubmitted({ context })) return true
  const next = context.onboarding.nextStep
  if (next != null && Number.isInteger(next)) return next > 3
  return savedBusinessType(profile) !== null
}

/**
 * One wizard visit's reads of the vendor's account, applied to the draft as each lands.
 *
 * The context and the profile are read at once; every other resource only when a step
 * that needs it opens. Each result is applied the moment it lands, whatever step is on
 * screen, through the per-resource appliers, merged field by field with unsaved edits
 * (`mergeAccountFields`); a submitted store takes the account's copy everywhere. Nothing is
 * applied without a context. A result for a visit that
 * has ended, or for another vendor, is dropped.
 */
function startAccountEntry(
  vendorId: string,
  hooks: {
    setView: (view: AccountLoadView) => void
    setContextError: (message: string | null) => void
    savedSteps: { current: Partial<Record<OnboardingStep, string>> }
    /** Start the visit again, as on entry. */
    restart: () => void
  },
): AccountEntry {
  let cancelled = false
  const view: AccountLoadView = { ...IDLE_LOAD_VIEW, resources: { ...IDLE_LOAD_VIEW.resources } }
  const values: Partial<OnboardingResourceData> = {}
  // `undefined` while unsettled; `null` after a failed read, which falls back to sample units.
  let units: MeasurementCatalog | null | undefined
  const applied = new Set<OnboardingResource>()
  const versions: Partial<Record<OnboardingResource | 'units', number>> = {}
  const vouched = new Set<OnboardingStep>()
  let context: VendorContext | null = null
  // The away count (`page-away`) each applied read started in; an older one predates an away.
  let contextReadAt = -1
  const readAt: Partial<Record<OnboardingResource, number>> = {}
  // While a revalidation applies fresh reads: the saved baselines from before them, against
  // which runtime-only values (payment details, WhatsApp numbers) are merged.
  let priorBaselines: SavedBaselines | null = null
  // The account's WhatsApp numbers from a storefront read a revalidation applied.
  let accountWhatsapp: { orderWhatsapp: string; supportWhatsapp: string } | null = null
  // The step the account resumes at, which bounds the steps a resume vouches for.
  let resumeAt: OnboardingStep | null = null
  // No usable pointer: the step is derived once every resource has been read.
  let derivePending = false
  let storeDetailsBaselined = false
  // Step 4 or 5 is open, so its first list page is wanted; and the list each was read for.
  let categoryListWanted = false
  let categoryListKey: string | null = null
  let productPanelWanted = false
  let productPanelKey: string | null = null
  // TEMP(onboarding-progress-reset): the position still to be checked, once its step's own read
  // lands; the latest position any context read this visit gave; and whether the account once
  // stood later than it now says, so a logo or banner may be saved.
  let uncheckedPosition: CheckedPosition | null = null
  let latestPosition = 0
  let imagesMayBeSaved = false

  const store = () => useOnboardingStore.getState()
  const isCurrent = () => !cancelled && useAuthStore.getState().user?.vendorId === vendorId
  const publish = () => hooks.setView({ ...view, resources: { ...view.resources } })

  const landValue = <R extends OnboardingResource>(resource: R, value: OnboardingResourceData[R], at = pageAwayEpoch(vendorId)) => {
    if (view.resources[resource] === 'loaded') return
    values[resource] = value
    readAt[resource] = at
    view.resources[resource] = 'loaded'
    // What the account holds counts against the plan limits whatever the draft says.
    if (resource === 'categories') {
      store().setAccountCatalog({ categoryIds: values.categories!.map((category) => category.platformCategoryId) })
    } else if (resource === 'products') {
      store().setAccountCatalog({ productIds: values.products!.map((product) => product.platformProductId) })
    } else if (resource === 'skus') {
      store().setAccountCatalog({ skuIds: values.skus!.map((sku) => sku.skuId) })
    }
  }

  const settleUnits = (catalog: MeasurementCatalog | null) => {
    units = catalog
    view.units = catalog ? 'loaded' : 'failed'
    // A failed read keeps sample units for sizes and no product measurement metadata.
    const catalogs = measurementCatalogsForResume(catalog)
    store().setMeasurementCatalog(catalogs.measurements)
    store().setProductMeasurementCatalog(catalogs.productMeasurementCatalog)
  }

  /**
   * Open where the account says and count what it says is done. Unsaved local edits keep
   * their sections (the appliers leave them alone) but never decide the step or progress.
   */
  const applyFrame = (openAt: OnboardingStep) => {
    const state = store()
    const submitted = selectStoreIsSubmitted(state)
    const edited = new Set(state.editedSteps)
    const draft = applyResumeFrame(state.draft, openAt, { edited, submitted })
    state.applyResumedDraft(
      draft,
      openAt,
      { paymentDetails: state.runtime.paymentDetails },
      { frameApplied: true, editsKept: edited.size > 0 && !submitted },
    )
  }

  /**
   * Every applier whose inputs have landed and that has not run yet, in one draft write. Each
   * read is merged with the draft's unsaved fields it can tell (`mergeAccountFields`), as it
   * lands: a read still on its way leaves its fields as they are.
   */
  const applyReady = () => {
    if (!context) return
    const state = store()
    const submitted = selectStoreIsSubmitted(state)
    const approved = selectStoreIsApproved(state)
    // An edited step with no fields of its own (an old-format draft) has no known saved values.
    let edits = withUnknownEdits(state.fieldEdits, state.editedSteps)
    let draft = state.draft
    let paymentDetails = state.runtime.paymentDetails
    let orderWhatsapp: string | undefined
    let supportWhatsapp: string | undefined
    const ran = (resource: OnboardingResource) => applied.add(resource)
    // Each step's saved values, as the account copy alone would set them: what pending
    // edits are measured against, whether or not the step kept its local copy.
    const baselines: SavedBaselines = {}
    const accountOnly = { edited: new Set<OnboardingStep>(), submitted }
    const empty = createEmptyOnboardingDraft()
    const merge = (account: OnboardingState['draft'], fields: readonly DraftField[], accountEmpty = false) => {
      const merged = mergeAccountFields({ local: draft, account, fields, edits, submitted, accountEmpty })
      draft = merged.draft
      edits = merged.edits
    }
    const stillEdited = (step: AccountStep) => !submitted && stepFields(step).some((field) => edits[field])

    if (!applied.has('profile') && view.resources.profile === 'loaded') {
      merge(applyProfile(draft, values.profile!, accountOnly), RESOURCE_FIELDS.profile)
      const businessType = accountBusinessType(values.profile!, stepThreeSaved(context, values.profile!, submitted))
      merge(applyBusinessType(draft, businessType, accountOnly), RESOURCE_FIELDS.businessType)
      baselines[3] = { businessType }
      // Not on a revalidation: the runtime number may be an unsaved edit, which field edits do
      // not track, and Step 9's saved numbers stay the prior ones unless a storefront read
      // tells new ones.
      if (!stillEdited(9) && !priorBaselines) orderWhatsapp = resumeOrderWhatsapp(values.profile!) || undefined
      ran('profile')
    }
    // Profile resets new-store branding, so the saved storefront applies only after it.
    if (!applied.has('storefront') && view.resources.storefront === 'loaded' && applied.has('profile')) {
      merge(applyStorefront(draft, values.storefront!), RESOURCE_FIELDS.storefront)
      const numbers = resumeStorefrontWhatsapp(values.storefront!)
      const prior = priorBaselines?.[9]
      orderWhatsapp = priorBaselines ? mergeRuntimeValue(state.runtime.orderWhatsapp, prior?.orderWhatsapp, numbers.orderWhatsapp) : numbers.orderWhatsapp
      supportWhatsapp = priorBaselines ? mergeRuntimeValue(state.runtime.supportWhatsapp, prior?.supportWhatsapp, numbers.supportWhatsapp) : numbers.supportWhatsapp
      if (priorBaselines) accountWhatsapp = numbers
      ran('storefront')
    }
    if (!applied.has('categories') && view.resources.categories === 'loaded') {
      merge(applyCategories(draft, values.categories!, accountOnly), RESOURCE_FIELDS.categories)
      baselines[4] = { categories: applyCategories(empty, values.categories!, accountOnly).categories }
      ran('categories')
    }
    if (!applied.has('products') && view.resources.products === 'loaded') {
      merge(applyProducts(draft, values.products!, accountOnly), RESOURCE_FIELDS.products)
      baselines[5] = { products: applyProducts(empty, values.products!, accountOnly).products }
      ran('products')
    }
    // Saved sizes are rebuilt against the units, so they wait for them (or their fallback).
    if (!applied.has('skus') && view.resources.skus === 'loaded' && view.resources.products === 'loaded' && units !== undefined) {
      const measurements = measurementCatalogsForResume(units).measurements
      merge(applySkus(draft, values.skus!, values.products!, measurements, accountOnly), RESOURCE_FIELDS.skus)
      baselines[6] = { skus: applySkus(empty, values.skus!, values.products!, measurements, accountOnly).skus }
      ran('skus')
    }
    if (!applied.has('checkout') && view.resources.checkout === 'loaded') {
      // No checkout saved yet: an old-format draft's delivery and payments may fill it.
      merge(applyCheckout(draft, values.checkout!, accountOnly), RESOURCE_FIELDS.checkout, values.checkout === null)
      const saved = checkoutBaselines(values.checkout!)
      if (priorBaselines) {
        paymentDetails = mergeRuntimeRecord(paymentDetails, priorBaselines[8]?.paymentDetails, saved[8]!.paymentDetails)
      } else {
        const account = resumePaymentDetails(values.checkout!, paymentDetails)
        // Setup cannot edit bank details, so an unsaved Step 8 still takes the account's.
        paymentDetails = !stillEdited(8) ? account : {
          ...paymentDetails,
          bankAccountHolderName: account.bankAccountHolderName,
          bankAccountNumber: account.bankAccountNumber,
          bankIfscCode: account.bankIfscCode,
          bankName: account.bankName,
        }
      }
      Object.assign(baselines, saved)
      ran('checkout')
    }
    // Local additions whose category or product left the draft go with it, once the parent
    // list has been merged.
    draft = pruneOrphans(draft, { products: applied.has('categories'), skus: applied.has('products') })
    for (const kind of ['logo', 'banner'] as const) {
      if (!applied.has(kind) && view.resources[kind] === 'loaded') {
        state.restoreImage(kind, values[kind]!)
        ran(kind)
      }
    }
    if (draft !== state.draft || edits !== state.fieldEdits || paymentDetails !== state.runtime.paymentDetails || orderWhatsapp !== undefined || supportWhatsapp !== undefined) {
      state.applyResumedDraft(draft, state.furthestVisitedStep, { paymentDetails, orderWhatsapp, supportWhatsapp }, { frameApplied: false, edits })
    }
    // Step 9's branding is unreadable until approval, so its saved values are the store
    // details as applied, with each unsaved field's recorded saved value in its place; unknown
    // while an unsaved field records none (an old-format draft), so the step stays pending.
    if (!storeDetailsBaselined && applied.has('profile') && (!(submitted && approved) || applied.has('storefront'))) {
      storeDetailsBaselined = true
      const latest = store()
      const saved = withSavedValues(latest.draft, latest.fieldEdits, stepFields(9))
      // A revalidation keeps the saved WhatsApp numbers it knew, unless a storefront read
      // told new ones: the runtime may hold unsaved numbers.
      const prior = priorBaselines?.[9]
      const runtime = prior ? { ...latest.runtime, ...(accountWhatsapp ?? { orderWhatsapp: prior.orderWhatsapp, supportWhatsapp: prior.supportWhatsapp }) } : latest.runtime
      if (saved) baselines[9] = stepSnapshot(9, saved, runtime)
    }
    if (Object.keys(baselines).length) store().recordSavedBaselines(baselines)

    if (derivePending && requiredStepResources(10, { submitted, approved }).every((resource) => applied.has(resource))) {
      derivePending = false
      resumeAt = derivedResumeStep(accountResumeState(context, values as OnboardingResourceData))
      // Only while the vendor is still where the fallback put them.
      if (store().draft.currentStep === 10) applyFrame(resumeAt)
    }

    // Step 3 shares Step 9's required reads. Do not mark store details restored before
    // their own reads have started; optional images may still be loading or failed.
    const storeReadsStarted = view.resources.logo !== 'idle' && view.resources.banner !== 'idle'
    const loadedSteps = ACCOUNT_STEPS.filter((step) => (step !== 9 || storeReadsStarted)
      && requiredStepResources(step, { submitted, approved }).every((resource) => applied.has(resource)))
    store().setLoadedSteps(loadedSteps)
    const imageReadsSettled = (['logo', 'banner'] as const).every((kind) => view.resources[kind] === 'loaded' || view.resources[kind] === 'failed')
    if (submitted && approved && loadedSteps.includes(9) && imageReadsSettled && !vouched.has(9)) {
      vouched.add(9)
      if (!store().editedSteps.includes(9)) {
        hooks.savedSteps.current[9] = stepSaveFingerprint(9, store().draft, store().runtime) ?? undefined
      }
    }

    // A catalog step before the resume step, taken whole from the account (with every
    // catalog step before it), already matches it: its Continue need not save again.
    if (resumeAt === null) return
    const latest = store()
    const edited = new Set(latest.editedSteps)
    const fromAccount = new Set(loadedSteps.filter((step) => submitted || !edited.has(step)))
    const prints = resumedCatalogFingerprints(latest.draft, resumeAt, fromAccount)
    for (const step of [4, 5, 6] as const) {
      const print = prints[step]
      if (!print || vouched.has(step)) continue
      vouched.add(step)
      // A save this visit already set the step's fingerprint; it stands.
      if (hooks.savedSteps.current[step]) continue
      hooks.savedSteps.current[step] = print
    }
  }

  /**
   * TEMP(onboarding-progress-reset): resume after the last step the account holds data for. A
   * vendor who opened another step meanwhile stays there, with the steps up to it reachable.
   */
  const applyCorrection = (position: CheckedPosition, saved: SavedSetup) => {
    const step = correctedStep(position, saved)
    resumeAt = step
    const state = store()
    if (state.draft.currentStep === position) return applyFrame(step)
    const completedSteps = [...new Set([...state.draft.completedSteps, ...completedBefore(step)])].sort((a, b) => a - b)
    state.applyResumedDraft(
      { ...state.draft, completedSteps },
      Math.max(state.furthestVisitedStep, step) as OnboardingStep,
      { paymentDetails: state.runtime.paymentDetails },
      { frameApplied: false },
    )
  }

  /**
   * TEMP(onboarding-progress-reset): check the account's position once its step's own read has
   * landed. Only a position that moved back reads more, through the shared cache; those reads
   * stay out of the view, so a failed one leaves the landed step, and any later one, as it was.
   */
  const checkPosition = () => {
    const position = uncheckedPosition
    if (position === null || view.resources[ownRead(position)] !== 'loaded') return
    uncheckedPosition = null
    const saved: SavedSetup = { [ownRead(position)]: values[ownRead(position)] }
    if (!holdsStep(position, saved)) return
    imagesMayBeSaved = true
    const needed = correctionReads(position)
    const cached = needed.map((resource) => peekOnboardingResource(vendorId, resource))
    const withReads = (results: readonly unknown[]): SavedSetup =>
      ({ ...saved, ...Object.fromEntries(needed.map((resource, index) => [resource, results[index]])) })
    if (cached.every((entry) => entry !== null)) {
      applyCorrection(position, withReads(cached.map((entry) => entry.value)))
      return
    }
    view.correcting = position
    const settle = (correct?: () => void) => {
      if (!isCurrent()) return
      view.correcting = null
      correct?.()
      applyReady()
      publish()
    }
    Promise.all(needed.map((resource) => loadAccountResource(vendorId, resource))).then(
      (results) => settle(() => applyCorrection(position, withReads(results))),
      () => settle(),
    )
  }

  /**
   * Step 5's default (first) panel's first product page, read alongside the step's account
   * reads into the cache the panel paints from, so the step opens with saved and listed
   * products at once and the panel makes no request of its own. It starts once the
   * categories are applied, since they name the panel. A failure does not block the step:
   * it caches nothing, and the panel reads and retries the page itself.
   */
  const startProductPanel = () => {
    const state = store()
    const mode = state.draft.catalogSource
    if (!productPanelWanted || mode !== 'account' || !applied.has('categories')) return
    // The panel Step 5 opens first: an unsaved category has none, so nothing is read for it.
    const first = stepCatalog(5, state.draft, savedCatalog(state)).categories[0]
    if (!first) {
      productPanelKey = null
      view.productPanel = 'loaded'
      return
    }
    const key = productReferenceCacheKey(mode, first.id)
    // Running already, or failed this visit: the panel's own read takes a failure over.
    if (key === productPanelKey && (view.productPanel === 'loading' || view.productPanel === 'failed')) return
    productPanelKey = key
    if (readReferenceCache(key)) {
      view.productPanel = 'loaded'
      return
    }
    view.productPanel = 'loading'
    readProductReferenceFirstPage(mode, first.id).then(
      () => {
        if (!isCurrent() || productPanelKey !== key) return
        view.productPanel = 'loaded'
        publish()
      },
      () => {
        if (!isCurrent() || productPanelKey !== key) return
        view.productPanel = 'failed'
        publish()
      },
    )
  }

  /**
   * Step 4's first category page, read alongside the step's account reads into the cache the
   * step paints from, so it opens with saved and listed categories at once and makes no
   * request of its own. Before submission the step offers the list only once a business type is
   * chosen, so the read starts once the vendor record has told it. A failure does not block
   * the step: it caches nothing, and the step reads, and retries, the page itself.
   */
  const startCategoryList = () => {
    const { catalogSource: mode, business } = store().draft
    if (!categoryListWanted || mode !== 'account' || !applied.has('profile')) return
    if (!business.businessType && !selectStoreIsSubmitted(store())) {
      // The step asks for a business type first and reads nothing.
      categoryListKey = null
      view.categoryList = 'loaded'
      return
    }
    const key = categoryReferenceCacheKey(mode)
    // Running already, or failed this visit: the step's own read takes a failure over.
    if (key === categoryListKey && (view.categoryList === 'loading' || view.categoryList === 'failed')) return
    categoryListKey = key
    if (readReferenceCache(key)) {
      view.categoryList = 'loaded'
      return
    }
    view.categoryList = 'loading'
    readCategoryReferenceFirstPage(mode).then(
      () => {
        if (!isCurrent() || categoryListKey !== key) return
        view.categoryList = 'loaded'
        publish()
      },
      () => {
        if (!isCurrent() || categoryListKey !== key) return
        view.categoryList = 'failed'
        publish()
      },
    )
  }

  const track = (resource: OnboardingResource | 'units', read: Promise<unknown>) => {
    const version = (versions[resource] ?? 0) + 1
    versions[resource] = version
    const startedAt = pageAwayEpoch(vendorId)
    if (resource === 'units') view.units = 'loading'
    else view.resources[resource] = 'loading'
    read.then(
      (value) => {
        if (!isCurrent() || versions[resource] !== version) return
        if (resource === 'units') settleUnits(value as MeasurementCatalog)
        else landValue(resource, value as OnboardingResourceData[typeof resource], startedAt)
        checkPosition()
        applyReady()
        startCategoryList()
        startProductPanel()
        publish()
      },
      () => {
        if (!isCurrent() || versions[resource] !== version) return
        if (resource === 'units') settleUnits(null)
        else view.resources[resource] = 'failed'
        applyReady()
        publish()
      },
    )
  }

  const startProfile = () => {
    if (view.resources.profile !== 'idle') return
    const cached = peekOnboardingResource(vendorId, 'profile')
    if (cached) landValue('profile', cached.value)
    else track('profile', loadAccountResource(vendorId, 'profile'))
  }

  const requestStep = (step: OnboardingStep) => {
    if (cancelled || !context || store().draft.catalogSource !== 'account') return
    const submitted = selectStoreIsSubmitted(store())
    const approved = selectStoreIsApproved(store())
    const needs = stepResources(step, { submitted, approved })
    // Already-read values apply now, so a step whose data is cached never shows a skeleton.
    for (const resource of needs.account) {
      if (view.resources[resource] !== 'idle') continue
      const cached = peekOnboardingResource(vendorId, resource)
      if (cached) landValue(resource, cached.value)
    }
    if (needs.units && view.units === 'idle') {
      const known = peekMeasurementCatalog()
      if (known) settleUnits(known)
    }
    checkPosition()
    // TEMP(onboarding-progress-reset): moved on already; the corrected step asks for its own reads.
    if (store().draft.currentStep !== step) {
      publish()
      return
    }
    const skip: (OnboardingResource | 'units')[] = ACCOUNT_RESOURCES.filter((resource) => view.resources[resource] !== 'idle')
    // Units are not retried within a visit: their failure has a usable fallback.
    if (view.units !== 'idle') skip.push('units')
    const reads = loadStepResources(vendorId, step, { submitted, approved, withUnits: true, skip, context, imagesMayBeSaved })
    for (const resource of Object.keys(reads) as (OnboardingResource | 'units')[]) {
      track(resource, reads[resource]!)
    }
    applyReady()
    categoryListWanted = step === 4
    productPanelWanted = step === 5
    startCategoryList()
    startProductPanel()
    publish()
  }

  const prefetchStep = (step: OnboardingStep) => {
    if (cancelled || !context || store().draft.catalogSource !== 'account') return
    const state = store()
    const submitted = selectStoreIsSubmitted(state)
    const approved = selectStoreIsApproved(state)
    const edited = new Set(state.editedSteps)
    // Anything this visit holds or is reading is left out, and so is a read that failed: it
    // stays failed until the open step's Try again reads it. An unsubmitted store keeps an
    // edited step's own copy, so a resource only edited steps use is not wanted yet.
    const skip: (OnboardingResource | 'units')[] = ACCOUNT_RESOURCES.filter((resource) =>
      view.resources[resource] !== 'idle'
      || (resource !== 'logo' && resource !== 'banner' && !submitted && RESOURCE_STEPS[resource].every((owner) => edited.has(owner))))
    // Not tracked: the step's own request joins these reads, or finds them cached, when it opens.
    loadStepResources(vendorId, step, { submitted, approved, withUnits: false, skip, context, imagesMayBeSaved })
  }

  /** What the context alone sets: the plan limits and usage, the catalog summary and submission. */
  const applyAccountState = (loaded: VendorContext) => {
    context = loaded
    // TEMP(onboarding-progress-reset)
    const position = backendResumeStep(loaded) ?? latestPosition
    if (position < latestPosition) imagesMayBeSaved = true
    latestPosition = Math.max(latestPosition, position)
    const state = store()
    hooks.setContextError(null)
    state.setCategoryLimit(loaded.subscription.limits.maxCategories)
    state.setProductLimit(loaded.subscription.limits.maxProducts)
    state.setSkuLimit(loaded.subscription.limits.maxSkus)
    state.setAccountCatalog({ skuUsage: loaded.subscription.usage.skus })
    state.setCatalogPreview(loaded.catalogPreview ?? null)
    const submitted = isStoreSubmitted({ context: loaded })
    // A submitted store still has to show its own catalog and settings on Steps 3-9,
    // so it is hydrated like any other — it just opens on the review step instead.
    state.setStoreSubmission(submitted
      ? {
          storeIdentifier: loaded.storeIdentifier,
          approvalStatus: loaded.approvalStatus,
          vendorStatus: loaded.vendorStatus,
        }
      : null)
  }

  const applyContext = (loaded: VendorContext, at = pageAwayEpoch(vendorId)) => {
    applyAccountState(loaded)
    contextReadAt = at
    const submitted = isStoreSubmitted({ context: loaded })
    resumeAt = submitted ? 10 : backendResumeStep(loaded)
    // The account owns progress: every entry opens its step, unsaved local work or not.
    // Without a usable pointer, Step 10 reads everything and the step is derived from it.
    derivePending = resumeAt === null
    uncheckedPosition = isCheckedPosition(resumeAt) ? resumeAt : null
    applyFrame(resumeAt ?? 10)
    view.context = 'loaded'
    applyReady()
    publish()
  }

  const readContext = () => {
    // Sign-in or the header may have read it already: applying it now keeps the very
    // first paint correct, instead of one frame of the un-hydrated draft. Not one read
    // before the page was last away: the account may have changed since.
    if (!vendorContextIsCurrent(vendorId)) invalidateVendorContext(vendorId)
    const known = peekVendorContext(vendorId)
    if (known) return applyContext(known)
    view.context = 'loading'
    publish()
    const startedAt = pageAwayEpoch(vendorId)
    loadVendorContext(vendorId, (id) => vendorOnboardingService.getVendorContext(id)).then(
      (loaded) => {
        if (isCurrent()) applyContext(loaded, startedAt)
      },
      (error: unknown) => {
        if (!isCurrent()) return
        // Every step's reads depend on the context, so no step is usable without it.
        hooks.setContextError(getErrorMessage(error, 'Could not load your store details.'))
        view.context = 'failed'
        publish()
      },
    )
  }

  /** What a write from the step is built from and this visit read before the latest away. */
  const staleReads = (step: OnboardingStep, now: number) => {
    const state = store()
    return revalidationReads(step, {
      submitted: selectStoreIsSubmitted(state),
      approved: selectStoreIsApproved(state),
      pending: pendingSteps(state),
    }).filter((resource) => view.resources[resource] === 'loaded' && readAt[resource] !== now)
  }

  const isStale = (step: OnboardingStep) => {
    if (!isCurrent() || !context) return false
    const now = pageAwayEpoch(vendorId)
    return contextReadAt !== now || staleReads(step, now).length > 0
  }

  const revalidate = async (step: OnboardingStep, { freshContext = false } = {}): Promise<RevalidationOutcome> => {
    if (!isCurrent() || !context) return { kind: 'ended' }
    const now = pageAwayEpoch(vendorId)
    const reads = staleReads(step, now)
    const contextIsStale = contextReadAt !== now
    const readsContext = contextIsStale || freshContext
    if (!readsContext && !reads.length) return { kind: 'current' }
    // A read started since the away, here or elsewhere (a header, a failed attempt's reads that
    // succeeded), is joined. The resource cache already replaces older entries itself.
    if (freshContext || (readsContext && !vendorContextIsCurrent(vendorId))) invalidateVendorContext(vendorId)
    let fresh: VendorContext
    let results: unknown[]
    try {
      [fresh, ...results] = await Promise.all([
        readsContext ? loadVendorContext(vendorId, (id) => vendorOnboardingService.getVendorContext(id)) : context,
        ...reads.map((resource) => loadAccountResource(vendorId, resource)),
      ])
    } catch (error) {
      return isCurrent() ? { kind: 'failed', error } : { kind: 'ended' }
    }
    if (!isCurrent() || !context) return { kind: 'ended' }
    if (accountStatusChanged(store(), fresh)) {
      // Without an away the cached resources still count as current, but predate this change.
      if (!contextIsStale) invalidateOnboardingResources(vendorId)
      hooks.restart()
      return { kind: 'blocked' }
    }
    if (readsContext) {
      applyAccountState(fresh)
      contextReadAt = now
    }
    // Without an away, nothing else this visit read or sent is in doubt.
    if (!contextIsStale && !reads.length) return { kind: 'current' }
    reads.forEach((resource, index) => {
      // A read of the same resource still on its way lands nothing.
      versions[resource] = (versions[resource] ?? 0) + 1
      applied.delete(resource)
      view.resources[resource] = 'idle'
      landValue(resource, results[index] as OnboardingResourceData[typeof resource], now)
    })
    // Step 9's saved values are worked out again from what was re-applied.
    if (readsContext || reads.includes('profile') || reads.includes('storefront')) storeDetailsBaselined = false
    // A fingerprint of what this visit last sent no longer proves the account holds it.
    hooks.savedSteps.current = {}
    priorBaselines = store().savedBaselines
    try {
      applyReady()
    } finally {
      priorBaselines = null
      accountWhatsapp = null
    }
    publish()
    const savedType = reads.includes('profile') && stepThreeSaved(fresh, values.profile!, false)
      ? accountBusinessType(values.profile!, true)
      : null
    return { kind: 'current', typeSaved: savedType !== null && store().draft.business.businessType?.id === savedType.id }
  }

  startProfile()
  readContext()

  return {
    isStale,
    revalidate,
    requestStep,
    prefetchStep,
    retryImage(kind) {
      if (!isCurrent() || view.resources[kind] !== 'failed') return
      applied.delete(kind)
      track(kind, loadAccountResource(vendorId, kind))
      publish()
    },
    recordImage(kind, url) {
      if (!isCurrent()) return
      versions[kind] = (versions[kind] ?? 0) + 1
      values[kind] = url
      view.resources[kind] = 'loaded'
      applied.add(kind)
      publish()
    },
    retry(step) {
      const needs = stepResources(step, { submitted: selectStoreIsSubmitted(store()), approved: selectStoreIsApproved(store()) })
      for (const resource of needs.account) {
        if (view.resources[resource] === 'failed') view.resources[resource] = 'idle'
      }
      if (view.context === 'failed') {
        if (view.resources.profile === 'failed') view.resources.profile = 'idle'
        startProfile()
        // The step's reads start once the context lands.
        readContext()
      } else requestStep(step)
      publish()
    },
    cancel() {
      cancelled = true
    },
  }
}

/**
 * The wizard's hold on the current visit's `startAccountEntry`: started on entry, asked for
 * each step's reads as it opens, and cancelled when the session changes or the wizard leaves.
 */
export function useAccountEntry({ access, currentStep, catalogSource, storeIsSubmitted }: {
  access: ReturnType<typeof useOnboardingDraftSession>['access']
  currentStep: OnboardingStep
  catalogSource: OnboardingState['draft']['catalogSource']
  storeIsSubmitted: boolean
}) {
  const setCategoryLimit = useOnboardingStore((state) => state.setCategoryLimit)
  const setProductLimit = useOnboardingStore((state) => state.setProductLimit)
  const setSkuLimit = useOnboardingStore((state) => state.setSkuLimit)
  const setStoreSubmission = useOnboardingStore((state) => state.setStoreSubmission)
  const setAccountCatalog = useOnboardingStore((state) => state.setAccountCatalog)
  const setCatalogPreview = useOnboardingStore((state) => state.setCatalogPreview)
  const setProductMeasurementCatalog = useOnboardingStore((state) => state.setProductMeasurementCatalog)
  const setLoadedSteps = useOnboardingStore((state) => state.setLoadedSteps)
  const resetSavedBaselines = useOnboardingStore((state) => state.resetSavedBaselines)
  const recordSavedBaselines = useOnboardingStore((state) => state.recordSavedBaselines)
  // Where this visit's account reads stand. The wizard must not paint an interactive step
  // before the context has been read (Step 3 would flash and then jump to wherever the
  // resume lands), and a step's form waits for the resources that step needs.
  const [loadView, setLoadView] = useState<AccountLoadView>(IDLE_LOAD_VIEW)
  const entryRef = useRef<AccountEntry | null>(null)
  // Bumped to start the visit again, as on entry, when a revalidation finds the store
  // submitted or its approval changed elsewhere.
  const [entryRun, setEntryRun] = useState(0)
  // Steps 4-9 whose draft is known to match the account, as `stepSaveFingerprint` values.
  // A Continue on a matching step skips the save and the reads it makes. Anything not
  // vouched for by a save (or, for catalog steps, a resume) in this visit is absent, so it
  // saves as before.
  const savedStepRef = useRef<Partial<Record<OnboardingStep, string>>>({})
  const [contextError, setContextError] = useState<string | null>(null)

  /**
   * Bring the wizard in line with the vendor's account.
   *
   * The account is the record and this browser only buffers what has not reached it, so
   * this runs on every entry — not once per browser. It reads the context and the profile
   * now and each step's other resources when that step opens (below). An unsaved edit stays
   * while the account still holds the value it started from.
   */
  useLayoutEffect(() => {
    savedStepRef.current = {}
    // Which steps hold account data, and their saved values, are known only for this visit;
    // the entry sets them again as each read lands.
    setLoadedSteps([])
    resetSavedBaselines()
    setLoadView(IDLE_LOAD_VIEW)
    setContextError(null)
    if (access.state !== 'ready') {
      setCategoryLimit(null)
      setProductLimit(null)
      setSkuLimit(null)
      setStoreSubmission(null)
      setAccountCatalog({ categoryIds: [], productIds: [], skuIds: [], skuUsage: null })
      setCatalogPreview(null)
      if (isLiveApi()) setProductMeasurementCatalog([])
      return
    }
    // Demo mode has no account to read; the local draft is all there is, so every step
    // counts as loaded.
    if (!isLiveApi()) {
      setLoadedSteps([...ACCOUNT_STEPS])
      // Its saved type and catalog are what its simulated saves stored: each step's copy that
      // holds no unsaved input. Changes made from here on are measured against it.
      const { draft, runtime, editedSteps } = useOnboardingStore.getState()
      recordSavedBaselines(Object.fromEntries(([3, 4, 5, 6] as const)
        .filter((step) => !editedSteps.includes(step) && (step !== 3 || draft.completedSteps.includes(3)))
        .map((step) => [step, stepSnapshot(step, draft, runtime)])))
      return
    }

    // The store starts with the demo catalog. Clear it before a live account can paint,
    // including ready-session mounts, vendor changes, and account reads that later fail.
    setProductMeasurementCatalog([])
    setAccountCatalog({ categoryIds: [], productIds: [], skuIds: [], skuUsage: null })
    setCatalogPreview(null)
    const entry = startAccountEntry(access.vendorId, {
      setView: setLoadView,
      setContextError,
      savedSteps: savedStepRef,
      restart: () => setEntryRun((run) => run + 1),
    })
    entryRef.current = entry
    return () => {
      entry.cancel()
      if (entryRef.current === entry) entryRef.current = null
    }
  }, [access, entryRun, setCategoryLimit, setProductLimit, setSkuLimit, setStoreSubmission, setAccountCatalog, setCatalogPreview, setProductMeasurementCatalog, setLoadedSteps, resetSavedBaselines, recordSavedBaselines])

  // Each step reads what it needs when it opens; a read already made this visit is reused.
  // A layout effect, so a step whose data is cached paints its form without a skeleton frame.
  useLayoutEffect(() => {
    if (loadView.context === 'loaded') entryRef.current?.requestStep(currentStep)
  }, [currentStep, loadView.context, catalogSource, storeIsSubmitted])

  return { loadView, entryRef, savedStepRef, contextError, setContextError }
}
