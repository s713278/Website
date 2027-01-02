import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyOnboardingDraft, createEmptyRuntimeState } from '../data/onboarding-defaults'
import { ONBOARDING_CONFIG, type CatalogSource, type OnboardingStep } from '../types/onboarding'
import { pendingSteps, stepSnapshot } from '../lib/onboarding-progress'
import { PENDING_ID_BASE } from '../lib/onboarding-pending-id'
import { onboardingDraftAdapter } from '../lib/onboarding-adapter'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import {
  continueWithCatalogPolicy,
  createOnboardingStore,
  selectCategoryLimit,
  selectCatalogPolicy,
  selectCategoryLimitReached,
  selectProductLimit,
  selectProductLimitReached,
  selectProjectedCategoryTotal,
  selectProjectedProductTotal,
  selectProjectedSkuTotal,
  selectSkuLimit,
  selectSkuLimitReached,
  selectStoreIsSubmitted,
  useOnboardingStore,
} from './onboarding-store'

/**
 * Saved progress is the account's. `updateDraft`'s second argument names the step an edit
 * came from; for Steps 3-9 it marks that input unsaved and never takes progress away. Only
 * an identity step (a new phone number, a new session) still resets it.
 *
 * `SkuStep` used to scaffold empty SKU rows with `updateDraft(…, 6)`, when that argument
 * dropped progress: a vendor resuming at Step 9 with one leftover unpriced product lost
 * Steps 7-10 just by opening Step 6. These lock the store behaviour that now prevents it.
 */
function seedAt(step: OnboardingStep) {
  useOnboardingStore.setState({
    draft: {
      ...createEmptyOnboardingDraft(),
      currentStep: step,
      completedSteps: [1, 2, 3, 4, 5, 6, 7, 8] as OnboardingStep[],
    },
    furthestVisitedStep: step,
    persistenceInitialized: true,
    persistenceStatus: 'idle',
    editedSteps: [],
    fieldEdits: {},
    loadedSteps: [],
    savedBaselines: {},
    returnStep: null,
  })
}

describe('abandonDraft on explicit sign-out', () => {
  // The cleanup the module-scope sign-out subscription runs, and the whole of what
  // "Start over" does once it routes through logout(). After it runs, nothing about the
  // signed-in vendor — not the draft, not the account catalog it had read — survives to
  // read as fresh capacity when they sign back in.
  it('returns to the anonymous first step and retains no account snapshot', () => {
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        mobileVerified: true,
        maskedPhone: '•••• 43210',
        currentStep: 5,
        completedSteps: [1, 2, 3, 4] as OnboardingStep[],
      },
      furthestVisitedStep: 5,
      persistenceInitialized: true,
      persistenceStatus: 'idle',
      draftOwnerId: 'vendor-17',
    })
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [11, 12], productIds: [31], skuIds: [4021] })
    useOnboardingStore.getState().setStoreSubmission({
      storeIdentifier: 'sk-organic-store',
      vendorStatus: 'ACTIVE',
      approvalStatus: 'PENDING',
    })

    useOnboardingStore.getState().abandonDraft()

    const state = useOnboardingStore.getState()
    expect(state.draft.currentStep).toBe(1)
    expect(state.draft.mobileVerified).toBe(false)
    expect(state.furthestVisitedStep).toBe(1)
    expect(state.draftOwnerId).toBe(null)
    // A retained snapshot is the over-limit bug: read as the whole account, an empty one
    // grants fresh capacity; a stale non-empty one lies about what is assigned.
    expect(state.accountCatalog).toEqual({ categoryIds: [], productIds: [], skuIds: [] })
    expect(state.storeSubmission).toBe(null)
  })
})

describe('updateDraft and earlier progress', () => {
  beforeEach(() => {
    seedAt(9)
  })

  it('preserves the frontier when no invalidateFrom is given', () => {
    useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft,
      skus: [...draft.skus],
    }))

    const state = useOnboardingStore.getState()
    expect(state.furthestVisitedStep).toBe(9)
    expect(state.draft.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(state.draft.currentStep).toBe(9)
  })

  it('keeps setup progress when an edit names a setup step', () => {
    // Saved progress is the account's: an edit to Step 6 marks it unsaved, never undone.
    useOnboardingStore.getState().updateDraft((draft) => ({ ...draft }), 6)

    const state = useOnboardingStore.getState()
    expect(state.furthestVisitedStep).toBe(9)
    expect(state.draft.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(state.draft.currentStep).toBe(9)
    expect(state.editedSteps).toEqual([6])
  })

  it('still resets progress from an identity step, since a new number is a new session', () => {
    useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, mobileVerified: false }), 1)

    const state = useOnboardingStore.getState()
    expect(state.furthestVisitedStep).toBe(1)
    expect(state.draft.completedSteps).toEqual([])
    expect(state.draft.currentStep).toBe(1)
  })
})

