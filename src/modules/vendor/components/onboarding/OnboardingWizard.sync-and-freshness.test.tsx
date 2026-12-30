// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { configureApiClient, mapVendorContext, vendorOnboardingService } from '@/shared/api'
import { loadOnboardingResource } from '../../lib/onboarding-resource-cache'
import { invalidateVendorContext, loadVendorContext } from '../../lib/vendor-context-cache'
import { useOnboardingStore } from '../../store/onboarding-store'
import { createEmptyOnboardingDraft } from '../../data/onboarding-defaults'
import { ONBOARDING_DRAFT_VERSION, type OnboardingStep } from '../../types/onboarding'
import { ONBOARDING_DRAFT_STORAGE_KEY, parsePersistedEnvelope, toPersistedDraft } from '../../lib/onboarding-persistence'
import { pendingSteps } from '../../lib/onboarding-progress'
import { ACCOUNT_WRITE_SIGNAL_KEY, AWAY_AFTER_MS } from '../../lib/page-away'
import { OnboardingWizard } from './OnboardingWizard'
import {
  installWizardTestHooks,
  invalidateAll,
  accountPosition,
  renderAccount,
  hideAndShowTab,
  goToStep,
  openSizes,
  EMPTY_PAGE,
  stubReferencePages,
  accountReadCounts,
  READY_CHECKOUT,
  seedReadyAccount,
  continueDisabled,
} from './onboarding-wizard-test-harness'

installWizardTestHooks()

