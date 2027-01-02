import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { onExplicitSignOut } from '@/shared/auth/store/auth-store'
import { createEmptyOnboardingDraft, createEmptyRuntimeState } from '../data/onboarding-defaults'
import { SAMPLE_MEASUREMENT_CATALOG } from '../data/onboarding-measurement-sample'
import { onboardingDraftAdapter } from '../lib/onboarding-adapter'
import { purgeLegacyOnboardingDrafts } from '../lib/onboarding-draft-keys'
import { nextPendingId } from '../lib/onboarding-pending-id'
import { applyCreatedEntry } from '../lib/onboarding-sync'
import { accountSkuId } from '../lib/onboarding-sku-id'
import {
  cancelScheduledDraftSave,
  flushScheduledDraftSave,
  hydratePersistedDraft,
  normalizeEditedSteps,
  scheduleDraftSave,
  toPersistedDraft,
} from '../lib/onboarding-persistence'
import {
  editedStepsOf,
  mergeTabDraft,
  releaseHeld,
  trackEdits,
  withUnknownEdits,
} from '../lib/onboarding-draft-merge'
import {
  ONBOARDING_CONFIG,
  type CatalogSource,
  type OnboardingPersistenceStatus,
  type VendorOnboardingPersistedEnvelopeV1,
} from '../types/onboarding'
import {
  accountCatalogSlice,
  EMPTY_ACCOUNT_CATALOG,
  mergeIds,
  withoutPendingEntry,
  withPendingCategory,
  withPendingProduct,
} from './onboarding-store-catalog'
import {
  constrainVisitedStep,
  editedAfterUpdate,
  emptyDraftState,
  invalidateDraft,
} from './onboarding-store-draft'
import {
  persistedEnvelopeState,
  restoredFieldEdits,
  toPersistedEnvelope,
} from './onboarding-store-hydration'
import { selectStoreIsSubmitted } from './onboarding-store-selectors'
import {
  adoptVerifiedSessionState,
  completeStepState,
  discardStep9State,
  settleStep9State,
  goToStepState,
  recordUploadedImageState,
  recordUploadedUpiQrState,
  restoreImageState,
  restoreUpiQrState,
  resumedDraftState,
  revokedSessionState,
  revokeRuntimeUrls,
  setImageState,
  setUpiQrState,
  updatePhoneState,
} from './onboarding-store-transitions'
import type {
  OnboardingPersistenceMode,
  OnboardingStore,
  OnboardingStoreApi,
} from './onboarding-store-types'

export type { OnboardingPersistenceMode, OnboardingStore, OnboardingStoreApi }
export type { CatalogSource }
export {
  continueWithCatalogPolicy,
  selectCatalogPolicy,
  selectCatalogSource,
  selectCategoryLimit,
  selectCategoryLimitReached,
  selectProductLimit,
  selectProductLimitReached,
  selectProjectedCategoryTotal,
  selectProjectedProductTotal,
  selectProjectedSkuTotal,
  selectSkuLimit,
  selectSkuLimitReached,
  selectStoreIsApproved,
  selectStoreIsSubmitted,
  type CatalogPolicy,
} from './onboarding-store-selectors'

const FOREIGN_DRAFT_MESSAGE =
  'This browser held onboarding progress for a different store, so it was discarded. Setup already saved to your account is unaffected.'
const SIGNED_OUT_MESSAGE =
  'Signing out cleared the onboarding draft saved in this browser.'
const DEFERRED_MESSAGE =
  'Your session ended before this browser draft could be claimed. Verify the same number to pick up where you left off.'

/**
 * Create a setup store. A vendor's own setup uses the one shared instance below; a host with
 * its own store creates a `memory` one and provides it through `OnboardingStoreContext`.
 *
 * Everything that reads or writes the instance lives in here. The save timer is the one piece
 * of shared state left (`onboarding-persistence.ts`), and `persists` keeps memory stores off it.
 */