describe('updateDraft on a submitted store never collapses its completion', () => {
  // A store past onboarding (submitted for review) may still add categories and products,
  // but the later steps are already saved to the account, so an additive write must not
  // tear that completion down. Invalidation exists to make a still-in-setup vendor revisit
  // downstream steps; a submitted store has none to revisit. Without this, one add on
  // Step 4 or 5 re-locks the whole stepper. There is no DOM runner here, so these lock the
  // store behaviour the fix depends on.
  function seedSubmittedAt(step: OnboardingStep) {
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        currentStep: step,
        completedSteps: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as OnboardingStep[],
        publication: { state: 'prototype-complete', draftSlug: 'my-store', completedAt: '2026-08-30T00:00:00.000Z' },
      },
      furthestVisitedStep: 10,
      persistenceInitialized: true,
      persistenceStatus: 'idle',
      editedSteps: [],
      loadedSteps: [],
      savedBaselines: {},
    })
    useOnboardingStore.getState().setStoreSubmission({
      storeIdentifier: 'sk-store',
      vendorStatus: 'ACTIVE',
      approvalStatus: 'PENDING',
    })
  }

  afterEach(() => {
    useOnboardingStore.getState().setStoreSubmission(null)
  })

  it('keeps the frontier and completion intact when a category is added (invalidateFrom 4)', () => {
    seedSubmittedAt(4)
    useOnboardingStore.getState().addPendingCategory({ name: 'Snacks' })

    const state = useOnboardingStore.getState()
    expect(state.draft.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(state.furthestVisitedStep).toBe(10)
    expect(state.draft.currentStep).toBe(4)
    expect(state.draft.publication.state).toBe('prototype-complete')
    expect(state.draft.categories).toHaveLength(1)
  })

  it('keeps the frontier intact when a product is added (invalidateFrom 5)', () => {
    seedSubmittedAt(5)
    useOnboardingStore.getState().addPendingProduct({ name: 'Chips', categoryId: 1, measurementId: 1 })

    const state = useOnboardingStore.getState()
    expect(state.draft.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(state.furthestVisitedStep).toBe(10)
    expect(state.draft.products).toHaveLength(1)
  })

  it('keeps progress for a store in setup too, retiring only its finished private preview', () => {
    seedSubmittedAt(4)
    useOnboardingStore.getState().setStoreSubmission(null)
    useOnboardingStore.getState().addPendingCategory({ name: 'Snacks' })

    const state = useOnboardingStore.getState()
    // Not submitted: the category is unsaved input, and later steps stay reachable.
    expect(state.draft.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(state.furthestVisitedStep).toBe(10)
    expect(state.draft.publication.state).toBe('draft')
    expect(state.editedSteps).toEqual([4])
  })
})

describe('completeStep and saved input', () => {
  // A save, real or simulated in demo mode (which has no account read to take its place),
  // leaves the step's input saved, and only that step's.
  beforeEach(() => {
    seedAt(5)
    useOnboardingStore.setState({
      editedSteps: [4, 5, 7, 8],
      fieldEdits: { products: { at: 1, saved: [] }, 'delivery.shipping': { at: 2, saved: { charge: 30, freeDeliveryThreshold: 0 } } },
    })
  })

  it('removes only the step that was saved', () => {
    useOnboardingStore.getState().completeStep(5, 6)

    expect(useOnboardingStore.getState().editedSteps).toEqual([4, 7, 8])
    expect(Object.keys(useOnboardingStore.getState().fieldEdits)).toEqual(['delivery.shipping'])
    expect(useOnboardingStore.getState().furthestVisitedStep).toBe(6)
  })

  it('keeps Step 8 unsaved when Step 7 is saved, since their shared write sends Step 8’s saved values', () => {
    useOnboardingStore.getState().completeStep(7, 8)

    expect(useOnboardingStore.getState().editedSteps).toEqual([4, 5, 8])
  })

  it('clears every step once the OTP step completes, as a new session starts', () => {
    useOnboardingStore.getState().completeStep(2, 3)

    expect(useOnboardingStore.getState().editedSteps).toEqual([])
    expect(useOnboardingStore.getState().fieldEdits).toEqual({})
  })

  it('writes the edited steps and their fields to storage, and never the legacy flag', () => {
    const write = vi.spyOn(onboardingDraftAdapter.drafts, 'write').mockImplementation(() => {})
    try {
      useOnboardingStore.getState().completeStep(5, 6)

      const envelope = write.mock.calls.at(-1)?.[0]
      expect(envelope?.editedSteps).toEqual([4, 7, 8])
      expect(envelope?.edits?.['delivery.shipping']).toEqual({ at: 2, saved: { charge: 30, freeDeliveryThreshold: 0 } })
      // Steps edited with no field record (no saved value known) are written field by field.
      expect(envelope?.edits?.categories).toEqual({ at: 0 })
      expect(envelope?.edits?.payments).toEqual({ at: 0 })
      expect(envelope?.edits?.products).toBeUndefined()
      expect(envelope && 'hasLocalEdits' in envelope).toBe(false)
    } finally {
      write.mockRestore()
    }
  })
})

describe('editedSteps on updateDraft', () => {
  const sku = (id: string, productId: number) => ({
    id, productId, name: 'Regular', description: '', skuType: 'ITEM' as const, measurementType: 'COUNT' as const,
    unit: 'pcs', quantity: 1, listPrice: 60, salePrice: 55, active: true, homeDelivery: true, storePickup: true,
  })
  const product = (id: number, categoryId: number) => ({
    id, name: `P${id}`, description: null, imageUrl: null, measurementId: null, measurementName: null, categoryId,
  })
  const category = (id: number) => ({
    id, name: `C${id}`, businessTypeId: 1, description: null, imageUrl: null, displayOrder: null,
  })

  beforeEach(() => {
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        currentStep: 4,
        completedSteps: [1, 2, 3] as OnboardingStep[],
        categories: [category(11), category(12)],
        products: [product(31, 11), product(32, 12)],
        skus: [sku('sku-1', 31), sku('sku-2', 32)],
      },
      furthestVisitedStep: 4,
      persistenceInitialized: true,
      persistenceStatus: 'idle',
      storeSubmission: null,
      editedSteps: [],
      loadedSteps: [],
    })
  })

  // Step 4's toggle: removing a category drops its products and their sizes.
  const removeCategory12 = () => useOnboardingStore.getState().updateDraft((current) => {
    const categories = current.categories.filter((item) => item.id !== 12)
    const products = current.products.filter((item) => item.categoryId !== 12)
    const ids = new Set(products.map((item) => item.id))
    return { ...current, categories, products, skus: current.skus.filter((item) => ids.has(item.productId)) }
  }, 4)

  it('adds the step an edit came from', () => {
    removeCategory12()

    expect(useOnboardingStore.getState().editedSteps).toEqual([4])
  })

  it('adds the current step when no step is named, like the Step 6 size scaffold', () => {
    useOnboardingStore.setState((state) => ({ draft: { ...state.draft, currentStep: 6 } }))

    useOnboardingStore.getState().updateDraft((current) => ({ ...current, skus: [...current.skus] }))

    expect(useOnboardingStore.getState().editedSteps).toEqual([6])
  })

  it('ignores steps outside 3-9', () => {
    useOnboardingStore.getState().updateDraft((current) => ({ ...current, mobileVerified: true }), 2)

    expect(useOnboardingStore.getState().editedSteps).toEqual([])
  })

  it('adds a downstream step only when it is loaded and its section changed', () => {
    useOnboardingStore.setState({ loadedSteps: [3, 4, 5, 6] })

    removeCategory12()

    expect(useOnboardingStore.getState().editedSteps).toEqual([4, 5, 6])
  })

  it('leaves an unloaded downstream step to take the account copy', () => {
    useOnboardingStore.setState({ loadedSteps: [3, 4, 5] })

    removeCategory12()

    expect(useOnboardingStore.getState().editedSteps).toEqual([4, 5])
  })

  it('keeps an already edited downstream step edited, loaded or not', () => {
    useOnboardingStore.setState({ editedSteps: [6] })

    removeCategory12()

    expect(useOnboardingStore.getState().editedSteps).toEqual([4, 6])
  })

  it('does not count a rebuilt but equal section as a change', () => {
    useOnboardingStore.setState({ loadedSteps: [3, 4, 5, 6, 7, 8, 9] })

    useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      categories: [...current.categories, category(13)],
      products: current.products.map((item) => ({ ...item })),
      skus: current.skus.filter(() => true),
    }), 4)

    expect(useOnboardingStore.getState().editedSteps).toEqual([4])
  })

  it('marks only Step 3 on a business type change', () => {
    useOnboardingStore.setState((state) => ({
      loadedSteps: [3, 4, 5, 6],
      draft: { ...state.draft, business: { ...state.draft.business, businessType: { id: 1, name: 'Bakery', icon: null, displayOrder: null } } },
    }))

    useOnboardingStore.getState().changeBusinessType({ id: 2, name: 'Grocery', icon: null, displayOrder: null })

    expect(useOnboardingStore.getState().editedSteps).toEqual([3])
  })

  it('still adds the origin step on a submitted store', () => {
    useOnboardingStore.setState({
      storeSubmission: { storeIdentifier: 's', vendorStatus: 'ACTIVE', approvalStatus: 'APPROVED' },
    })

    useOnboardingStore.getState().updateDraft((current) => ({ ...current, categories: [...current.categories, category(13)] }), 4)

    expect(useOnboardingStore.getState().editedSteps).toEqual([4])
  })
})