describe('silent draft sync', () => {
  const beverages = { id: 7, name: 'Beverages', icon: null, displayOrder: 1 }
  const currentStepIs = (step: number) => screen.findByRole('button', { name: new RegExp(`^Step ${step},.*You are here`) })
  const shipping = (charge: number) => ({ charge, freeDeliveryThreshold: 0 })
  const storedEnvelope = () => parsePersistedEnvelope(JSON.parse(localStorage.getItem(ONBOARDING_DRAFT_STORAGE_KEY) ?? 'null'))

  /**
   * This browser's draft as a fresh page load finds it: an unsaved delivery charge of 45 and
   * a store detail, written in `version`'s format with the given edit record.
   */
  function plantDraft(version: number, record: Record<string, unknown>, patch: Partial<ReturnType<typeof createEmptyOnboardingDraft>> = {}) {
    const empty = createEmptyOnboardingDraft()
    const draft = {
      ...empty,
      mobileVerified: true,
      currentStep: 7 as OnboardingStep,
      completedSteps: [1, 2, 3, 4, 5, 6] as OnboardingStep[],
      business: { businessType: beverages, businessName: 'Test Store' },
      delivery: { ...empty.delivery, fulfillmentType: 'BOTH' as const, shipping: shipping(45) },
      storefront: { ...empty.storefront, storeName: 'Test Store', businessLocation: 'Test City', tagline: 'Old tagline' },
      ...patch,
    }
    localStorage.setItem(ONBOARDING_DRAFT_STORAGE_KEY, JSON.stringify({
      version, revision: 3, updatedAt: '2026-11-01T10:00:00.000Z', ownerId: '91', furthestVisitedStep: 7,
      ...record, draft: { ...toPersistedDraft(draft), version }, previewSnapshot: null,
    }))
    useOnboardingStore.setState({ persistenceInitialized: false })
  }

  beforeEach(() => {
    stubReferencePages()
    // Delivery charge 30, home delivery only, once Step 7 is saved.
    vi.mocked(vendorOnboardingService.getCheckoutOptions).mockImplementation(async () => accountPosition > 7 ? READY_CHECKOUT : null)
    vi.mocked(vendorOnboardingService.getVendorProfile).mockResolvedValue({
      businessName: 'Test Store', businessType: 'Beverages', businessTypeId: 7, contactNumber: '+919876543210',
    })
  })

  it('keeps input of a step not saved yet while the account holds what it started from, and takes a value saved elsewhere', async () => {
    // Another device has saved Steps 7 and 8 since; Step 7 is not among this draft's saved
    // steps, so its input is first-time input, which a
    // page load keeps (a saved step's edits give way to its saved values, below).
    plantDraft(ONBOARDING_DRAFT_VERSION, {
      editedSteps: [7],
      edits: {
        // Started from the charge the account still holds: the vendor's input stands.
        'delivery.shipping': { at: 1, saved: shipping(30) },
        // Started from store pickup, but the account has since saved home delivery.
        'delivery.fulfillmentType': { at: 1, saved: 'STORE_PICKUP' },
      },
    })
    renderAccount('PENDING', 9)

    await currentStepIs(9)
    await goToStep(7)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(7))
    const state = useOnboardingStore.getState()
    expect(state.draft.delivery.shipping).toEqual(shipping(45))
    expect(state.draft.delivery.fulfillmentType).toBe('HOME_DELIVERY')
    expect(state.editedSteps).toEqual([7])
    expect(pendingSteps(state)).toEqual([7])
    expect(screen.queryByRole('alertdialog')).toBeNull()
    // What the next load needs to judge the kept input again: the saved value it started from.
    act(() => useOnboardingStore.getState().flushPersistence())
    expect(storedEnvelope()?.edits).toEqual({ 'delivery.shipping': { at: 1, saved: shipping(30) } })
  })

  describe('after a reload, saved values come from the account', () => {
    const juices = { id: 10, name: 'Juices', imageUrl: null, businessTypeId: 7, description: null, displayOrder: null }
    const smoothies = { ...juices, id: 12, name: 'Smoothies' }
    const pick = (id: number, name: string) => ({ id, name, categoryId: 10, description: null, imageUrl: null, measurementId: 2, measurementName: null })
    const juiceSize = (id: string, quantity: number, listPrice: number, salePrice: number) => ({
      id, productId: 31, name: 'Test Juice', description: '', skuType: 'ITEM' as const, measurementType: 'VOLUME' as const,
      unit: 'L', quantity, listPrice, salePrice, active: true, homeDelivery: true, storePickup: true,
    })

    it('shows a saved Step 7 value in place of an unsaved edit, with nothing left to save', async () => {
      seedReadyAccount('Test City')
      plantDraft(ONBOARDING_DRAFT_VERSION, {
        editedSteps: [7],
        // Both edits started from what the account still holds.
        edits: {
          'delivery.shipping': { at: 1, saved: shipping(30) },
          'delivery.fulfillmentType': { at: 1, saved: 'HOME_DELIVERY' },
        },
      }, { completedSteps: [1, 2, 3, 4, 5, 6, 7, 8, 9] as OnboardingStep[] })
      renderAccount('PENDING', 10)

      await currentStepIs(10)
      await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toEqual([3, 4, 5, 6, 7, 8, 9]))
      const state = useOnboardingStore.getState()
      expect(state.draft.delivery.shipping).toEqual(shipping(30))
      expect(state.draft.delivery.fulfillmentType).toBe('HOME_DELIVERY')
      expect(state.editedSteps).toEqual([])
      expect(pendingSteps(state)).toEqual([])
      expect(screen.queryByText('Save or undo your changes to delivery.')).toBeNull()
    })

    it('never undoes another open tab’s unsaved edit by what this page load shows', async () => {
      // Tab A, still open, wrote an unsaved charge of 45 for saved Step 7; this tab loads now.
      seedReadyAccount('Test City')
      const edit = { at: 1, saved: shipping(30) }
      plantDraft(ONBOARDING_DRAFT_VERSION, { editedSteps: [7], edits: { 'delivery.shipping': edit } },
        { completedSteps: [1, 2, 3, 4, 5, 6, 7, 8, 9] as OnboardingStep[] })
      renderAccount('PENDING', 10)

      await currentStepIs(10)
      await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toEqual([3, 4, 5, 6, 7, 8, 9]))
      expect(useOnboardingStore.getState().draft.delivery.shipping).toEqual(shipping(30))
      // What this tab writes, even after an edit of its own elsewhere, still holds tab A's edit,
      // so tab A does not take it for a save or an undo.
      act(() => {
        useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, storefront: { ...draft.storefront, welcomeMessage: 'Here' } }), 9)
        useOnboardingStore.getState().flushPersistence()
      })
      expect(storedEnvelope()?.edits?.['delivery.shipping']).toEqual(edit)
      expect(storedEnvelope()?.draft.delivery.shipping).toEqual(shipping(45))
      expect(storedEnvelope()?.draft.storefront.welcomeMessage).toBe('Here')

      // Once this tab edits that field itself, its own value is what it writes.
      act(() => {
        useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, delivery: { ...draft.delivery, shipping: shipping(35) } }), 7)
        useOnboardingStore.getState().flushPersistence()
      })
      expect(storedEnvelope()?.draft.delivery.shipping).toEqual(shipping(35))
      expect(storedEnvelope()?.edits?.['delivery.shipping']?.at).toBeGreaterThan(1)
    })

    it('shows saved store details this browser recorded, which no read can tell before approval', async () => {
      seedReadyAccount('Test City')
      plantDraft(ONBOARDING_DRAFT_VERSION, {
        editedSteps: [9],
        edits: { 'storefront.tagline': { at: 1, saved: 'Saved tagline' } },
      }, { completedSteps: [1, 2, 3, 4, 5, 6, 7, 8, 9] as OnboardingStep[] })
      renderAccount('PENDING', 10)

      await currentStepIs(10)
      await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toEqual([3, 4, 5, 6, 7, 8, 9]))
      const state = useOnboardingStore.getState()
      expect(state.draft.storefront.tagline).toBe('Saved tagline')
      expect(pendingSteps(state)).toEqual([])
      expect(screen.queryByText('Save or undo your changes to store details.')).toBeNull()
    })

    it('keeps Step 7 input that was never saved', async () => {
      const defaults = createEmptyOnboardingDraft().delivery
      plantDraft(ONBOARDING_DRAFT_VERSION, {
        editedSteps: [7],
        edits: {
          'delivery.shipping': { at: 1, saved: defaults.shipping },
          'delivery.fulfillmentType': { at: 1, saved: defaults.fulfillmentType },
        },
      })
      renderAccount('PENDING', 7)

      await currentStepIs(7)
      await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(7))
      const state = useOnboardingStore.getState()
      expect(state.draft.delivery.shipping).toEqual(shipping(45))
      expect(state.draft.delivery.fulfillmentType).toBe('BOTH')
      expect(state.editedSteps).toEqual([7])
    })

    it('shows a saved Step 6 price in place of an unsaved edit, keeping unsaved picks and sizes marked', async () => {
      vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue({ ...EMPTY_PAGE, totalPages: 1, totalElements: 2, items: [juices, smoothies] })
      vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue({
        ...EMPTY_PAGE, totalPages: 1, totalElements: 2,
        items: [pick(31, 'Test Juice'), pick(32, 'Apple Juice')].map(({ categoryId: _, ...product }) => ({ ...product, icon: null })),
      })
      plantDraft(ONBOARDING_DRAFT_VERSION, {
        editedSteps: [4, 5, 6],
        edits: {
          categories: { at: 1, saved: [juices] },
          products: { at: 1, saved: [pick(31, 'Test Juice')] },
          skus: { at: 1, saved: [juiceSize('sku-4001', 1, 100, 90)] },
        },
      }, {
        currentStep: 6 as OnboardingStep,
        categories: [juices, smoothies],
        products: [pick(31, 'Test Juice'), pick(32, 'Apple Juice')],
        // The saved size's price edited to 70, and a new 2 L size added.
        skus: [juiceSize('sku-4001', 1, 100, 70), juiceSize('draft-sku-31-1', 2, 180, 160)],
      })
      renderAccount('PENDING', 7)

      await currentStepIs(7)
      const sizes = await openSizes()
      expect(sizes).toBeTruthy()
      const state = useOnboardingStore.getState()
      expect(state.draft.skus.map(({ id, salePrice }) => [id, salePrice])).toEqual([['sku-4001', 90], ['draft-sku-31-1', 160]])
      expect(screen.getByRole('group', { name: 'Test Juice, 1 L size' })).toBeTruthy()
      expect(screen.getByRole('group', { name: 'Test Juice, 2 L size, not saved' })).toBeTruthy()
      expect(state.draft.categories.map(({ id }) => id)).toEqual([10, 12])
      expect(state.draft.products.map(({ id }) => id)).toEqual([31, 32])

      fireEvent.click(screen.getByRole('button', { name: /^Step 5,/ }))
      expect(await screen.findByRole('button', { name: /Apple Juice, not saved/ })).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: /^Step 4,/ }))
      expect(await screen.findByRole('button', { name: /Smoothies, not saved/ })).toBeTruthy()
    })
  })

  it('lets the account’s newer value win over an edit that started from an older one', async () => {
    plantDraft(ONBOARDING_DRAFT_VERSION, {
      editedSteps: [7],
      edits: { 'delivery.shipping': { at: 1, saved: shipping(20) } },
    })
    renderAccount('PENDING', 9)

    await currentStepIs(9)
    await goToStep(7)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(7))
    const state = useOnboardingStore.getState()
    expect(state.draft.delivery.shipping).toEqual(shipping(30))
    expect(state.editedSteps).toEqual([])
    expect(pendingSteps(state)).toEqual([])
  })

  it('keeps an old-format draft’s explicitly edited store details pending, across reloads', async () => {
    seedReadyAccount('Test City')
    plantDraft(4, { editedSteps: [7, 9] })
    renderAccount('PENDING', 10)

    await currentStepIs(10)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toEqual([3, 4, 5, 6, 7, 8, 9]))
    let state = useOnboardingStore.getState()
    // The account holds a delivery setup, so it wins over the unsaved copy.
    expect(state.draft.delivery.shipping).toEqual(shipping(30))
    expect(state.draft.delivery.fulfillmentType).toBe('HOME_DELIVERY')
    // Store details are unreadable before approval: this browser's copy stays, still unsaved.
    expect(state.draft.storefront.tagline).toBe('Old tagline')
    expect(pendingSteps(state)).toEqual([9])
    // Step 9's specific readiness items stand in for the generic line.
    const step9Listed = () => waitFor(() => expect(within(document.getElementById('readiness-issues')!).getAllByText('Step 9')).not.toHaveLength(0))
    await step9Listed()
    expect(screen.queryByText('Save or undo your changes to store details.')).toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()

    // Written back in the current format, it stays pending on the next load.
    act(() => useOnboardingStore.getState().flushPersistence())
    expect(storedEnvelope()?.version).toBe(ONBOARDING_DRAFT_VERSION)
    expect(storedEnvelope()?.editedSteps).toEqual([9])
    cleanup()
    invalidateAll()
    useOnboardingStore.setState({ persistenceInitialized: false })
    renderAccount('PENDING', 10)
    await currentStepIs(10)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toEqual([3, 4, 5, 6, 7, 8, 9]))
    state = useOnboardingStore.getState()
    expect(state.draft.storefront.tagline).toBe('Old tagline')
    expect(pendingSteps(state)).toEqual([9])
    await step9Listed()
  })

  it.each([
    ['the legacy flag absent', {}],
    ['the legacy flag set', { hasLocalEdits: true }],
  ])('treats the oldest draft’s store details as saved, as it marks every step edited (%s)', async (_, record) => {
    seedReadyAccount('Test City')
    plantDraft(4, record)
    renderAccount('PENDING', 10)

    await currentStepIs(10)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toEqual([3, 4, 5, 6, 7, 8, 9]))
    const state = useOnboardingStore.getState()
    expect(state.draft.delivery.shipping).toEqual(shipping(30))
    expect(state.draft.storefront.tagline).toBe('Old tagline')
    expect(pendingSteps(state)).toEqual([])
    expect(screen.queryByText('Save or undo your changes to store details.')).toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('lets an old-format draft fill what the account has not saved yet', async () => {
    plantDraft(4, { editedSteps: [7] })
    renderAccount('PENDING', 7)

    await currentStepIs(7)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(7))
    const state = useOnboardingStore.getState()
    expect(state.draft.delivery.shipping).toEqual(shipping(45))
    expect(state.draft.delivery.fulfillmentType).toBe('BOTH')
    expect(state.editedSteps).toEqual([7])
  })

  it('discards an unreadable draft without a word and opens the account’s setup', async () => {
    localStorage.setItem(ONBOARDING_DRAFT_STORAGE_KEY, '{"version": 2, "draft": "damaged"')
    useOnboardingStore.setState({ persistenceInitialized: false })
    renderAccount('PENDING', 9)

    await currentStepIs(9)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByText(/cannot be opened/i)).toBeNull()
    await waitFor(() => expect(useOnboardingStore.getState().draft.business.businessName).toBe('Test Store'))
    expect(useOnboardingStore.getState().persistenceStatus).not.toBe('corrupt')
    // Nothing of the damaged copy survives the next write.
    act(() => useOnboardingStore.getState().flushPersistence())
    const stored = localStorage.getItem(ONBOARDING_DRAFT_STORAGE_KEY)
    expect(stored === null || storedEnvelope() !== null).toBe(true)
  })

  describe('across tabs', () => {
    /** What another tab writes: this tab's last stored draft with `change` applied on top. */
    function otherTabWrites(change: (draft: ReturnType<typeof createEmptyOnboardingDraft>) => ReturnType<typeof createEmptyOnboardingDraft>, edits: Record<string, unknown>) {
      const state = useOnboardingStore.getState()
      const envelope = {
        version: ONBOARDING_DRAFT_VERSION,
        revision: state.persistenceRevision + 1,
        updatedAt: new Date(Date.now() + 1000).toISOString(),
        ownerId: '91',
        furthestVisitedStep: state.furthestVisitedStep,
        editedSteps: [9],
        edits,
        draft: toPersistedDraft(change(state.draft)),
        previewSnapshot: null,
      }
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: ONBOARDING_DRAFT_STORAGE_KEY, newValue: JSON.stringify(envelope) }))
      })
    }
    const withStorefront = (patch: Partial<ReturnType<typeof createEmptyOnboardingDraft>['storefront']>) =>
      (draft: ReturnType<typeof createEmptyOnboardingDraft>) => ({ ...draft, storefront: { ...draft.storefront, ...patch } })

    async function openStep9() {
      useOnboardingStore.setState({ persistenceInitialized: false })
      renderAccount('PENDING', 9)
      await currentStepIs(9)
      await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(9))
      act(() => useOnboardingStore.getState().flushPersistence())
    }

    it('adopts the other tab’s newer draft silently', async () => {
      await openStep9()

      otherTabWrites(withStorefront({ tagline: 'From the other tab' }), {
        'storefront.tagline': { at: Date.now(), saved: '' },
      })

      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(screen.queryByText(/newer draft/i)).toBeNull()
      const state = useOnboardingStore.getState()
      expect(state.draft.storefront.tagline).toBe('From the other tab')
      expect(state.editedSteps).toEqual([9])
      expect(state.persistenceStatus).not.toBe('conflict')
      // This tab still writes: its next edit reaches storage.
      act(() => {
        state.updateDraft((draft) => ({ ...draft, storefront: { ...draft.storefront, welcomeMessage: 'Later' } }), 9)
        useOnboardingStore.getState().flushPersistence()
      })
      expect(storedEnvelope()?.draft.storefront).toMatchObject({ tagline: 'From the other tab', welcomeMessage: 'Later' })
    })

    it('keeps both tabs’ unsaved edits to different fields, and the more recent edit of the same field', async () => {
      await openStep9()
      act(() => useOnboardingStore.getState().updateDraft((draft) => ({
        ...draft, storefront: { ...draft.storefront, welcomeMessage: 'This tab', announcementBar: 'This tab, earlier' },
      }), 9))

      otherTabWrites(withStorefront({ tagline: 'Other tab', announcementBar: 'Other tab, later' }), {
        'storefront.tagline': { at: Date.now() + 500, saved: '' },
        'storefront.announcementBar': { at: Date.now() + 500, saved: '' },
      })

      const { storefront } = useOnboardingStore.getState().draft
      expect(storefront.welcomeMessage).toBe('This tab')
      expect(storefront.tagline).toBe('Other tab')
      expect(storefront.announcementBar).toBe('Other tab, later')
      expect(screen.queryByRole('alertdialog')).toBeNull()
      // This tab's own unsaved edit is written back, so the other tab can have it too.
      expect(storedEnvelope()?.draft.storefront).toMatchObject({ welcomeMessage: 'This tab', tagline: 'Other tab' })
    })
  })
})