export function createOnboardingStore(mode: OnboardingPersistenceMode): OnboardingStoreApi {
  const persists = mode === 'localStorage'
  let unsubscribeFromStorage: (() => void) | null = null

  /**
   * Keep the stored draft but take it off the screen, because no one is signed in to
   * claim it. Anything queued is written first, so the work that is set aside is current.
   */
  function deferDraft(ownerId: string | null): void {
    flushPendingSave()
    revokeRuntimeUrls(store.getState().runtime)
    store.setState(emptyDraftState(ownerId, 'deferred', DEFERRED_MESSAGE))
  }

  /** Drop the stored draft and start clean under `ownerId`. */
  function discardDraft(ownerId: string | null, recoveryMessage: string | null): void {
    revokeRuntimeUrls(store.getState().runtime)
    if (!persists) {
      store.setState(emptyDraftState(ownerId, 'idle', null))
      return
    }
    cancelScheduledDraftSave()
    let persistenceStatus: OnboardingPersistenceStatus = 'idle'
    try {
      onboardingDraftAdapter.drafts.clear()
    } catch {
      persistenceStatus = 'unavailable'
    }
    store.setState(emptyDraftState(ownerId, persistenceStatus, recoveryMessage))
  }

  function applyPersistedEnvelope(envelope: VendorOnboardingPersistedEnvelopeV1): void {
    revokeRuntimeUrls(store.getState().runtime)
    store.setState(persistedEnvelopeState(envelope))
  }

  /**
   * Another tab wrote a newer draft of the same vendor: take it in silently. Each unsaved field
   * this tab edited after its own last write stays unless the other tab edited it later still
   * (`mergeTabDraft`); where this tab is and its account reads stay its own. If any of this
   * tab's fields stayed, the merged draft is written at once so the other tab has them too.
   */
  function adoptOtherTabDraft(envelope: VendorOnboardingPersistedEnvelopeV1): void {
    const state = store.getState()
    const writtenAt = state.persistenceUpdatedAt ? Date.parse(state.persistenceUpdatedAt) : 0
    const merged = mergeTabDraft({
      local: state.draft,
      localEdits: withUnknownEdits(state.fieldEdits, state.editedSteps),
      incoming: hydratePersistedDraft(envelope.draft),
      incomingEdits: restoredFieldEdits(envelope),
      writtenAt,
    })
    cancelScheduledDraftSave()
    store.setState({
      draft: { ...merged.draft, maskedPhone: state.draft.maskedPhone },
      fieldEdits: merged.edits,
      editedSteps: editedStepsOf(merged.edits),
      // The other tab's draft is the newer record of what it holds open.
      heldEdits: {},
      persistenceRevision: envelope.revision,
      persistenceUpdatedAt: envelope.updatedAt,
      persistenceStatus: merged.kept ? 'saving' : 'saved',
    })
    if (merged.kept) saveDraftNow()
  }

  function isWritable(state: OnboardingStore): boolean {
    return persists && state.persistenceInitialized && state.persistenceStatus !== 'deferred'
  }

  function persistCurrentDraft(): void {
    const state = store.getState()
    if (!isWritable(state)) return

    const updatedAt = new Date().toISOString()
    const envelope = toPersistedEnvelope(state, updatedAt)
    try {
      onboardingDraftAdapter.drafts.write(envelope)
      store.setState({
        persistenceStatus: 'saved',
        persistenceRevision: envelope.revision,
        persistenceUpdatedAt: updatedAt,
      })
    } catch {
      store.setState({ persistenceStatus: 'unavailable' })
    }
  }

  function queuePersistence(): void {
    const state = store.getState()
    if (!isWritable(state) || state.persistenceStatus === 'unavailable') return
    if (state.persistenceStatus !== 'saving') {
      store.setState({ persistenceStatus: 'saving' })
    }
    scheduleDraftSave(persistCurrentDraft)
  }

  /** Save the draft now, whether or not a save was queued. */
  function saveDraftNow(): void {
    if (persists) flushScheduledDraftSave(persistCurrentDraft)
  }

  /**
   * Write a queued save now.
   *
   * `flushScheduledDraftSave(task)` arms the task even when nothing was scheduled, so this
   * must not be called speculatively: an unconditional write bumps the revision, makes every
   * other tab merge it, and can recreate a draft that sign-out just removed.
   */
  function flushPendingSave(): void {
    const state = store.getState()
    if (!isWritable(state) || state.persistenceStatus !== 'saving') return
    flushScheduledDraftSave(persistCurrentDraft)
  }

  const store = createStore<OnboardingStore>()((set, get) => ({
    draft: createEmptyOnboardingDraft(),
    runtime: createEmptyRuntimeState(),
    furthestVisitedStep: 1,
    previewSnapshot: null,
    previewRestored: false,
    // Memory has nothing to read first.
    persistenceInitialized: !persists,
    persistenceStatus: persists ? 'loading' : 'idle',
    persistenceRevision: 0,
    persistenceUpdatedAt: null,
    recoveryMessage: null,
    categoryLimit: ONBOARDING_CONFIG.maxCategories,
    productLimit: ONBOARDING_CONFIG.maxProducts,
    skuLimit: ONBOARDING_CONFIG.maxSkus,
    measurementCatalog: SAMPLE_MEASUREMENT_CATALOG,
    productMeasurementCatalog: SAMPLE_MEASUREMENT_CATALOG,
    storeSubmission: null,
    catalogPreview: null,
    ...accountCatalogSlice(EMPTY_ACCOUNT_CATALOG),
    draftOwnerId: null,
    editedSteps: [],
    fieldEdits: {},
    heldEdits: {},
    loadedSteps: [],
    savedBaselines: {},
    returnStep: null,

    setLoadedSteps(steps) {
      set({ loadedSteps: normalizeEditedSteps(steps) })
    },

    recordSavedBaselines(baselines) {
      set((state) => ({ savedBaselines: { ...state.savedBaselines, ...baselines } }))
    },

    resetSavedBaselines() {
      set({ savedBaselines: {} })
    },

    setDraftOwner(ownerId) {
      const state = get()
      if (!state.persistenceInitialized) return

      if (state.persistenceStatus === 'deferred') {
        // An unclaimed draft is waiting. Only its owner may have it back.
        if (ownerId === null) return
        if (ownerId !== state.draftOwnerId) {
          discardDraft(ownerId, FOREIGN_DRAFT_MESSAGE)
          return
        }
        const result = onboardingDraftAdapter.drafts.read()
        if (result.kind === 'valid' && result.envelope.ownerId === ownerId) {
          applyPersistedEnvelope(result.envelope)
        } else {
          set({ persistenceStatus: 'idle', draftOwnerId: ownerId, recoveryMessage: null })
        }
        return
      }

      if (state.draftOwnerId === ownerId) return

      if (state.draftOwnerId === null) {
        // Steps 1-2 run before any vendor exists, so the draft they start is unowned
        // until verification names its owner.
        set({ draftOwnerId: ownerId })
        saveDraftNow()
        return
      }

      if (ownerId === null && persists) {
        // The session ended without the vendor asking to leave — an expired token, a
        // failed refresh. That is not a decision to abandon work, so the draft is set
        // aside for them rather than deleted.
        deferDraft(state.draftOwnerId)
        return
      }

      // A different vendor is signed in. Keeping the draft would show the previous
      // vendor's selections and write them to this account.
      discardDraft(ownerId, FOREIGN_DRAFT_MESSAGE)
    },

    abandonDraft() {
      discardDraft(null, SIGNED_OUT_MESSAGE)
    },

    setStoreSubmission(submission) {
      set({ storeSubmission: submission })
    },

    setCatalogPreview(preview) {
      set({ catalogPreview: preview })
    },

    setAccountCatalog(catalog) {
      const current = get().accountCatalog
      const skuIds = catalog.skuIds ?? current.skuIds
      const skuUsage = 'skuUsage' in catalog ? catalog.skuUsage : current.skuUsage
      const unlistedSkuCount = Math.max(0, (skuUsage ?? 0) - new Set(skuIds).size)
      set(accountCatalogSlice({
        categoryIds: catalog.categoryIds ?? current.categoryIds,
        productIds: catalog.productIds ?? current.productIds,
        skuIds,
        ...(skuUsage != null ? { skuUsage } : {}),
        ...(unlistedSkuCount ? { unlistedSkuCount } : {}),
      }))
    },

    recordAssignment(assignment) {
      const { accountCatalog, draft } = get()
      const categoryIds = mergeIds(accountCatalog.categoryIds, assignment.categoryIds)
      const productIds = mergeIds(accountCatalog.productIds, assignment.productIds)
      // Sizes can be deleted, so a reported set is authoritative rather than additive.
      const skuIds = assignment.skuIds ?? accountCatalog.skuIds
      const skus = draft.skus.map((sku) => {
        const savedId = assignment.skuIdByDraftId?.[sku.id]
        return savedId != null && sku.id !== accountSkuId(savedId) ? { ...sku, id: accountSkuId(savedId) } : sku
      })
      const idsChanged = skus.some((sku, index) => sku !== draft.skus[index])
      if (
        categoryIds === accountCatalog.categoryIds &&
        productIds === accountCatalog.productIds &&
        skuIds === accountCatalog.skuIds && !idsChanged
      ) return
      set({
        ...accountCatalogSlice({ ...accountCatalog, categoryIds, productIds, skuIds }),
        ...(idsChanged ? { draft: { ...draft, skus } } : {}),
      })
      if (idsChanged) saveDraftNow()
    },

    addPendingCategory(input) {
      let mintedId = 0
      get().updateDraft((current) => {
        mintedId = nextPendingId(current)
        return withPendingCategory(current, mintedId, input)
      }, 4)
      return mintedId
    },

    addPendingProduct(input) {
      let mintedId = 0
      get().updateDraft((current) => {
        mintedId = nextPendingId(current)
        return withPendingProduct(current, mintedId, input)
      }, 5)
      return mintedId
    },

    removePendingEntry(id) {
      const { draft } = get()
      const isPendingCategory = draft.categories.some((c) => c.id === id && c.pending === true)
      const isPendingProduct = draft.products.some((p) => p.id === id && p.pending === true)
      if (!isPendingCategory && !isPendingProduct) return
      get().updateDraft(
        (current) => withoutPendingEntry(current, id, isPendingCategory),
        isPendingCategory ? 4 : 5,
      )
    },

    setPendingProductMeasurement(id, measurement) {
      const { draft } = get()
      if (!draft.products.some((p) => p.id === id && p.pending === true)) return
      get().updateDraft((current) => ({
        ...current,
        products: current.products.map((p) =>
          p.id === id && p.pending === true ? { ...p, ...measurement } : p,
        ),
      }), 5)
    },

    recordCreatedEntry(entry) {
      set((state) => ({ draft: applyCreatedEntry(state.draft, entry) }))
      // Persist now — the id must survive a reload before the assign that follows.
      saveDraftNow()
    },

    setCategoryLimit(limit) {
      set({ categoryLimit: limit && limit > 0 ? limit : ONBOARDING_CONFIG.maxCategories })
    },

    setProductLimit(limit) {
      set({ productLimit: limit && limit > 0 ? limit : ONBOARDING_CONFIG.maxProducts })
    },

    setSkuLimit(limit) {
      set({ skuLimit: limit && limit > 0 ? limit : ONBOARDING_CONFIG.maxSkus })
    },

    setMeasurementCatalog(catalog) {
      // An empty fetch keeps the sample fallback rather than emptying every Step 6 dropdown.
      set({ measurementCatalog: catalog.length ? catalog : SAMPLE_MEASUREMENT_CATALOG })
    },

    setProductMeasurementCatalog(catalog) {
      set({ productMeasurementCatalog: catalog })
    },

    initializePersistence(ownerId) {
      if (persists) purgeLegacyOnboardingDrafts()
      if (get().persistenceInitialized) {
        // The store outlives the wizard, so a remount can inherit an in-memory draft that
        // was read for a different identity. Re-check it rather than trusting the read.
        get().setDraftOwner(ownerId)
        return
      }
      const result = onboardingDraftAdapter.drafts.read()
      if (result.kind === 'valid' && result.envelope.ownerId !== ownerId && ownerId === null) {
        // Nobody is signed in, so there is no identity to check the draft against. It is
        // neither shown nor deleted until someone claims it.
        set(emptyDraftState(result.envelope.ownerId, 'deferred', DEFERRED_MESSAGE))
      } else if (result.kind === 'valid' && result.envelope.ownerId !== null && result.envelope.ownerId !== ownerId) {
        // A stored draft is private to the vendor who created it. This browser is now a
        // different identity, so the draft is dropped instead of resumed.
        discardDraft(ownerId, FOREIGN_DRAFT_MESSAGE)
      } else if (result.kind === 'valid') {
        // Either this vendor's own draft, or an unowned one started at Steps 1-2 before
        // they signed in. Both are theirs; adopting matches what setDraftOwner does when
        // the same thing happens without a reload.
        applyPersistedEnvelope(result.envelope)
        if (result.envelope.ownerId !== ownerId) get().setDraftOwner(ownerId)
      } else if (result.kind === 'empty') {
        set({ persistenceInitialized: true, persistenceStatus: 'idle', draftOwnerId: ownerId })
      } else if (result.kind === 'corrupt') {
        // A draft this version cannot read is set aside without a word: the account is the
        // record, and the wizard rebuilds from it.
        discardDraft(ownerId, null)
      } else {
        set({ persistenceInitialized: true, persistenceStatus: 'unavailable', draftOwnerId: ownerId })
      }

      if (!unsubscribeFromStorage) {
        unsubscribeFromStorage = onboardingDraftAdapter.drafts.subscribe((envelope) => {
          const current = get()
          // A parked draft keeps its owner's id so they can reclaim it, but nobody is
          // signed in here. Offering it would put that vendor's draft on screen in a tab
          // with no session — the reclaim path re-reads storage anyway.
          if (current.persistenceStatus === 'deferred') return
          // Another tab signed in as a different vendor. That is not a newer version of
          // this draft, so it must never be taken in as one.
          if (!current.persistenceInitialized || envelope.ownerId !== current.draftOwnerId) return
          const currentUpdatedAt = current.persistenceUpdatedAt ?? ''
          const isNewer = envelope.revision > current.persistenceRevision ||
            (envelope.revision === current.persistenceRevision && envelope.updatedAt > currentUpdatedAt)
          if (!isNewer) return
          adoptOtherTabDraft(envelope)
        })
      }
    },

    flushPersistence() {
      flushPendingSave()
    },

    updateDraft(updater, invalidateFrom) {
      set((state) => {
        // An edit never takes setup progress away (see `invalidateDraft`). A submitted store
        // keeps even its publication: it is with an administrator, and an additive
        // category/product write must leave everything else as it is. See `CONTEXT.md`
        // ("Submitted").
        const from = state.storeSubmission ? undefined : invalidateFrom
        const updated = updater(state.draft)
        // Edited here and not yet written to the account, so this copy now outranks it.
        const editedSteps = editedAfterUpdate(state, updated, invalidateFrom ?? state.draft.currentStep)
        return {
          draft: invalidateDraft(updated, from),
          furthestVisitedStep: constrainVisitedStep(state.furthestVisitedStep, from),
          editedSteps,
          fieldEdits: trackEdits(state.fieldEdits, state.draft, updated, editedSteps, state.savedBaselines, Date.now()),
          heldEdits: releaseHeld(state.heldEdits, { before: state.draft, after: updated }),
          recoveryMessage: null,
        }
      })
      queuePersistence()
    },

    changeBusinessType(businessType): boolean {
      const state: OnboardingStore = get()
      if (state.draft.business.businessType?.id === businessType.id) return true
      if (selectStoreIsSubmitted(state)) return false
      state.updateDraft((current) => ({ ...current, business: { ...current.business, businessType } }), 3)
      return true
    },

    updateRuntime(patch, invalidateFrom) {
      // Runtime fields are never persisted, so they are not in the edited set; `pendingSteps`
      // compares them with the step's saved baseline instead.
      set((state) => ({
        runtime: { ...state.runtime, ...patch },
        furthestVisitedStep: constrainVisitedStep(state.furthestVisitedStep, invalidateFrom),
        ...(invalidateFrom ? { draft: invalidateDraft(state.draft, invalidateFrom) } : {}),
        recoveryMessage: null,
      }))
      if (invalidateFrom) queuePersistence()
    },

    updatePhone(phone) {
      set((state) => updatePhoneState(state, phone))
      queuePersistence()
    },

    setImage(kind, file, url) {
      set((state) => setImageState(state, kind, file, url))
      queuePersistence()
    },

    restoreImage(kind, url) {
      set((state) => restoreImageState(state, kind, url))
    },

    recordUploadedImage(kind, file, url) {
      set((state) => recordUploadedImageState(state, kind, file, url))
    },

    setUpiQr(file, url) {
      set((state) => setUpiQrState(state, file, url))
      queuePersistence()
    },

    restoreUpiQr(url) {
      set((state) => restoreUpiQrState(state, url))
    },

    recordUploadedUpiQr(file, url) {
      set((state) => recordUploadedUpiQrState(state, file, url))
    },

    completeStep(step, nextStep) {
      set((state) => completeStepState(state, step, nextStep))
      saveDraftNow()
    },

    goToStep(step) {
      set((state) => goToStepState(state, step))
      saveDraftNow()
    },

    adoptVerifiedSession(maskedPhone) {
      set((state) => adoptVerifiedSessionState(state, maskedPhone))
      saveDraftNow()
    },

    applyResumedDraft(...args) {
      set((state) => resumedDraftState(state, ...args))
      saveDraftNow()
    },

    revokeVerifiedSession() {
      set((state) => revokedSessionState(state))
      saveDraftNow()
    },

    discardStep9Changes() {
      set((state) => discardStep9State(state))
      saveDraftNow()
    },

    settleStep9Changes(sent) {
      set((state) => settleStep9State(state, sent))
      saveDraftNow()
    },

    markStep9Unsaved() {
      set((state) => state.editedSteps.includes(9) ? {} : { editedSteps: normalizeEditedSteps([...state.editedSteps, 9]) })
      saveDraftNow()
    },

    completePrototype(draftSlug) {
      set((state) => {
        const completedDraft = onboardingDraftAdapter.complete(state.draft, draftSlug)
        const completedAt = completedDraft.publication.completedAt ?? new Date().toISOString()
        return {
          draft: completedDraft,
          previewSnapshot: {
            slug: draftSlug,
            completedAt,
            draft: toPersistedDraft(completedDraft),
          },
          previewRestored: false,
        }
      })
      saveDraftNow()
    },
  }))

  /**
   * Signing out abandons this browser's draft, on whatever route it happened.
   *
   * Registered with the store, not from the wizard: this store outlives the wizard, so a
   * draft can still be in memory on a route that never mounts it. Clearing only storage
   * there would leave that copy behind, and the next visit would park it — writing it
   * straight back to the key sign-out had just removed.
   */
  if (persists) onExplicitSignOut(() => store.getState().abandonDraft())

  return store
}

const browserOnboardingStore = createOnboardingStore('localStorage')

/** The vendor's own setup, backed by this browser's draft. */
export const useOnboardingStore = Object.assign(
  <T>(selector: (state: OnboardingStore) => T): T => useStore(browserOnboardingStore, selector),
  browserOnboardingStore,
)