describe('editedSteps against a saved baseline', () => {
  const draft = createEmptyOnboardingDraft()
  const delivery = draft.delivery

  beforeEach(() => {
    useOnboardingStore.setState({
      draft: { ...draft, currentStep: 7, completedSteps: [1, 2, 3, 4, 5, 6, 7, 8] as OnboardingStep[] },
      furthestVisitedStep: 9,
      persistenceInitialized: true,
      persistenceStatus: 'idle',
      storeSubmission: null,
      editedSteps: [],
      fieldEdits: {},
      loadedSteps: [3, 4, 5, 6, 7, 8, 9],
      savedBaselines: { 7: { delivery }, 8: { payments: draft.payments, paymentDetails: createEmptyRuntimeState().paymentDetails } },
    })
  })

  const setCharge = (charge: number) => useOnboardingStore.getState().updateDraft((current) => ({
    ...current, delivery: { ...current.delivery, shipping: { ...current.delivery.shipping, charge } },
  }), 7)

  it('marks a change and clears it again when the value is changed back, keeping every step reachable', () => {
    setCharge(45)
    expect(useOnboardingStore.getState().editedSteps).toEqual([7])

    setCharge(delivery.shipping.charge)
    const state = useOnboardingStore.getState()
    expect(state.editedSteps).toEqual([])
    expect(state.furthestVisitedStep).toBe(9)
    expect(state.draft.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('records the saved value the edit started from, and forgets it once changed back', () => {
    setCharge(45)
    expect(useOnboardingStore.getState().fieldEdits).toEqual({
      'delivery.shipping': { at: expect.any(Number), saved: delivery.shipping },
    })

    setCharge(delivery.shipping.charge)
    expect(useOnboardingStore.getState().fieldEdits).toEqual({})
  })

  it('leaves a step it did not touch as it was', () => {
    useOnboardingStore.setState({ editedSteps: [8] })

    setCharge(45)

    expect(useOnboardingStore.getState().editedSteps).toEqual([7, 8])
  })
})

describe('the step a save returns to', () => {
  beforeEach(() => {
    seedAt(9)
    useOnboardingStore.setState({ returnStep: null, storeSubmission: null })
  })

  it('is remembered on going back, kept while browsing earlier steps, and forgotten on arrival', () => {
    const store = useOnboardingStore.getState()
    store.goToStep(7)
    expect(useOnboardingStore.getState().returnStep).toBe(9)
    store.goToStep(4)
    store.goToStep(8)
    expect(useOnboardingStore.getState().returnStep).toBe(9)
    store.goToStep(9)
    expect(useOnboardingStore.getState().returnStep).toBeNull()
  })

  it('is forgotten once a save lands on it', () => {
    useOnboardingStore.getState().goToStep(7)
    useOnboardingStore.getState().completeStep(7, 9)

    const state = useOnboardingStore.getState()
    expect(state.returnStep).toBeNull()
    expect(state.draft.currentStep).toBe(9)
  })

  it('is never set for a submitted store', () => {
    useOnboardingStore.setState({
      storeSubmission: { storeIdentifier: 's', vendorStatus: 'ACTIVE', approvalStatus: 'PENDING' },
    })
    useOnboardingStore.getState().goToStep(4)

    expect(useOnboardingStore.getState().returnStep).toBeNull()
    useOnboardingStore.setState({ storeSubmission: null })
  })
})

/**
 * The whole catalog rule — which controls appear, which switches are allowed, and when
 * Continue is refused — is answered by one selector so it can be checked without rendering
 * the wizard. The transport is an explicit argument, not read from the environment, so a
 * live API and demo mode are both reachable here. These lock the two behaviours that used
 * to live untested in the component: sample is unreachable under a live API, and a stale
 * sample draft cannot Continue there.
 */
describe('selectCatalogPolicy', () => {
  function catalogState(catalogSource: CatalogSource, completedSteps: OnboardingStep[]) {
    return { draft: { ...createEmptyOnboardingDraft(), catalogSource, completedSteps } }
  }

  describe('canSwitchTo, in demo mode', () => {
    it('allows account→sample only before the business type step is complete', () => {
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: false }).canSwitchTo('sample'),
      ).toBe(true)
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2, 3]), { liveApi: false }).canSwitchTo('sample'),
      ).toBe(false)
    })

    it('allows sample→account before or after the business type step is complete', () => {
      expect(
        selectCatalogPolicy(catalogState('sample', [1, 2]), { liveApi: false }).canSwitchTo('account'),
      ).toBe(true)
      expect(
        selectCatalogPolicy(catalogState('sample', [1, 2, 3]), { liveApi: false }).canSwitchTo('account'),
      ).toBe(true)
    })

    it('refuses switching to the source already in effect', () => {
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: false }).canSwitchTo('account'),
      ).toBe(false)
      expect(
        selectCatalogPolicy(catalogState('sample', [1, 2]), { liveApi: false }).canSwitchTo('sample'),
      ).toBe(false)
    })
  })

  describe('under a live API', () => {
    it('refuses every catalog-source switch, including to sample before the business type step', () => {
      // The demo-mode rule would allow account→sample here; the transport overrides it,
      // which is the whole reason the transport is an argument.
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: true }).canSwitchTo('sample'),
      ).toBe(false)
      expect(
        selectCatalogPolicy(catalogState('sample', [1, 2]), { liveApi: true }).canSwitchTo('account'),
      ).toBe(false)
    })

    it('blocks Continue for a stale sample draft, and only then', () => {
      expect(
        selectCatalogPolicy(catalogState('sample', [1, 2]), { liveApi: true }).continueBlocked,
      ).toBe(true)
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: true }).continueBlocked,
      ).toBe(false)
      expect(
        selectCatalogPolicy(catalogState('sample', [1, 2]), { liveApi: false }).continueBlocked,
      ).toBe(false)
    })

    it('routes blocked and allowed continuation through the pure Continue boundary', () => {
      const blockedPolicy = selectCatalogPolicy(catalogState('sample', [1, 2]), { liveApi: true })
      const allowedPolicy = selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: true })
      const events: string[] = []
      const branches = {
        blocked: () => events.push('blocked'),
        allowed: () => events.push('allowed'),
      }

      expect(continueWithCatalogPolicy(blockedPolicy, branches)).toBe(1)
      expect(events).toEqual(['blocked'])

      expect(continueWithCatalogPolicy(allowedPolicy, branches)).toBe(2)
      expect(events).toEqual(['blocked', 'allowed'])
    })
  })

  describe('control visibility', () => {
    it('reads account references only when the Live API is enabled', () => {
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: false }).referenceReadsAllowed,
      ).toBe(false)
      expect(
        selectCatalogPolicy(catalogState('sample', [1, 2]), { liveApi: false }).referenceReadsAllowed,
      ).toBe(true)
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: true }).referenceReadsAllowed,
      ).toBe(true)
    })

    it('shows the sample catalog control only in demo mode', () => {
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: false }).sampleControlVisible,
      ).toBe(true)
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: true }).sampleControlVisible,
      ).toBe(false)
    })

    it('shows the create control only while the account catalog is in effect', () => {
      // Authoring writes into the account catalog; there is nothing to author into the
      // synthetic sample data, so the control follows the source, not the transport.
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: true }).createControlVisible,
      ).toBe(true)
      expect(
        selectCatalogPolicy(catalogState('account', [1, 2]), { liveApi: false }).createControlVisible,
      ).toBe(true)
      expect(
        selectCatalogPolicy(catalogState('sample', [1, 2]), { liveApi: false }).createControlVisible,
      ).toBe(false)
    })
  })
})