describe('account freshness after the page was away', () => {
  const SAVED_CHECKOUT = {
    fulfillmentType: 'HOME_DELIVERY' as const,
    schedulingStrategy: 'FIXED_WINDOW' as const,
    schedulingConfig: { min_delivery_days: 1, max_delivery_days: 3 },
    shippingStrategyType: 'ORDER_AMOUNT_THRESHOLD',
    shippingConfig: { deliveryCharge: 30, freeDeliveryThreshold: 0 },
    slots: [],
    consentTitle: '',
    consentText: '',
    payments: [{ type: 'CASH_ON_DELIVERY' as const, isDefault: true, details: {} }],
  }
  const deliveryCharge = () => screen.getByLabelText('Delivery charge (₹)') as HTMLInputElement
  const currentStepIs = (step: number) => screen.findByRole('button', { name: new RegExp(`^Step ${step},.*You are here`) })
  const contextData = (overrides: Record<string, unknown> = {}) => ({
    vendor_id: 91, vendor_status: 'ACTIVE', approval_status: 'PENDING', store_identifier: 'test-store', business_name: 'Test Store',
    onboarding: { status: 'IN_PROGRESS', next_step: 9 },
    subscription: { limits: { max_categories: 3, max_products: 10, max_skus: 2 }, usage: { skus: 1 } },
    ...overrides,
  })
  /** The vendor switches to another tab and back. */
  const leaveTab = () => act(() => hideAndShowTab())
  /** The vendor glances at another tab and comes straight back. */
  const switchTabBriefly = () => act(() => hideAndShowTab(AWAY_AFTER_MS - 1))
  /** Another tab of this browser saved a step for `vendorId`. */
  const saveInAnotherTab = (vendorId = '91') => act(() => {
    window.dispatchEvent(new StorageEvent('storage', {
      key: ACCOUNT_WRITE_SIGNAL_KEY,
      newValue: JSON.stringify({ vendorId, at: Date.now() }),
    }))
  })
  /** The window loses and regains focus without the tab being hidden: DevTools, a file picker. */
  const blurWindow = () => act(() => {
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
  })

  beforeEach(() => {
    stubReferencePages()
    vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockResolvedValue(SAVED_CHECKOUT)
  })

  async function openStep7() {
    renderAccount('PENDING', 9)
    await currentStepIs(9)
    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await currentStepIs(7)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(7))
  }

  it('sends what another device saved while the tab was away along with this tab’s edit', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    vi.mocked(vendorOnboardingService.getCheckoutOptions)
      .mockResolvedValue({ ...SAVED_CHECKOUT, schedulingConfig: { min_delivery_days: 1, max_delivery_days: 5 } })

    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(9)
    expect(save).toHaveBeenCalledTimes(1)
    const [, delivery] = save.mock.calls[0]!
    expect(delivery.shipping.charge).toBe(45)
    expect(delivery.fixedWindow.maxDeliveryDays).toBe(5)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('lets a value saved elsewhere win over an unsaved edit of the same field, writing nothing', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    vi.mocked(vendorOnboardingService.getCheckoutOptions)
      .mockResolvedValue({ ...SAVED_CHECKOUT, shippingConfig: { deliveryCharge: 60, freeDeliveryThreshold: 0 } })

    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(9)
    expect(save).not.toHaveBeenCalled()
    const state = useOnboardingStore.getState()
    expect(state.draft.delivery.shipping.charge).toBe(60)
    expect(state.editedSteps).toEqual([])
  })

  it('keeps an edit made after this tab’s own save, which the account stores without the hidden free-delivery threshold', async () => {
    // Step 7 saved for the first time here: a flat charge goes out with a zero threshold, so the
    // account never holds the draft's default one. That is no change made elsewhere.
    vi.mocked(vendorOnboardingService.getCheckoutOptions).mockResolvedValue(null)
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    renderAccount('PENDING', 7)
    await currentStepIs(7)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(7))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(8)
    vi.mocked(vendorOnboardingService.getCheckoutOptions).mockResolvedValue(SAVED_CHECKOUT)

    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await currentStepIs(7)
    fireEvent.change(deliveryCharge(), { target: { value: '25' } })
    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(8)
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1]![1].shipping.charge).toBe(25)
  })

  it('keeps the input and blocks the save while the check fails, then saves on the next press', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    vi.mocked(vendorOnboardingService.getVendorContext).mockRejectedValueOnce(new Error('Could not reach the server'))

    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findAllByText('Could not reach the server')).not.toHaveLength(0)
    expect(useOnboardingStore.getState().draft.currentStep).toBe(7)
    expect(deliveryCharge().value).toBe('45')
    expect(save).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]![1].shipping.charge).toBe(45)
  })

  it('joins a context read another part of the app started since the away, instead of reading again', async () => {
    vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    const before = accountReadCounts()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    // An earlier save dropped the shared context, so the header reads it afresh on its own
    // after the vendor came back.
    invalidateVendorContext('91')
    leaveTab()
    void loadVendorContext('91', (id) => vendorOnboardingService.getVendorContext(id))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    expect(accountReadCounts()).toEqual({
      ...before,
      getVendorContext: before.getVendorContext! + 1,
      getCheckoutOptions: before.getCheckoutOptions! + 1,
    })
  })

  it('reads again on retry only what failed, not what the failed check already read', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    const before = accountReadCounts()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    vi.mocked(vendorOnboardingService.getVendorContext).mockRejectedValueOnce(new Error('Could not reach the server'))
    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findAllByText('Could not reach the server')).not.toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    expect(save).toHaveBeenCalledTimes(1)
    expect(accountReadCounts()).toEqual({
      ...before,
      getVendorContext: before.getVendorContext! + 2,
      getCheckoutOptions: before.getCheckoutOptions! + 1,
    })
  })

  it('reads nothing more before a save while the tab never left', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    const before = accountReadCounts()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    expect(save).toHaveBeenCalledTimes(1)
    expect(accountReadCounts()).toEqual(before)
  })

  it('reads nothing more before a save after only a short tab switch', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    const before = accountReadCounts()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    switchTabBriefly()
    switchTabBriefly()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    expect(save).toHaveBeenCalledTimes(1)
    expect(accountReadCounts()).toEqual(before)
  })

  it('reads again before the next save once another tab saved for this vendor, merging what it saved', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    const before = accountReadCounts()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    vi.mocked(vendorOnboardingService.getCheckoutOptions)
      .mockResolvedValue({ ...SAVED_CHECKOUT, schedulingConfig: { min_delivery_days: 1, max_delivery_days: 5 } })

    saveInAnotherTab()
    // Nothing is read until this tab writes.
    expect(accountReadCounts()).toEqual(before)
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(9)
    expect(accountReadCounts()).toEqual({
      ...before,
      getVendorContext: before.getVendorContext! + 1,
      getCheckoutOptions: before.getCheckoutOptions! + 1,
    })
    const [, delivery] = save.mock.calls[0]!
    expect(delivery.shipping.charge).toBe(45)
    expect(delivery.fixedWindow.maxDeliveryDays).toBe(5)
  })

  it('reads nothing more before a save when another tab saved for another vendor', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    const before = accountReadCounts()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    saveInAnotherTab('92')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    expect(save).toHaveBeenCalledTimes(1)
    expect(accountReadCounts()).toEqual(before)
  })

  it('tells this browser’s other tabs which vendor a save was for, and nothing else', async () => {
    vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    expect(localStorage.getItem(ACCOUNT_WRITE_SIGNAL_KEY)).toBeNull()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    const note = JSON.parse(localStorage.getItem(ACCOUNT_WRITE_SIGNAL_KEY)!)
    expect(Object.keys(note).sort()).toEqual(['at', 'vendorId'])
    expect(note.vendorId).toBe('91')
  })

  it('reads nothing more before a save when the window only lost and regained focus', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    const before = accountReadCounts()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    blurWindow()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    expect(save).toHaveBeenCalledTimes(1)
    expect(accountReadCounts()).toEqual(before)
  })

  it('sends this tab’s edit when the re-check after an away finds the account unchanged', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    const before = accountReadCounts()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })

    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(9)
    expect(accountReadCounts()).toEqual({
      ...before,
      getVendorContext: before.getVendorContext! + 1,
      getCheckoutOptions: before.getCheckoutOptions! + 1,
    })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]![1].shipping.charge).toBe(45)
  })

  it('re-reads only the context and the step’s own resource after an away, sharing each read', async () => {
    vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    const before = accountReadCounts()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    leaveTab()
    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    expect(accountReadCounts()).toEqual({
      ...before,
      getVendorContext: before.getVendorContext! + 1,
      getCheckoutOptions: before.getCheckoutOptions! + 1,
    })
  })

  it('writes nothing when another device submitted the store meanwhile, and shows it submitted', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openStep7()
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    vi.mocked(vendorOnboardingService.getVendorContext).mockResolvedValue(mapVendorContext({
      data: contextData({ onboarding: { status: 'COMPLETED', next_step: 11 } }),
    }))

    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(10)
    expect(save).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().storeSubmission).not.toBeNull()
  })

  it('clears a step another tab saved from pending when Submit checks the account again', async () => {
    seedReadyAccount('Test Road')
    renderAccount('APPROVED', 10)
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    await waitFor(() => expect(continueDisabled('Submit for review')).toBe(false))
    // Another tab saved Step 7 and this tab adopted its draft; only this tab's saved values are old.
    act(() => useOnboardingStore.setState((state) => ({
      draft: { ...state.draft, delivery: { ...state.draft.delivery, shipping: { charge: 45, freeDeliveryThreshold: 0 } } },
    })))
    expect(pendingSteps(useOnboardingStore.getState())).toEqual([7])
    vi.mocked(vendorOnboardingService.getCheckoutOptions)
      .mockResolvedValue({ ...READY_CHECKOUT, shippingConfig: { deliveryCharge: 45, freeDeliveryThreshold: 0 } })

    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))

    expect(await screen.findByRole('alertdialog')).toBeTruthy()
    expect(pendingSteps(useOnboardingStore.getState())).toEqual([])
  })

  it('sends the store name another device saved while the tab was away with this tab’s Step 9 edit', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveStorefront').mockResolvedValue(undefined)
    renderAccount('PENDING', 9, 2, 1, false, undefined, 'INACTIVE')
    await currentStepIs(9)
    await waitFor(() => expect(continueDisabled('Review readiness')).toBe(false))
    act(() => {
      useOnboardingStore.getState().updateDraft((draft) => ({
        ...draft, storefront: { ...draft.storefront, businessLocation: 'Test Market' },
      }), 9)
      useOnboardingStore.getState().updateRuntime({ orderWhatsapp: '9876543210' })
    })
    vi.mocked(vendorOnboardingService.getVendorProfile)
      .mockResolvedValue({ businessName: 'Renamed Store', businessType: 'Beverages', businessTypeId: 7, contactNumber: '' })

    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Review readiness' }))

    await currentStepIs(10)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]![1]).toEqual(expect.objectContaining({ storeName: 'Renamed Store', businessLocation: 'Test Market' }))
  })

  it('keeps the store name this tab saved when a later revalidation does not read the vendor record', async () => {
    vi.spyOn(vendorOnboardingService, 'saveStorefront').mockResolvedValue(undefined)
    vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    renderAccount('PENDING', 9, 2, 1, false, undefined, 'INACTIVE')
    await currentStepIs(9)
    await waitFor(() => expect(continueDisabled('Review readiness')).toBe(false))
    act(() => {
      useOnboardingStore.getState().updateDraft((draft) => ({
        ...draft, storefront: { ...draft.storefront, businessLocation: 'Test Market' },
      }), 9)
      useOnboardingStore.getState().updateRuntime({ orderWhatsapp: '9876543210' })
    })
    fireEvent.change(screen.getByLabelText('Store name'), { target: { value: 'Saved Here' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review readiness' }))
    await currentStepIs(10)

    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await currentStepIs(7)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(7))
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(vendorOnboardingService.saveCheckoutOptions).toHaveBeenCalledTimes(1))
    expect(useOnboardingStore.getState().draft.storefront.storeName).toBe('Saved Here')
    expect(useOnboardingStore.getState().draft.business.businessName).toBe('Saved Here')
  })

  it('reads the context and profile afresh on entry when the cached copies predate an away', async () => {
    const context = mapVendorContext({ data: contextData() })
    await loadVendorContext('91', async () => context)
    await loadOnboardingResource('91', 'profile', async () => ({ businessName: 'Test Store', businessType: 'Beverages', businessTypeId: 7, contactNumber: '' }))
    leaveTab()

    renderAccount('PENDING', 9)
    await currentStepIs(9)
    expect(vendorOnboardingService.getVendorContext).toHaveBeenCalledTimes(1)
    expect(vendorOnboardingService.getVendorProfile).toHaveBeenCalledTimes(1)
  })

  it('still reuses copies read since the page last left, such as sign-in’s', async () => {
    const context = mapVendorContext({ data: contextData() })
    await loadVendorContext('91', async () => context)
    await loadOnboardingResource('91', 'profile', async () => ({ businessName: 'Test Store', businessType: 'Beverages', businessTypeId: 7, contactNumber: '' }))

    renderAccount('PENDING', 9)
    await currentStepIs(9)
    expect(vendorOnboardingService.getVendorContext).not.toHaveBeenCalled()
    expect(vendorOnboardingService.getVendorProfile).not.toHaveBeenCalled()
  })

  it('reads nothing in demo mode, however often the page leaves', async () => {
    vi.stubEnv('VITE_USE_API', 'false')
    configureApiClient({ useApi: false })
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    const context = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockRejectedValue(new Error('no reads in demo'))
    useOnboardingStore.setState({
      draft: { ...createEmptyOnboardingDraft(), mobileVerified: true, currentStep: 7, completedSteps: [1, 2, 3, 4, 5, 6] as OnboardingStep[] },
      furthestVisitedStep: 7,
      draftOwnerId: '91',
    })
    render(<MemoryRouter><OnboardingWizard /></MemoryRouter>)
    await currentStepIs(7)
    leaveTab()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(8)
    expect(context).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })
})