describe('selectCategoryLimit', () => {
  it('answers the live plan limit held by the onboarding store', () => {
    useOnboardingStore.getState().setCategoryLimit(7)

    expect(selectCategoryLimit(useOnboardingStore.getState())).toBe(7)
  })
})

/**
 * Assignment is one-way, so these predicates are the whole of what stops a vendor
 * unpicking something their account already holds. Seeded through `setAccountCatalog`
 * rather than `setState`, because that is the write path the wizard uses and the one
 * that keeps the predicates and the catalog in step.
 */
describe('assignment', () => {
  beforeEach(() => {
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [], productIds: [] })
  })

  it('reports a platform category the account already holds as assigned', () => {
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [12], productIds: [] })

    expect(useOnboardingStore.getState().isCategoryAssigned(12)).toBe(true)
    expect(useOnboardingStore.getState().isCategoryAssigned(13)).toBe(false)
  })

  it('reports a platform product the account already holds as assigned', () => {
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [12], productIds: [44] })

    expect(useOnboardingStore.getState().isProductAssigned(44)).toBe(true)
    expect(useOnboardingStore.getState().isProductAssigned(45)).toBe(false)
  })

  it('refuses nothing while the account catalog is empty, as in demo mode', () => {
    expect(useOnboardingStore.getState().isCategoryAssigned(12)).toBe(false)
    expect(useOnboardingStore.getState().isProductAssigned(44)).toBe(false)
  })

  it('records an assignment on top of what the account already held', () => {
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [12], productIds: [44] })

    useOnboardingStore.getState().recordAssignment({ categoryIds: [13], productIds: [45] })

    const state = useOnboardingStore.getState()
    expect(state.isCategoryAssigned(12)).toBe(true)
    expect(state.isCategoryAssigned(13)).toBe(true)
    expect(state.isProductAssigned(44)).toBe(true)
    expect(state.isProductAssigned(45)).toBe(true)
  })
})

/**
 * The account catalog used to be read once on entry, so a vendor could assign a
 * category, continue, come back and deselect it — and only discover on their next visit
 * that nothing had been removed. The successful write now grows the catalog, and the
 * refusal follows in the same visit.
 *
 * `recordAssignment` is what the write path calls as each request lands. No request is
 * involved here, which is the point — Continue gains no re-read.
 */
describe('an assignment recorded mid-visit', () => {
  beforeEach(() => {
    // A fresh account: the entry read found nothing assigned.
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [], productIds: [] })
  })

  it('refuses a category from the moment its write succeeds', () => {
    expect(useOnboardingStore.getState().isCategoryAssigned(12)).toBe(false)

    useOnboardingStore.getState().recordAssignment({ categoryIds: [12] })

    expect(useOnboardingStore.getState().isCategoryAssigned(12)).toBe(true)
  })

  it('refuses a product from the moment its write succeeds', () => {
    expect(useOnboardingStore.getState().isProductAssigned(44)).toBe(false)

    useOnboardingStore.getState().recordAssignment({ productIds: [44] })

    expect(useOnboardingStore.getState().isProductAssigned(44)).toBe(true)
    // A product write says nothing about categories.
    expect(useOnboardingStore.getState().isCategoryAssigned(12)).toBe(false)
  })

  it('keeps the batches that landed before a later one failed', () => {
    // Products are assigned a category at a time, so a step can report more than once
    // and then throw. What already reached the account still cannot be deselected.
    useOnboardingStore.getState().recordAssignment({ productIds: [44] })
    useOnboardingStore.getState().recordAssignment({ productIds: [45] })

    expect(useOnboardingStore.getState().isProductAssigned(44)).toBe(true)
    expect(useOnboardingStore.getState().isProductAssigned(45)).toBe(true)
  })
})

/**
 * Cumulative catalog limits: the projected account total, not the draft count, is what a
 * limit is checked against. These lock the store boundary the interactive controls and the
 * readiness validation both read, so a path that empties the draft can
 * never reopen a fresh full allowance on top of a full account.
 */
describe('cumulative catalog limits', () => {
  beforeEach(() => {
    useOnboardingStore.setState({
      draft: createEmptyOnboardingDraft(),
      accountCatalog: { categoryIds: [], productIds: [], skuIds: [] },
      isCategoryAssigned: () => false,
      isProductAssigned: () => false,
    })
    useOnboardingStore.getState().setCategoryLimit(3)
    useOnboardingStore.getState().setProductLimit(4)
    useOnboardingStore.getState().setSkuLimit(5)
  })

  it('falls back to the configured defaults for a missing or zero live limit', () => {
    useOnboardingStore.getState().setProductLimit(null)
    useOnboardingStore.getState().setSkuLimit(0)

    expect(selectProductLimit(useOnboardingStore.getState())).toBe(ONBOARDING_CONFIG.maxProducts)
    expect(selectSkuLimit(useOnboardingStore.getState())).toBe(ONBOARDING_CONFIG.maxSkus)
  })

  it('records account SKU identity authoritatively, since sizes can be deleted', () => {
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [], productIds: [], skuIds: [4021, 4022] })

    // Unlike category/product assignment, a size write is the whole current set — a delete
    // has to shrink it, so the reported ids replace rather than merge.
    useOnboardingStore.getState().recordAssignment({ skuIds: [4022, 4030] })

    expect(useOnboardingStore.getState().accountCatalog.skuIds).toEqual([4022, 4030])
  })

  it('binds a saved size to its account id without losing later edits or double-counting capacity', () => {
    useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft,
      skus: [{
        id: 'draft-sku-31-1', productId: 31, name: 'Milk', description: '', skuType: 'ITEM',
        measurementType: 'VOLUME', unit: 'L', quantity: 0.5, listPrice: 60, salePrice: 50,
        active: true, homeDelivery: true, storePickup: true,
      }],
    }))

    useOnboardingStore.getState().recordAssignment({
      skuIds: [4021], skuIdByDraftId: { 'draft-sku-31-1': 4021 },
    })

    const state = useOnboardingStore.getState()
    expect(state.draft.skus[0]).toMatchObject({ id: 'sku-4021', quantity: 0.5, salePrice: 50 })
    expect(selectProjectedSkuTotal(state)).toBe(1)
  })

  it('leaves SKU identity untouched when a category/product write reports no skuIds', () => {
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [], productIds: [], skuIds: [4021] })

    useOnboardingStore.getState().recordAssignment({ categoryIds: [12] })

    expect(useOnboardingStore.getState().accountCatalog.skuIds).toEqual([4021])
  })

  it('retains unlisted account usage when a new size is saved', () => {
    useOnboardingStore.getState().setAccountCatalog({
      categoryIds: [], productIds: [], skuIds: [4021], skuUsage: 2,
    })
    expect(selectProjectedSkuTotal(useOnboardingStore.getState())).toBe(2)

    useOnboardingStore.getState().recordAssignment({ skuIds: [4021, 4022] })

    expect(selectProjectedSkuTotal(useOnboardingStore.getState())).toBe(3)
  })

  it('projects account usage plus new draft entries, reaching the limit early', () => {
    // Earlier saves left two categories, three products and four sizes on the account.
    useOnboardingStore.getState().setAccountCatalog({
      categoryIds: [11, 12],
      productIds: [31, 32, 33],
      skuIds: [4001, 4002, 4003, 4004],
    })
    // The draft is empty.
    expect(selectProjectedCategoryTotal(useOnboardingStore.getState())).toBe(2)
    expect(selectProjectedProductTotal(useOnboardingStore.getState())).toBe(3)
    expect(selectProjectedSkuTotal(useOnboardingStore.getState())).toBe(4)

    // Every limit is already at or past its cap purely from the account.
    useOnboardingStore.getState().setCategoryLimit(2)
    useOnboardingStore.getState().setProductLimit(3)
    useOnboardingStore.getState().setSkuLimit(4)
    expect(selectCategoryLimitReached(useOnboardingStore.getState())).toBe(true)
    expect(selectProductLimitReached(useOnboardingStore.getState())).toBe(true)
    expect(selectSkuLimitReached(useOnboardingStore.getState())).toBe(true)
  })

  it('counts a first-time account with zero usage against its full allowance', () => {
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        categories: [
          { id: 21, name: 'A', businessTypeId: 7, description: null, imageUrl: null, displayOrder: null },
          { id: 22, name: 'B', businessTypeId: 7, description: null, imageUrl: null, displayOrder: null },
        ],
      },
    })

    expect(selectProjectedCategoryTotal(useOnboardingStore.getState())).toBe(2)
    // Limit 3, usage 0, two in the draft: room for one more.
    expect(selectCategoryLimitReached(useOnboardingStore.getState())).toBe(false)
  })
})

/** The type is a setting of its own: changing it leaves the catalog and progress alone. */
describe('changeBusinessType', () => {
  const typeA = { id: 1, name: 'Bakery', icon: null, displayOrder: null }
  const typeB = { id: 2, name: 'Grocery', icon: null, displayOrder: null }

  function seedAssignedCatalog() {
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        business: { businessType: typeA, businessName: '' },
        currentStep: 3,
        completedSteps: [1, 2, 3, 4, 5] as OnboardingStep[],
        categories: [
          { id: 11, name: 'Bread', businessTypeId: 1, description: null, imageUrl: null, displayOrder: null },
          { id: 12, name: 'Draft only', businessTypeId: 1, description: null, imageUrl: null, displayOrder: null },
        ],
        products: [
          { id: 31, name: 'Loaf', description: null, imageUrl: null, measurementId: null, measurementName: null, categoryId: 11 },
          { id: 32, name: 'Unsaved', description: null, imageUrl: null, measurementId: null, measurementName: null, categoryId: 12 },
        ],
        skus: [
          { id: 'sku-4001', productId: 31, name: 'Regular', description: '', skuType: 'ITEM', measurementType: 'COUNT', unit: 'pcs', quantity: 1, listPrice: 60, salePrice: 55, active: true, homeDelivery: true, storePickup: true },
          { id: 'draft-sku-31-2', productId: 31, name: 'Family', description: '', skuType: 'ITEM', measurementType: 'COUNT', unit: 'pcs', quantity: 2, listPrice: 100, salePrice: 90, active: true, homeDelivery: true, storePickup: true },
        ],
      },
      furthestVisitedStep: 5,
      persistenceInitialized: true,
      persistenceStatus: 'idle',
      editedSteps: [],
      storeSubmission: null,
    })
    // The account holds only category 11, product 31, and size 4001.
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [11], productIds: [31], skuIds: [4001] })
  }

  it('changes only the type, keeping the saved and unsaved catalog and the progress', () => {
    seedAssignedCatalog()
    const before = useOnboardingStore.getState().draft

    expect(useOnboardingStore.getState().changeBusinessType(typeB)).toBe(true)

    const { draft, editedSteps, furthestVisitedStep } = useOnboardingStore.getState()
    expect(draft).toEqual({ ...before, business: { ...before.business, businessType: typeB } })
    expect(editedSteps).toEqual([3])
    expect(furthestVisitedStep).toBe(5)
  })

  it.each(['PENDING', 'APPROVED'])('refuses another type once the store is submitted (%s), changing nothing', (approvalStatus) => {
    seedAssignedCatalog()
    useOnboardingStore.getState().setStoreSubmission({ storeIdentifier: 'test-store', vendorStatus: 'ACTIVE', approvalStatus })
    const before = useOnboardingStore.getState().draft

    expect(useOnboardingStore.getState().changeBusinessType(typeB)).toBe(false)
    expect(useOnboardingStore.getState().changeBusinessType(typeA)).toBe(true)

    expect(useOnboardingStore.getState().draft).toBe(before)
    expect(useOnboardingStore.getState().editedSteps).toEqual([])
  })

  it('is a no-op for the same business type, so it cannot silently drop progress', () => {
    seedAssignedCatalog()

    useOnboardingStore.getState().changeBusinessType(typeA)

    const { draft } = useOnboardingStore.getState()
    // Unchanged: the guard prevents an invalidate-from-3 that would reset completed steps.
    expect(draft.completedSteps).toEqual([1, 2, 3, 4, 5])
    expect(draft.products.map((p) => p.id)).toEqual([31, 32])
  })
})

/**
 * A submitted store cannot be changed or started over, so setup has to know it is
 * submitted before it decides what to offer. The answer comes from `storeSubmission`,
 * which the entry read fills from the account — never from the local draft, which a
 * vendor's own browser can claim anything about.
 */
describe('whether the store is submitted', () => {
  beforeEach(() => {
    useOnboardingStore.getState().setStoreSubmission(null)
  })

  it('is false while the account reports no submission', () => {
    expect(selectStoreIsSubmitted(useOnboardingStore.getState())).toBe(false)
  })

  it('is true once the account reports one', () => {
    useOnboardingStore.getState().setStoreSubmission({
      storeIdentifier: 'sk-organic-store',
      vendorStatus: 'ACTIVE',
      approvalStatus: 'PENDING',
    })

    expect(selectStoreIsSubmitted(useOnboardingStore.getState())).toBe(true)
  })

  it('stays true when submission succeeded but its status read-back failed', () => {
    // The successful account action is evidence of submission even when the follow-up
    // read cannot yet refine the store identifier and approval details.
    useOnboardingStore.getState().setStoreSubmission({
      storeIdentifier: null,
      vendorStatus: null,
      approvalStatus: null,
    })

    expect(selectStoreIsSubmitted(useOnboardingStore.getState())).toBe(true)
  })

  it('ignores a local draft that claims completion', () => {
    // `publication.state` lives in the browser draft. Demo mode and a prototype walk
    // both set it, and neither means anything reached an account.
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        publication: { state: 'prototype-complete', draftSlug: 'my-store', completedAt: '2026-08-27' },
      },
    })

    expect(selectStoreIsSubmitted(useOnboardingStore.getState())).toBe(false)
  })
})

describe('authored pending entries', () => {
  beforeEach(() => {
    useOnboardingStore.setState({
      draft: { ...createEmptyOnboardingDraft(), currentStep: 4, completedSteps: [1, 2, 3] as OnboardingStep[] },
      furthestVisitedStep: 4,
      persistenceInitialized: true,
      persistenceStatus: 'idle',
      editedSteps: [],
    })
  })

  it('mints a category into the reserved band and marks it pending', () => {
    const id = useOnboardingStore.getState().addPendingCategory({ name: 'Bakery' })

    expect(id).toBe(PENDING_ID_BASE)
    const [category] = useOnboardingStore.getState().draft.categories
    expect(category).toMatchObject({ id: PENDING_ID_BASE, name: 'Bakery', businessTypeId: null, pending: true })
    // Authoring is a local edit that has not reached the account.
    expect(useOnboardingStore.getState().editedSteps).toEqual([4])
  })

  it('mints a product one below the lowest pending id and links its category', () => {
    const store = useOnboardingStore.getState()
    const categoryId = store.addPendingCategory({ name: 'Bakery' })
    const productId = store.addPendingProduct({ name: 'Sourdough', categoryId, measurementId: 3 })

    expect(productId).toBe(PENDING_ID_BASE - 1)
    const [product] = useOnboardingStore.getState().draft.products
    expect(product).toMatchObject({ id: PENDING_ID_BASE - 1, categoryId, measurementId: 3, pending: true })
  })

  it('removes a still-pending category and everything under it, leaving nothing behind', () => {
    const store = useOnboardingStore.getState()
    const categoryId = store.addPendingCategory({ name: 'Bakery' })
    const productId = store.addPendingProduct({ name: 'Sourdough', categoryId, measurementId: 3 })
    useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft,
      skus: [{ id: 'draft-sku-1', productId, name: 'A', description: '', skuType: 'ITEM', measurementType: 'VOLUME', unit: 'L', quantity: 1, listPrice: 1, salePrice: 1, active: true, homeDelivery: true, storePickup: true }],
    }))

    useOnboardingStore.getState().removePendingEntry(categoryId)

    const draft = useOnboardingStore.getState().draft
    expect(draft.categories).toEqual([])
    expect(draft.products).toEqual([])
    expect(draft.skus).toEqual([])
  })

  it('removes a still-pending product and its SKUs but keeps its category', () => {
    const store = useOnboardingStore.getState()
    const categoryId = store.addPendingCategory({ name: 'Bakery' })
    const productId = store.addPendingProduct({ name: 'Sourdough', categoryId, measurementId: 3 })

    useOnboardingStore.getState().removePendingEntry(productId)

    const draft = useOnboardingStore.getState().draft
    expect(draft.categories.map((c) => c.id)).toEqual([categoryId])
    expect(draft.products).toEqual([])
  })

  it('changes how a still-pending product is measured', () => {
    const store = useOnboardingStore.getState()
    const categoryId = store.addPendingCategory({ name: 'Bakery' })
    const productId = store.addPendingProduct({ name: 'Sourdough', categoryId, measurementId: 3, measurementName: 'COUNT' })

    useOnboardingStore.getState().setPendingProductMeasurement(productId, { measurementId: 1, measurementName: 'WEIGHT' })

    expect(useOnboardingStore.getState().draft.products[0]).toMatchObject({ id: productId, measurementId: 1, measurementName: 'WEIGHT', pending: true })
  })

  it('never changes the measurement of a product that is not pending', () => {
    const product = { id: 42, name: 'Account', description: null, imageUrl: null, measurementId: 3, measurementName: 'COUNT', categoryId: 1 }
    useOnboardingStore.setState({ draft: { ...createEmptyOnboardingDraft(), products: [product] } })

    useOnboardingStore.getState().setPendingProductMeasurement(42, { measurementId: 1, measurementName: 'WEIGHT' })

    expect(useOnboardingStore.getState().draft.products).toEqual([product])
  })

  it('ignores a non-pending id', () => {
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        categories: [{ id: 42, name: 'Account', businessTypeId: 7, description: null, imageUrl: null, displayOrder: null }],
      },
    })

    useOnboardingStore.getState().removePendingEntry(42)

    expect(useOnboardingStore.getState().draft.categories.map((c) => c.id)).toEqual([42])
  })

  it('records a created id into the draft, replacing the pending id and dropping pending', () => {
    const store = useOnboardingStore.getState()
    const categoryId = store.addPendingCategory({ name: 'Bakery' })
    store.addPendingProduct({ name: 'Sourdough', categoryId, measurementId: 3 })

    useOnboardingStore.getState().recordCreatedEntry({ kind: 'category', pendingId: categoryId, platformId: 5001 })

    const draft = useOnboardingStore.getState().draft
    expect(draft.categories[0]).toMatchObject({ id: 5001 })
    expect(draft.categories[0].pending).toBeUndefined()
    // The product that pointed at the pending category follows it to the platform id.
    expect(draft.products[0].categoryId).toBe(5001)
  })
})

describe('setAccountCatalog one field at a time', () => {
  beforeEach(() => {
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [], productIds: [], skuIds: [], skuUsage: null })
  })

  it('keeps the other fields and rebuilds the predicates for the one given', () => {
    useOnboardingStore.getState().setAccountCatalog({ productIds: [31] })
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [12] })

    const state = useOnboardingStore.getState()
    expect(state.accountCatalog.productIds).toEqual([31])
    expect(state.isCategoryAssigned(12)).toBe(true)
    expect(state.isProductAssigned(31)).toBe(true)
  })

  it('counts unlisted sizes right whichever of usage and size ids arrives first', () => {
    useOnboardingStore.getState().setAccountCatalog({ skuUsage: 3 })
    expect(useOnboardingStore.getState().accountCatalog.unlistedSkuCount).toBe(3)
    useOnboardingStore.getState().setAccountCatalog({ skuIds: [4021] })
    expect(useOnboardingStore.getState().accountCatalog.unlistedSkuCount).toBe(2)
    expect(selectProjectedSkuTotal(useOnboardingStore.getState())).toBe(3)

    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [], productIds: [], skuIds: [], skuUsage: null })
    useOnboardingStore.getState().setAccountCatalog({ skuIds: [4021, 4022] })
    useOnboardingStore.getState().setAccountCatalog({ skuUsage: 3 })
    expect(useOnboardingStore.getState().accountCatalog.unlistedSkuCount).toBe(1)
  })
})

describe('the resume notice', () => {
  const runtime = () => ({ paymentDetails: useOnboardingStore.getState().runtime.paymentDetails, orderWhatsapp: '' })

  it('is shown when the account pointer is past Step 3, before any catalog is read', () => {
    useOnboardingStore.getState().applyResumedDraft({ ...createEmptyOnboardingDraft(), currentStep: 7 }, 7, runtime())
    expect(useOnboardingStore.getState().recoveryMessage).toMatch(/Picked up where you left off/)
  })

  it('is not shown when the pointer is at Step 3 or earlier', () => {
    useOnboardingStore.getState().applyResumedDraft({ ...createEmptyOnboardingDraft(), currentStep: 3 }, 3, runtime())
    expect(useOnboardingStore.getState().recoveryMessage).toBeNull()
  })
})

describe('a memory setup store', () => {
  const category = { id: 11, name: 'Pickles', businessTypeId: null, description: null, imageUrl: null, displayOrder: null }

  /** The browser as far as a setup store can reach it. */
  function stubBrowser() {
    const localStorage = { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() }
    const addEventListener = vi.fn()
    vi.stubGlobal('window', {
      localStorage,
      addEventListener,
      removeEventListener: vi.fn(),
      setTimeout: (task: () => void, delay?: number) => setTimeout(task, delay),
      clearTimeout: (handle: number) => clearTimeout(handle),
    })
    return { localStorage, addEventListener }
  }

  /** Every action that saves, reads or clears the draft in a browser store. */
  function useEveryDraftAction(store: ReturnType<typeof createOnboardingStore>) {
    const state = store.getState()
    state.initializePersistence('91')
    state.updateDraft((draft) => ({ ...draft, categories: [category] }), 4)
    const categoryId = state.addPendingCategory({ name: 'Jams' })
    state.recordCreatedEntry({ kind: 'category', pendingId: categoryId, platformId: 12 })
    state.recordAssignment({ categoryIds: [11, 12] })
    state.completeStep(4, 5)
    state.goToStep(4)
    state.applyResumedDraft(store.getState().draft, 6, { paymentDetails: createEmptyRuntimeState().paymentDetails })
    state.flushPersistence()
    state.setDraftOwner('92')
    state.setDraftOwner(null)
    state.abandonDraft()
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.runOnlyPendingTimers()
    useOnboardingStore.getState().abandonDraft()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('starts ready on the account catalog', () => {
    const state = createOnboardingStore('memory').getState()
    expect(state.persistenceInitialized).toBe(true)
    expect(state.persistenceStatus).toBe('idle')
    expect(state.draft.catalogSource).toBe('account')
  })

  it('never touches browser storage, other tabs or a save timer', () => {
    const { localStorage, addEventListener } = stubBrowser()
    const store = createOnboardingStore('memory')
    useEveryDraftAction(store)

    expect(vi.getTimerCount()).toBe(0)
    expect(localStorage.getItem).not.toHaveBeenCalled()
    expect(localStorage.setItem).not.toHaveBeenCalled()
    expect(localStorage.removeItem).not.toHaveBeenCalled()
    expect(addEventListener).not.toHaveBeenCalled()
    expect(store.getState()).toMatchObject({ persistenceInitialized: true, persistenceStatus: 'idle', recoveryMessage: null })
  })

  it('leaves a save the browser store has queued alone', () => {
    const { localStorage } = stubBrowser()
    seedAt(4)
    useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, categories: [category] }), 4)
    useEveryDraftAction(createOnboardingStore('memory'))
    expect(localStorage.setItem).not.toHaveBeenCalled()

    vi.runAllTimers()
    expect(localStorage.setItem).toHaveBeenCalledTimes(1)
    expect(localStorage.setItem.mock.calls[0]).toEqual([expect.any(String), expect.stringContaining('Pickles')])
  })

  it('keeps its draft apart from the browser store and other memory stores', () => {
    const first = createOnboardingStore('memory')
    const second = createOnboardingStore('memory')
    first.getState().updateDraft((draft) => ({ ...draft, categories: [category] }), 4)
    first.getState().setAccountCatalog({ categoryIds: [11] })

    expect(first.getState().isCategoryAssigned(11)).toBe(true)
    for (const other of [second, useOnboardingStore]) {
      expect(other.getState().draft.categories).toEqual([])
      expect(other.getState().isCategoryAssigned(11)).toBe(false)
    }
  })

  it('is not cleared by an explicit sign-out, as the browser store is', async () => {
    const store = createOnboardingStore('memory')
    for (const each of [store, useOnboardingStore]) {
      each.getState().updateDraft((draft) => ({ ...draft, categories: [category] }), 4)
    }
    await useAuthStore.getState().logout()

    expect(useOnboardingStore.getState().draft.categories).toEqual([])
    expect(store.getState().draft.categories).toEqual([category])
  })
})

describe('Step 9 discard and settle', () => {
  const file = () => new File(['x'], 'image.png', { type: 'image/png' })

  function storeWith(runtime: Partial<ReturnType<typeof createEmptyRuntimeState>>) {
    const store = createOnboardingStore('memory')
    store.setState({ runtime: { ...createEmptyRuntimeState(), ...runtime } })
    return store
  }

  it('drops a chosen image, revoking only the unsaved address, and restores the saved one', () => {
    const revoke = vi.fn()
    vi.stubGlobal('URL', { revokeObjectURL: revoke })
    const store = storeWith({ savedBannerUrl: 'blob:saved', bannerFile: file(), bannerUrl: 'blob:chosen' })

    store.getState().discardStep9Changes()

    expect(store.getState().runtime).toMatchObject({ bannerFile: null, bannerUrl: 'blob:saved' })
    expect(revoke.mock.calls).toEqual([['blob:chosen']])
    vi.unstubAllGlobals()
  })

  it('restores the saved store details and WhatsApp numbers, and counts nothing as edited', () => {
    const store = storeWith({})
    const { draft, runtime } = store.getState()
    store.getState().recordSavedBaselines({ 9: stepSnapshot(9, draft, runtime) })
    store.getState().updateDraft((current) => ({
      ...current, storefront: { ...current.storefront, tagline: 'Fresh daily' },
    }), 9)
    store.getState().updateRuntime({ orderWhatsapp: '9000000001' }, 9)

    store.getState().discardStep9Changes()

    expect(store.getState().draft.storefront).toEqual(draft.storefront)
    expect(store.getState().runtime.orderWhatsapp).toBe(runtime.orderWhatsapp)
    expect(store.getState().editedSteps).toEqual([])
    expect(store.getState().fieldEdits).toEqual({})
  })

  it('keeps everything when the saved values are unknown', () => {
    const store = storeWith({})
    store.getState().updateDraft((current) => ({
      ...current, storefront: { ...current.storefront, tagline: 'Fresh daily' },
    }), 9)
    store.setState({ fieldEdits: {} })

    store.getState().discardStep9Changes()

    expect(store.getState().draft.storefront.tagline).toBe('Fresh daily')
    expect(store.getState().editedSteps).toEqual([9])
  })

  it('counts chosen images as saved when settled, keeping their preview address', () => {
    const store = storeWith({ logoFile: file(), logoUrl: 'blob:chosen' })

    store.getState().settleStep9Changes()

    expect(store.getState().runtime).toMatchObject({ logoFile: null, logoUrl: 'blob:chosen', savedLogoUrl: 'blob:chosen' })
    expect(pendingSteps(store.getState())).toEqual([])
  })
})
