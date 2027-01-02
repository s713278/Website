// @vitest-environment jsdom

import { Profiler } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { apiErrorFromResponse, configureApiClient, mapVendorContext, vendorImagesService, vendorOnboardingService, type BusinessTypeReference } from '@/shared/api'
import { writeReferenceCache } from '../../lib/onboarding-catalog-cache'
import { invalidateOnboardingResources, loadOnboardingResource } from '../../lib/onboarding-resource-cache'
import { invalidateVendorContext, loadVendorContext } from '../../lib/vendor-context-cache'
import { useOnboardingStore } from '../../store/onboarding-store'
import { createEmptyOnboardingDraft } from '../../data/onboarding-defaults'
import type { OnboardingStep } from '../../types/onboarding'
import { ONBOARDING_DRAFT_STORAGE_KEY, parsePersistedEnvelope, toPersistedDraft } from '../../lib/onboarding-persistence'
import { pendingSteps } from '../../lib/onboarding-progress'
import { OnboardingWizard } from './OnboardingWizard'
import { deferred } from '@/test/deferred'
import {
  installWizardTestHooks,
  savedSize,
  invalidateAll,
  SAVED_CATEGORIES,
  SAVED_PRODUCTS,
  renderAccount,
  hideAndShowTab,
  goToStep,
  EMPTY_PAGE,
  accountReadCounts,
  READY_CHECKOUT,
  seedReadyAccount,
  stepSpinner,
  continueDisabled,
} from './onboarding-wizard-test-harness'

installWizardTestHooks()

describe('the business type stays editable until the store is submitted', () => {
  // The shape the vendor record builds: no icon or display order.
  const beverages = { id: 7, name: 'Beverages', icon: null, displayOrder: null }
  const bakery = { id: 8, name: 'Bakery', icon: null, displayOrder: null }
  const others = { id: 30, name: 'Others', icon: null, displayOrder: null }
  // The shape Step 3's list returns.
  const listed = (type: BusinessTypeReference) => ({ ...type, icon: `https://cdn.example.test/${type.id}.svg`, displayOrder: type.id })
  const LOCKED = 'Business type cannot be changed now. Contact support to change it.'
  const PENDING_TYPE = 'Save or undo your changes to business type.'
  const currentStepIs = (step: number) => screen.findByRole('button', { name: new RegExp(`^Step ${step},.*You are here`) })
  const card = (name: string) => screen.findByRole('button', { name: new RegExp(`${name}$`) })
  const isChosen = async (name: string) => (await card(name)).getAttribute('aria-pressed') === 'true'
  const openStep = async (step: number) => {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Step ${step},`) }))
    await currentStepIs(step)
  }
  const toast = () => document.querySelector('[data-slot="toast"]:not([data-ending-style]) [data-slot="toast-title"]')?.textContent ?? ''
  const saveType = () => vi.mocked(vendorOnboardingService.saveBusinessType)
  const profileNames = (type: { id: number | null; name: string | null }) => vi.mocked(vendorOnboardingService.getVendorProfile)
    .mockResolvedValue({ businessName: 'Test Store', businessType: type.name, businessTypeId: type.id, contactNumber: '+919876543210' })
  const contextAt = (nextStep: number) => vi.mocked(vendorOnboardingService.getVendorContext).mockResolvedValue(mapVendorContext({
    data: {
      vendor_id: 91, vendor_status: 'ACTIVE', approval_status: 'PENDING', store_identifier: 'test-store', business_name: 'Test Store',
      onboarding: { status: 'IN_PROGRESS', next_step: nextStep },
      subscription: { limits: { max_categories: 3, max_products: 10, max_skus: 2 }, usage: { skus: 0 } },
    },
  }))
  function listCategories(...ids: number[]) {
    vi.mocked(vendorOnboardingService.getCategories).mockResolvedValue({
      items: ids.map((id) => ({ id, name: `Category ${id}`, icon: null, businessTypeId: null, description: null, imageUrl: null, displayOrder: id })),
      pageNumber: 0, pageSize: 100, totalPages: 1, totalElements: ids.length, lastPage: true,
    })
  }
  const assigned = (...ids: number[]) => vi.mocked(vendorOnboardingService.getVendorCategories)
    .mockResolvedValue(ids.map((id, index) => ({ vendorCategoryId: 500 + index, platformCategoryId: id, name: `Category ${id}`, imageUrl: null })))
  /** An unsubmitted account at a resume position, with its checkout saved too once past Step 8. */
  function accountAt(nextStep: number) {
    if (nextStep > 8) vi.mocked(vendorOnboardingService.getCheckoutOptions).mockResolvedValue(READY_CHECKOUT)
    renderAccount('PENDING', nextStep)
  }
  const notBusy = () => waitFor(() => expect(screen.getByRole('button', { name: /^(Continue|Save changes)$/ }).hasAttribute('aria-busy')).toBe(false))
  /** Every read of the account; Step 3's and Step 4's own reference lists do not count. */
  const accountReads = () => Object.values(accountReadCounts()).reduce((sum, count) => sum + count, 0)

  beforeEach(() => {
    // The reference cache is module-level; 48 other keys push an earlier test's list out.
    for (let index = 0; index < 48; index++) writeReferenceCache(`test-filler:${index}`, EMPTY_PAGE, false)
    vi.mocked(vendorOnboardingService.getBusinessTypes).mockResolvedValue({
      items: [beverages, bakery, others].map(listed), pageNumber: 0, pageSize: 9, totalPages: 1, totalElements: 3, lastPage: true,
    })
  })

  it.each([4, 5, 6, 7, 9, 10])('changes a saved type from Step %i, sending only the type and returning there with everything kept', async (from) => {
    accountAt(from)
    await currentStepIs(from)
    await waitFor(() => expect(stepSpinner()).toBeNull())
    const before = useOnboardingStore.getState()

    await openStep(3)
    expect(await isChosen('Beverages')).toBe(true)
    fireEvent.click(await card('Bakery'))
    expect(await isChosen('Bakery')).toBe(true)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(toast()).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(from)
    expect(saveType()).toHaveBeenCalledTimes(1)
    expect(saveType()).toHaveBeenCalledWith('91', { businessType: 'Bakery' })
    const { draft, editedSteps, furthestVisitedStep } = useOnboardingStore.getState()
    expect(draft.business.businessType?.id).toBe(8)
    expect(draft.categories).toEqual(before.draft.categories)
    expect(draft.products).toEqual(before.draft.products)
    expect(draft.skus).toEqual(before.draft.skus)
    expect(draft.completedSteps).toEqual(before.draft.completedSteps)
    expect(furthestVisitedStep).toBe(from)
    // Step 6 may hold the blank size it offers a product without one.
    expect(editedSteps).toEqual(before.editedSteps)

    // Saved once, it can still be changed.
    await openStep(3)
    fireEvent.click(await card('Others'))
    expect(await isChosen('Others')).toBe(true)
    expect(toast()).toBe('')
  })

  it.each([
    ['PENDING', beverages], ['PENDING', others], ['APPROVED', beverages], ['APPROVED', others],
  ] as const)('a submitted %s store shows its saved type %j and refuses another, writing nothing', async (approval, type) => {
    profileNames(type)
    renderAccount(approval)
    await currentStepIs(10)
    await openStep(3)

    expect(await isChosen(type.name)).toBe(true)
    // Locked cards stay focusable and pressable, so the press can say why nothing changes.
    const other = await card('Bakery')
    expect(other.matches(':disabled')).toBe(false)
    fireEvent.click(other)
    await waitFor(() => expect(toast()).toBe(LOCKED))
    expect(other.getAttribute('aria-pressed')).toBe('false')
    expect(useOnboardingStore.getState().draft.business.businessType).toEqual(type)

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(4)
    expect(saveType()).not.toHaveBeenCalled()
  })

  it('lets an approved but unsubmitted store change its type', async () => {
    renderAccount('APPROVED', 7)
    await currentStepIs(7)
    await openStep(3)
    fireEvent.click(await card('Bakery'))
    expect(await isChosen('Bakery')).toBe(true)
    expect(toast()).toBe('')
  })

  it.each(['saved', 'unsaved'])('keeps unsaved categories, products and sizes on a type change and after a reload (type %s)', async (change) => {
    const PENDING_CATEGORY = -1_000_000
    accountAt(7)
    await currentStepIs(7)
    for (const step of [4, 5, 6]) {
      await openStep(step)
      await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(step))
    }
    act(() => {
      const store = useOnboardingStore.getState()
      store.updateDraft((draft) => ({ ...draft, categories: [...draft.categories,
        { id: 20, name: 'Breads', businessTypeId: null, description: null, imageUrl: null, displayOrder: 1 }] }), 4)
      expect(store.addPendingCategory({ name: 'Home bakes' })).toBe(PENDING_CATEGORY)
      store.updateDraft((draft) => ({ ...draft, products: [...draft.products,
        { id: 41, name: 'Rye', categoryId: 20, description: null, imageUrl: null, measurementId: null, measurementName: null }] }), 5)
      store.updateDraft((draft) => ({ ...draft, skus: [...draft.skus, { ...draft.skus[0]!, id: 'draft-sku-41', productId: 41 }] }), 6)
    })
    const catalog = () => {
      const { draft } = useOnboardingStore.getState()
      return [draft.categories.map(({ id }) => id), draft.products.map(({ id }) => id), draft.skus.map(({ id }) => id)]
    }
    const kept = [[10, 20, PENDING_CATEGORY], [31, 41], ['sku-4001', 'draft-sku-41']]

    await openStep(3)
    fireEvent.click(await card('Bakery'))
    expect(catalog()).toEqual(kept)
    if (change === 'saved') {
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(saveType()).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(useOnboardingStore.getState().draft.currentStep).not.toBe(3))
      expect(catalog()).toEqual(kept)
      profileNames(bakery)
    }

    act(() => useOnboardingStore.getState().flushPersistence())
    cleanup()
    invalidateAll()
    useOnboardingStore.setState({ persistenceInitialized: false })
    // The backend moves the position back to Step 4 after a type save; the account keeps its data.
    vi.mocked(vendorOnboardingService.getVendorCategories).mockResolvedValue(SAVED_CATEGORIES)
    vi.mocked(vendorOnboardingService.getVendorProducts).mockResolvedValue(SAVED_PRODUCTS)
    vi.mocked(vendorOnboardingService.getVendorSkus).mockResolvedValue([savedSize])
    renderAccount('PENDING', change === 'saved' ? 4 : 7)
    await screen.findByRole('button', { name: /You are here/ })
    for (const step of [4, 5, 6] as const) {
      act(() => useOnboardingStore.setState({ furthestVisitedStep: 7 }))
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^Step ${step},`) }))
      await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(step))
    }
    expect(catalog()).toEqual(kept)
  })

  it('writes and reads nothing when the vendor changes the type and then changes it back', async () => {
    accountAt(9)
    await currentStepIs(9)
    // Step 4 holds its reads before the press, which moves on to it.
    await openStep(4)
    await waitFor(() => expect(stepSpinner()).toBeNull())
    await openStep(3)
    fireEvent.click(await card('Bakery'))
    expect(pendingSteps(useOnboardingStore.getState())).toEqual([3])
    // The list's copy of the saved type carries an icon and order the vendor record lacks.
    fireEvent.click(await card('Beverages'))
    expect(pendingSteps(useOnboardingStore.getState())).toEqual([])
    const reads = accountReads()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(4)
    expect(saveType()).not.toHaveBeenCalled()
    // Step 4 already holds its reads, so nothing was read either.
    expect(accountReads()).toBe(reads)
  })

  it('saves categories while a changed type is unsaved, and Step 10 asks to save or undo it', async () => {
    accountAt(10)
    listCategories(10, 20)
    const saveCategories = vi.spyOn(vendorOnboardingService, 'saveCategories').mockResolvedValue(undefined)
    await currentStepIs(10)
    expect(screen.queryByText(PENDING_TYPE)).toBeNull()
    await openStep(3)
    fireEvent.click(await card('Bakery'))

    await openStep(4)
    fireEvent.click(await screen.findByRole('button', { name: /Category 20/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(saveCategories).toHaveBeenCalledTimes(1))
    expect(saveType()).not.toHaveBeenCalled()
    await waitFor(() => expect(useOnboardingStore.getState().draft.currentStep).not.toBe(4))
    expect(pendingSteps(useOnboardingStore.getState())).toEqual([3])

    await openStep(10)
    expect(await screen.findByText(PENDING_TYPE)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()

    await openStep(3)
    fireEvent.click(await card('Beverages'))
    await openStep(10)
    expect(screen.queryByText(PENDING_TYPE)).toBeNull()
  })

  it('does not change the type when a category is saved', async () => {
    accountAt(4)
    listCategories(10, 20)
    vi.spyOn(vendorOnboardingService, 'saveCategories').mockResolvedValue(undefined)
    await currentStepIs(4)
    fireEvent.click(await screen.findByRole('button', { name: /Category 20/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(5)

    await openStep(3)
    fireEvent.click(await card('Bakery'))
    expect(await isChosen('Bakery')).toBe(true)
    expect(toast()).toBe('')
  })

  it('reads no categories before saving a changed type', async () => {
    accountAt(4)
    await currentStepIs(4)
    await waitFor(() => expect(stepSpinner()).toBeNull())
    await openStep(3)
    fireEvent.click(await card('Bakery'))
    const categories = vi.mocked(vendorOnboardingService.getVendorCategories)
    const reads = categories.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(4)
    expect(saveType()).toHaveBeenCalledTimes(1)
    expect(categories.mock.calls.length).toBe(reads)
  })

  describe('an unsaved change after the page was away', () => {
    async function changeThenLeave() {
      accountAt(9)
      await currentStepIs(9)
      await openStep(3)
      // Saved in this visit first, so the saved value is the list's copy, not the record's.
      fireEvent.click(await card('Bakery'))
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await currentStepIs(9)
      profileNames(bakery)
      await openStep(3)
      fireEvent.click(await card('Others'))
      act(() => hideAndShowTab())
    }

    it('is saved while the account still holds the type it started from', async () => {
      await changeThenLeave()
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      await currentStepIs(9)
      expect(saveType()).toHaveBeenLastCalledWith('91', { businessType: 'Others' })
      expect(useOnboardingStore.getState().draft.business.businessType?.id).toBe(30)
    })

    it('gives way to a type saved elsewhere, writing nothing', async () => {
      await changeThenLeave()
      profileNames(beverages)
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      await currentStepIs(9)
      expect(saveType()).toHaveBeenCalledTimes(1)
      expect(useOnboardingStore.getState().draft.business.businessType).toEqual(beverages)
      expect(pendingSteps(useOnboardingStore.getState())).toEqual([])
    })
  })

  it('takes a type saved on another device while the page was away, never sending this tab’s first choice', async () => {
    profileNames(others)
    accountAt(3)
    await currentStepIs(3)
    fireEvent.click(await card('Bakery'))
    contextAt(4)
    profileNames(beverages)

    act(() => hideAndShowTab())
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    // Saved there already: sending it again would move the account's progress back to Step 4.
    await currentStepIs(4)
    expect(useOnboardingStore.getState().draft.business.businessType).toEqual(beverages)
    expect(useOnboardingStore.getState().draft.completedSteps).toContain(3)
    await notBusy()
    expect(saveType()).not.toHaveBeenCalled()
    expect(toast()).toBe('')
  })

  it('still saves a first choice of Others after an away while the account has not saved Step 3', async () => {
    profileNames(others)
    accountAt(3)
    await currentStepIs(3)
    fireEvent.click(await card('Others'))

    act(() => hideAndShowTab())
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await currentStepIs(4)
    expect(saveType()).toHaveBeenCalledTimes(1)
    expect(saveType()).toHaveBeenCalledWith('91', { businessType: 'Others' })
  })

  describe('the store’s status before a changed type is saved', () => {
    const readContext = () => vi.mocked(vendorOnboardingService.getVendorContext)
    const contextReads = () => readContext().mock.calls.length
    const submittedContext = (approval: string) => mapVendorContext({
      data: {
        vendor_id: 91, vendor_status: 'ACTIVE', approval_status: approval, store_identifier: 'test-store', business_name: 'Test Store',
        onboarding: { status: 'COMPLETED', next_step: 11 },
        subscription: { limits: { max_categories: 3, max_products: 10, max_skus: 2 }, usage: { skus: 1 } },
      },
    })
    const inProgress = async () => (await readContext().mock.results[0]!.value) as ReturnType<typeof mapVendorContext>
    /** A changed type on Step 3, reached from Step 9, with the page never away. */
    async function changeType() {
      accountAt(9)
      await currentStepIs(9)
      await openStep(3)
      fireEvent.click(await card('Bakery'))
    }
    const press = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    it.each([3, 9])('is read again without an away, and alone, before the save (Step %i account)', async (position) => {
      if (position === 3) profileNames(others)
      accountAt(position)
      await currentStepIs(position)
      if (position !== 3) await openStep(3)
      fireEvent.click(await card('Bakery'))
      const before = accountReadCounts()
      const context = await inProgress()
      const read = deferred<typeof context>()
      readContext().mockReturnValueOnce(read.promise)

      fireEvent.click(screen.getByRole('button', { name: position === 3 ? 'Continue' : 'Save changes' }))
      await waitFor(() => expect(contextReads()).toBe(before.getVendorContext! + 1))
      expect(accountReadCounts()).toEqual({ ...before, getVendorContext: before.getVendorContext! + 1 })
      expect(saveType()).not.toHaveBeenCalled()

      await act(async () => read.resolve(context))
      await currentStepIs(position === 3 ? 4 : 9)
      expect(saveType()).toHaveBeenCalledTimes(1)
      expect(saveType()).toHaveBeenCalledWith('91', { businessType: 'Bakery' })
    })

    it('does not join a context read that started before the press', async () => {
      await changeType()
      const context = await inProgress()
      const earlier = deferred<typeof context>()
      invalidateVendorContext('91')
      void loadVendorContext('91', () => earlier.promise)
      const reads = contextReads()

      press()
      await currentStepIs(9)
      expect(contextReads()).toBe(reads + 1)
      expect(saveType()).toHaveBeenCalledTimes(1)
    })

    it('is read once, with the vendor record, after an away', async () => {
      await changeType()
      const before = accountReadCounts()
      act(() => hideAndShowTab())
      press()
      await currentStepIs(9)
      expect(accountReadCounts()).toEqual({
        ...before, getVendorContext: before.getVendorContext! + 1, getVendorProfile: before.getVendorProfile! + 1,
      })
      expect(saveType()).toHaveBeenCalledTimes(1)
    })

    it('is not read for an unchanged type, even after an away', async () => {
      accountAt(9)
      await currentStepIs(9)
      await openStep(4)
      await waitFor(() => expect(stepSpinner()).toBeNull())
      await openStep(3)
      await card('Bakery')
      const before = accountReadCounts()
      const proceed = () => fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
      proceed()
      await currentStepIs(4)
      await openStep(3)
      act(() => hideAndShowTab())
      proceed()
      await currentStepIs(4)
      expect(accountReadCounts()).toEqual(before)
      expect(saveType()).not.toHaveBeenCalled()
    })

    it('is not read when no type is chosen', async () => {
      profileNames(others)
      accountAt(3)
      await currentStepIs(3)
      await card('Bakery')
      const before = accountReadCounts()
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
      await waitFor(() => expect(toast()).toMatch(/^Choose /))
      expect(accountReadCounts()).toEqual(before)
    })

    it.each([
      ['PENDING', false], ['APPROVED', false], ['PENDING', true], ['APPROVED', true],
    ] as const)('refuses the change when another device submitted the store (%s, away %s), showing the type it locked', async (approval, away) => {
      await changeType()
      // The other device also changed the type before it submitted.
      profileNames(others)
      readContext().mockResolvedValue(submittedContext(approval))
      if (away) act(() => hideAndShowTab())
      press()

      await currentStepIs(10)
      expect(saveType()).not.toHaveBeenCalled()
      await openStep(3)
      await waitFor(async () => expect(await isChosen('Others')).toBe(true))
      expect(await isChosen('Bakery')).toBe(false)
      fireEvent.click(await card('Bakery'))
      await waitFor(() => expect(toast()).toBe(LOCKED))
      expect(useOnboardingStore.getState().draft.business.businessType).toEqual(others)
      expect(pendingSteps(useOnboardingStore.getState())).toEqual([])
    })

    it('keeps the choice and shows an error when the read fails, then reads again on the next press', async () => {
      await changeType()
      const reads = contextReads()
      readContext().mockRejectedValueOnce(new Error('Could not reach the server'))
      press()
      expect((await screen.findAllByText('Could not reach the server')).length).toBeGreaterThan(0)
      await notBusy()
      expect(saveType()).not.toHaveBeenCalled()
      expect(await isChosen('Bakery')).toBe(true)
      expect(pendingSteps(useOnboardingStore.getState())).toEqual([3])

      press()
      await currentStepIs(9)
      expect(contextReads()).toBe(reads + 2)
      expect(saveType()).toHaveBeenCalledTimes(1)
      expect(saveType()).toHaveBeenCalledWith('91', { businessType: 'Bakery' })
    })

    it('saves once when pressed twice', async () => {
      await changeType()
      const context = await inProgress()
      const read = deferred<typeof context>()
      readContext().mockReturnValue(read.promise)
      press()
      press()
      await act(async () => read.resolve(context))
      await currentStepIs(9)
      expect(saveType()).toHaveBeenCalledTimes(1)
    })

    it.each(['opens another step', 'opens another step and returns', 'leaves setup'])('writes nothing when the vendor %s during the read', async (leaving) => {
      await changeType()
      const context = await inProgress()
      const read = deferred<typeof context>()
      const reads = contextReads()
      readContext().mockReturnValueOnce(read.promise)
      press()
      await waitFor(() => expect(contextReads()).toBe(reads + 1))
      if (leaving === 'leaves setup') cleanup()
      else {
        await openStep(9)
        if (leaving !== 'opens another step') await openStep(3)
      }
      await act(async () => read.resolve(context))
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      expect(saveType()).not.toHaveBeenCalled()
      expect(useOnboardingStore.getState().draft.business.businessType?.id).toBe(8)
      expect(pendingSteps(useOnboardingStore.getState())).toEqual([3])
    })
  })

  it('preselects nothing for a new vendor whose record already says Others', async () => {
    profileNames(others)
    accountAt(3)
    await currentStepIs(3)
    for (const name of ['Beverages', 'Bakery', 'Others']) expect(await isChosen(name)).toBe(false)

    fireEvent.click(await card('Others'))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(4)
    expect(saveType()).toHaveBeenCalledWith('91', { businessType: 'Others' })
  })

  it.each([4, 7])('shows Others as the saved type at Step %i and lets it change, checking no category list', async (from) => {
    profileNames(others)
    accountAt(from)
    await currentStepIs(from)
    await openStep(3)
    expect(await isChosen('Others')).toBe(true)
    expect(vi.mocked(vendorOnboardingService.getCategories).mock.calls.length).toBe(from === 4 ? 1 : 0)
    fireEvent.click(await card('Beverages'))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(from)
    expect(saveType()).toHaveBeenCalledWith('91', { businessType: 'Beverages' })
  })

  it('lets a vendor whose record has no type id choose one and continue', async () => {
    profileNames({ id: null, name: 'Beverages' })
    accountAt(7)
    await currentStepIs(7)
    await openStep(3)
    for (const name of ['Beverages', 'Bakery', 'Others']) expect(await isChosen(name)).toBe(false)

    fireEvent.click(await card('Bakery'))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(7)
    expect(saveType()).toHaveBeenCalledWith('91', { businessType: 'Bakery' })
    await openStep(4)
    expect(await screen.findByLabelText('Search category')).toBeTruthy()
  })

  it.each(['PENDING', 'APPROVED'])('opens Step 4 of a submitted %s store whose record has no type id, as Step 3 offers no choice', async (approval) => {
    profileNames({ id: null, name: 'Beverages' })
    listCategories(10, 20)
    const saveCategories = vi.spyOn(vendorOnboardingService, 'saveCategories').mockResolvedValue(undefined)
    renderAccount(approval)
    await currentStepIs(10)
    await openStep(4)

    fireEvent.click(await screen.findByRole('button', { name: /Category 20/ }))
    expect(screen.queryByText('Choose a business type first')).toBeNull()
    // The list was read once, with the step's other reads.
    expect(vendorOnboardingService.getCategories).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    await waitFor(() => expect(saveCategories).toHaveBeenCalledWith('91', [20]))
  })

  it('still asks an unsubmitted store for a type before Step 4', async () => {
    profileNames({ id: null, name: 'Beverages' })
    accountAt(7)
    await currentStepIs(7)
    await openStep(4)
    expect(await screen.findByText('Choose a business type first')).toBeTruthy()
    expect(screen.queryByLabelText('Search category')).toBeNull()
  })

  it('shows a load error when Step 3’s vendor record read fails, and the saved type after Try again', async () => {
    vi.mocked(vendorOnboardingService.getVendorProfile).mockRejectedValueOnce(new Error('down'))
    accountAt(4)
    await currentStepIs(4)
    await openStep(3)
    expect(await screen.findByText('Something went wrong')).toBeTruthy()
    expect(document.getElementById('business-type')).toBeNull()
    expect(continueDisabled('Save changes')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await isChosen('Beverages')).toBe(true)
    expect(screen.queryByText('Something went wrong')).toBeNull()
    expect(continueDisabled('Continue')).toBe(false)
  })

  it.each([beverages, others])('does not block a vendor whose saved category is no longer listed (type %j)', async (type) => {
    profileNames(type)
    accountAt(10)
    assigned(10, 99)
    listCategories(10, 11)
    await currentStepIs(10)
    expect((await screen.findAllByText(/ready|readiness/i)).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Contact support/)).toBeNull()

    for (const step of [4, 5, 6]) {
      await openStep(step)
      await waitFor(() => expect(stepSpinner()).toBeNull())
      // Step 5 has a category without a product, so its action still offers a save.
      expect(continueDisabled(step === 5 ? 'Save changes' : 'Continue')).toBe(false)
      expect(screen.queryByText(/Contact support/)).toBeNull()
    }
    expect(useOnboardingStore.getState().draft.categories.map(({ id, businessTypeId }) => [id, businessTypeId]))
      .toEqual([[10, null], [99, null]])
  })

  it('keeps the choice when a type save fails, and sends it again on the next press', async () => {
    accountAt(9)
    await currentStepIs(9)
    await openStep(3)
    saveType().mockRejectedValueOnce(apiErrorFromResponse(400, { success: false, status: 400, message: 'Invalid business type' }))
    fireEvent.click(await card('Bakery'))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(saveType()).toHaveBeenCalledTimes(1))
    await notBusy()
    expect(screen.getAllByText(/Invalid business type|Could not save this step/).length).toBeGreaterThan(0)
    expect(await isChosen('Bakery')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(9)
    expect(saveType()).toHaveBeenCalledTimes(2)
    expect(saveType()).toHaveBeenLastCalledWith('91', { businessType: 'Bakery' })
  })

  it('in demo mode, keeps the type editable after the simulated category save, with the picks kept', async () => {
    const grocery = { id: -101, name: 'Grocery & essentials', icon: null, displayOrder: 1 }
    const freshProduce = { id: -201, businessTypeId: -101, name: 'Fresh produce', description: 'Everyday fruit and vegetables', imageUrl: null, displayOrder: 1 }
    vi.stubEnv('VITE_USE_API', 'false')
    configureApiClient({ useApi: false })
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        catalogSource: 'sample', mobileVerified: true, currentStep: 3, completedSteps: [1, 2] as OnboardingStep[],
        business: { businessType: grocery, businessName: 'Test Store' },
      },
      furthestVisitedStep: 3, draftOwnerId: '91',
    })
    render(<MemoryRouter><OnboardingWizard /></MemoryRouter>)
    await currentStepIs(3)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(4)
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, categories: [freshProduce] }), 4))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(5)

    await openStep(3)
    const other = (await screen.findAllByRole('button', { pressed: false })).find((button) => button.closest('#business-type'))!
    fireEvent.click(other)
    expect(toast()).toBe('')
    expect(other.getAttribute('aria-pressed')).toBe('true')
    expect(useOnboardingStore.getState().draft.categories).toEqual([freshProduce])
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await currentStepIs(5)
    expect(saveType()).not.toHaveBeenCalled()
  })

  it('in demo mode, leaves nothing unsaved after a reload when the type is changed and changed back', async () => {
    vi.stubEnv('VITE_USE_API', 'false')
    configureApiClient({ useApi: false })
    const empty = createEmptyOnboardingDraft()
    const grocery = { id: -101, name: 'Grocery & essentials', icon: null, displayOrder: 1 }
    useOnboardingStore.setState({
      draft: {
        ...empty, catalogSource: 'sample', mobileVerified: true, currentStep: 10,
        completedSteps: [1, 2, 3, 4, 5, 6, 7, 8, 9] as OnboardingStep[],
        business: { businessType: grocery, businessName: 'Test Store' },
      },
      furthestVisitedStep: 10, draftOwnerId: '91', persistenceInitialized: true, persistenceStatus: 'saving',
    })
    act(() => useOnboardingStore.getState().flushPersistence())
    useOnboardingStore.setState({ persistenceInitialized: false })
    render(<MemoryRouter><OnboardingWizard /></MemoryRouter>)
    await screen.findByRole('button', { name: /You are here/ })

    await openStep(3)
    const saved = await screen.findByRole('button', { name: /Grocery & essentials/ })
    const other = screen.getAllByRole('button', { pressed: false }).find((button) => button.closest('#business-type'))!
    fireEvent.click(other)
    expect(pendingSteps(useOnboardingStore.getState())).toContain(3)
    fireEvent.click(saved)
    expect(saved.getAttribute('aria-pressed')).toBe('true')
    expect(pendingSteps(useOnboardingStore.getState())).not.toContain(3)
  })

  describe('a draft from when categories belonged to a business type', () => {
    const PENDING_CATEGORY = -1_000_001
    const PENDING_PRODUCT = -1_000_002
    const category = (id: number, businessTypeId: number, pending?: true) => ({
      id, businessTypeId, name: `Category ${id}`, description: null, imageUrl: null, displayOrder: null, ...(pending ? { pending } : {}),
    })
    const product = (id: number, categoryId: number, pending?: true) => ({
      id, categoryId, name: `Product ${id}`, description: null, imageUrl: null, measurementId: null, measurementName: null, ...(pending ? { pending } : {}),
    })
    const size = (id: string, productId: number) => ({
      id, productId, name: '', description: '', skuType: 'ITEM' as const, measurementType: 'COUNT' as const, unit: 'pc',
      quantity: 1, listPrice: 100, salePrice: 90, active: true, homeDelivery: true, storePickup: false,
    })

    /**
     * Beverages saved with its catalog, then Bakery chosen and never saved, with Bakery
     * categories (one listed, one authored), products and sizes picked on top, and an unrelated
     * unsaved tagline. `edited` is the envelope's edited-steps field; absent is the legacy shape.
     */
    function plantOldDraft(edited: { editedSteps?: OnboardingStep[]; hasLocalEdits?: boolean }) {
      const empty = createEmptyOnboardingDraft()
      const draft = {
        ...empty,
        mobileVerified: true,
        currentStep: 4 as OnboardingStep,
        completedSteps: [1, 2, 3] as OnboardingStep[],
        business: { businessType: bakery, businessName: 'Test Store' },
        categories: [category(10, 7), category(20, 8), category(PENDING_CATEGORY, 8, true)],
        products: [product(31, 10), product(41, 20), product(PENDING_PRODUCT, PENDING_CATEGORY, true)],
        skus: [size('sku-4001', 31), size('draft-sku-41', 41), size('draft-sku-pending', PENDING_PRODUCT)],
        storefront: { ...empty.storefront, tagline: 'Unsaved tagline' },
      }
      // Written before drafts recorded saved values (version 4).
      localStorage.setItem(ONBOARDING_DRAFT_STORAGE_KEY, JSON.stringify({
        version: 4, revision: 3, updatedAt: '2026-11-01T10:00:00.000Z', ownerId: '91',
        furthestVisitedStep: 4, ...edited, draft: { ...toPersistedDraft(draft), version: 4 }, previewSnapshot: null,
      }))
      // Read the browser's draft as a fresh page load does.
      useOnboardingStore.setState({ persistenceInitialized: false })
    }

    it.each([
      ['edited steps', { editedSteps: [3, 4, 5, 6, 9] as OnboardingStep[] }],
      ['the legacy flag absent', {}],
      ['the legacy flag set', { hasLocalEdits: true }],
    ])('takes the saved type and keeps every unsaved pick, whatever type it names (%s)', async (_, edited) => {
      seedReadyAccount('Test City')
      plantOldDraft(edited)
      localStorage.setItem('md-vendor-onboarding-saved-type-v1', JSON.stringify({ 91: { confirmed: bakery } }))
      renderAccount('PENDING', 10)

      await currentStepIs(10)
      await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(6))
      const { draft } = useOnboardingStore.getState()
      expect(draft.business.businessType).toEqual(beverages)
      expect(draft.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
      expect(draft.categories.map(({ id }) => id)).toEqual([10, 20, PENDING_CATEGORY])
      expect(draft.products.map(({ id }) => id)).toEqual([31, 41, PENDING_PRODUCT])
      expect(draft.skus.map(({ id }) => id)).toEqual(['sku-4001', 'draft-sku-41', 'draft-sku-pending'])
      // The account's own category names no type.
      expect(draft.categories[0]!.businessTypeId).toBeNull()
      expect(draft.storefront.tagline).toBe('Unsaved tagline')
      expect(toast()).toBe('')
      expect(saveType()).not.toHaveBeenCalled()
      // The type record earlier versions kept in this browser is gone.
      expect(localStorage.getItem('md-vendor-onboarding-saved-type-v1')).toBeNull()
      // The merged draft is one the next page load can open.
      act(() => useOnboardingStore.getState().flushPersistence())
      const stored = parsePersistedEnvelope(JSON.parse(localStorage.getItem(ONBOARDING_DRAFT_STORAGE_KEY) ?? 'null'))
      expect(stored?.draft.business.businessType).toEqual(beverages)
    })
  })
})

// TEMP(onboarding-progress-reset): delete with `onboarding-progress-reset.ts`.
describe('an account position a business type save moved back', () => {
  const LOGO = 'https://images.example.test/logo.png'
  const BANNER = 'https://images.example.test/banner.png'
  const DELIVERY_ONLY = { ...READY_CHECKOUT, payments: [] }
  const currentStepIs = (step: number) => screen.findByRole('button', { name: new RegExp(`^Step ${step},.*You are here`) })
  const loaded = () => waitFor(() => expect(stepSpinner()).toBeNull())
  const progress = () => {
    const { draft, furthestVisitedStep } = useOnboardingStore.getState()
    return { open: draft.currentStep, completed: draft.completedSteps, furthest: furthestVisitedStep }
  }
  const before = (step: number) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((done) => done < step)
  const imageReads = () => vi.mocked(vendorImagesService.getImage).mock.calls.map(([, kind]) => kind)

  beforeEach(() => {
    // The reference cache is module-level; 48 other keys push an earlier test's lists out.
    for (let index = 0; index < 48; index++) writeReferenceCache(`test-filler:${index}`, EMPTY_PAGE, false)
  })

  /** What the account holds whatever its position says; by default everything but the images. */
  function accountHolds({ categories = true, products = true, skus = true, checkout = READY_CHECKOUT as typeof READY_CHECKOUT | typeof DELIVERY_ONLY | null } = {}) {
    vi.mocked(vendorOnboardingService.getVendorCategories).mockResolvedValue(categories ? SAVED_CATEGORIES : [])
    vi.mocked(vendorOnboardingService.getVendorProducts).mockResolvedValue(products ? SAVED_PRODUCTS : [])
    vi.mocked(vendorOnboardingService.getVendorSkus).mockResolvedValue(skus ? [savedSize] : [])
    vi.mocked(vendorOnboardingService.getCheckoutOptions).mockResolvedValue(checkout)
  }
  const contextAt = (nextStep: number) => mapVendorContext({
    data: {
      vendor_id: 91, vendor_status: 'ACTIVE', approval_status: 'PENDING', store_identifier: 'test-store', business_name: 'Test Store',
      onboarding: { status: 'IN_PROGRESS', next_step: nextStep },
      subscription: { limits: { max_categories: 3, max_products: 10, max_skus: 2 }, usage: { skus: 1 } },
    },
  })

  it.each([
    [4, { getVendorCategories: 1, getVendorProducts: 1, getVendorSkus: 1, getCheckoutOptions: 1 }],
    // Step 5 and Step 6 read their own products and units as they open.
    [5, { getVendorCategories: 1, getVendorProducts: 1, getVendorSkus: 1, getCheckoutOptions: 1, getMeasurements: 1 }],
    [6, { getVendorCategories: 1, getVendorProducts: 1, getVendorSkus: 1, getCheckoutOptions: 1, getMeasurements: 1 }],
    [7, { getCheckoutOptions: 1 }],
    [8, { getCheckoutOptions: 1 }],
  ])('opens Step 9 from position %i when everything is saved, with no read but those that decide it', async (position, reads) => {
    accountHolds()
    renderAccount('PENDING', position)

    await currentStepIs(9)
    await loaded()
    expect(progress()).toEqual({ open: 9, completed: before(9), furthest: 9 })
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1, ...reads })
  })

  it.each([
    ['categories', { products: false, skus: false, checkout: null }, 5],
    ['products', { skus: false, checkout: null }, 6],
    ['sizes', { checkout: null }, 7],
    ['delivery settings', { checkout: DELIVERY_ONLY }, 8],
    ['payments', {}, 9],
  ])('opens the step after the last saved one from position 4: %s', async (_last, holds, step) => {
    accountHolds(holds)
    renderAccount('PENDING', 4)

    await currentStepIs(step)
    await loaded()
    expect(progress()).toEqual({ open: step, completed: before(step), furthest: step })
  })

  it('is not pulled back by a product without a size', async () => {
    accountHolds()
    vi.mocked(vendorOnboardingService.getVendorProducts).mockResolvedValue([...SAVED_PRODUCTS,
      { vendorProductId: 901, platformProductId: 32, platformCategoryId: 10, name: 'Unpriced Juice', measurementId: 2 }])
    renderAccount('PENDING', 4)
    await currentStepIs(9)
  })

  it.each([
    [3, {}],
    [4, { getVendorCategories: 1 }],
    [5, { getVendorCategories: 1, getVendorProducts: 1, getMeasurements: 1 }],
    [6, { getVendorCategories: 1, getVendorProducts: 1, getVendorSkus: 1, getMeasurements: 1 }],
    [7, { getCheckoutOptions: 1 }],
    [8, { getCheckoutOptions: 1 }],
    [9, {}],
  ])('opens a correct position %i as before, with no extra read', async (position, reads) => {
    if (position === 8) vi.mocked(vendorOnboardingService.getCheckoutOptions).mockResolvedValue(DELIVERY_ONLY)
    renderAccount('PENDING', position)

    await currentStepIs(position)
    await loaded()
    await act(async () => {})
    expect(progress()).toEqual({ open: position, completed: before(position), furthest: position })
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1, ...reads })
    // Step 9 always reads its saved images.
    expect(imageReads()).toEqual(position === 9 ? ['logo', 'banner'] : [])
  })

  it('does not check a submitted store', async () => {
    renderAccount('PENDING')
    await currentStepIs(10)
    await loaded()
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1 })
  })

  it('judges by the account, not by unsaved local categories', async () => {
    const draft = createEmptyOnboardingDraft()
    useOnboardingStore.setState({
      draft: { ...draft, mobileVerified: true, currentStep: 4, completedSteps: [1, 2, 3] as OnboardingStep[],
        categories: [{ id: 20, name: 'Breads', businessTypeId: null, description: null, imageUrl: null, displayOrder: 1 }] },
      furthestVisitedStep: 4, draftOwnerId: '91', editedSteps: [4], fieldEdits: { categories: { at: 1, saved: [] } },
    })
    renderAccount('PENDING', 4)
    await currentStepIs(4)
    await loaded()
    expect(progress().open).toBe(4)
    expect(vendorOnboardingService.getVendorProducts).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().draft.categories.map(({ id }) => id)).toEqual([20])
  })

  it.each(['requested', 'already cached'])('never shows the landed step itself while the step is worked out (reads %s)', async (reads) => {
    accountHolds()
    if (reads === 'already cached') {
      await loadVendorContext('91', async () => contextAt(4))
      await loadOnboardingResource('91', 'profile', () => vendorOnboardingService.getVendorProfile('91'))
      await loadOnboardingResource('91', 'categories', () => vendorOnboardingService.getVendorCategories('91'))
      await loadOnboardingResource('91', 'products', () => vendorOnboardingService.getVendorProducts('91'))
      await loadOnboardingResource('91', 'skus', () => vendorOnboardingService.getVendorSkus('91'))
      await loadOnboardingResource('91', 'checkout', () => vendorOnboardingService.getCheckoutOptions('91'))
    } else {
      // Late enough that the landed step would otherwise open first.
      vi.mocked(vendorOnboardingService.getCheckoutOptions)
        .mockImplementation(() => new Promise((resolve) => window.setTimeout(() => resolve(READY_CHECKOUT), 30)))
    }
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(contextAt(4))
    const commits: string[] = []
    render(
      <Profiler id="wizard" onRender={() => {
        const open = document.querySelector('[aria-current="step"]')?.getAttribute('aria-label')?.match(/^Step (\d+)/)?.[1]
        if (open) commits.push(document.querySelector('[role="status"][aria-label="Loading this step"]') ? `loading ${open}` : `open ${open}`)
      }}>
        <MemoryRouter><OnboardingWizard /></MemoryRouter>
      </Profiler>,
    )
    await currentStepIs(9)
    await loaded()
    expect(commits).toContain('open 9')
    expect(commits.filter((commit) => commit.startsWith('open ') && commit !== 'open 9')).toEqual([])
    if (reads === 'already cached') expect(vendorOnboardingService.getCategories).not.toHaveBeenCalled()
  })

  it('keeps the loader up until the last deciding read lands', async () => {
    accountHolds()
    const checkout = deferred<typeof READY_CHECKOUT>()
    vi.mocked(vendorOnboardingService.getCheckoutOptions).mockReturnValue(checkout.promise)
    renderAccount('PENDING', 4)
    await currentStepIs(4)
    await waitFor(() => expect(vendorOnboardingService.getCheckoutOptions).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(stepSpinner()).toBeTruthy()
    expect(continueDisabled()).toBe(true)

    await act(async () => checkout.resolve(READY_CHECKOUT))
    await currentStepIs(9)
    await loaded()
  })

  it.each([
    [4, 'getVendorProducts'], [4, 'getVendorSkus'], [4, 'getCheckoutOptions'],
    [5, 'getVendorSkus'], [5, 'getCheckoutOptions'], [6, 'getCheckoutOptions'],
  ] as const)('stays usable on position %i when %s fails', async (position, read) => {
    accountHolds()
    vi.mocked(vendorOnboardingService[read]).mockRejectedValue(new Error('down'))
    renderAccount('PENDING', position)

    await currentStepIs(position)
    await waitFor(() => expect(vendorOnboardingService[read]).toHaveBeenCalledTimes(1))
    await loaded()
    await waitFor(() => expect(continueDisabled()).toBe(false))
    expect(screen.queryByText('Something went wrong')).toBeNull()
    expect(progress()).toEqual({ open: position, completed: before(position), furthest: position })
  })

  it('leaves the vendor on the step they opened meanwhile, unlocking the later ones and keeping their edit', async () => {
    accountHolds()
    const checkout = deferred<typeof READY_CHECKOUT>()
    vi.mocked(vendorOnboardingService.getCheckoutOptions).mockReturnValue(checkout.promise)
    renderAccount('PENDING', 6)
    await currentStepIs(6)
    await waitFor(() => expect(vendorOnboardingService.getCheckoutOptions).toHaveBeenCalledTimes(1))
    await goToStep(5)
    // Only the step being worked out waits.
    await loaded()
    const lemonade = { id: 32, name: 'Lemonade', description: null, imageUrl: null, measurementId: 2, measurementName: null, categoryId: 10 }
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, products: [...draft.products, lemonade] }), 5))

    await act(async () => checkout.resolve(READY_CHECKOUT))
    await waitFor(() => expect(progress().furthest).toBe(9))
    expect(progress()).toEqual({ open: 5, completed: before(9), furthest: 9 })
    expect(stepSpinner()).toBeNull()
    expect(useOnboardingStore.getState().draft.products.map(({ id }) => id)).toEqual([31, 32])
    expect(useOnboardingStore.getState().editedSteps).toContain(5)
    await goToStep(9)
  })

  it('keeps an edit made elsewhere when the vendor is back on the landed step as the check ends', async () => {
    accountHolds()
    const checkout = deferred<typeof READY_CHECKOUT>()
    vi.mocked(vendorOnboardingService.getCheckoutOptions).mockReturnValue(checkout.promise)
    renderAccount('PENDING', 6)
    await currentStepIs(6)
    await waitFor(() => expect(vendorOnboardingService.getCheckoutOptions).toHaveBeenCalledTimes(1))
    await goToStep(4)
    await loaded()
    const breads = { id: 20, name: 'Breads', businessTypeId: null, description: null, imageUrl: null, displayOrder: 1 }
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, categories: [...draft.categories, breads] }), 4))
    await goToStep(6)
    expect(stepSpinner()).toBeTruthy()

    await act(async () => checkout.resolve(READY_CHECKOUT))
    await currentStepIs(9)
    expect(useOnboardingStore.getState().draft.categories.map(({ id }) => id)).toEqual([10, 20])
    expect(useOnboardingStore.getState().editedSteps).toEqual([4])
  })

  it.each([
    [4, 'getVendorCategories'], [5, 'getVendorProducts'], [6, 'getVendorSkus'], [7, 'getCheckoutOptions'], [8, 'getCheckoutOptions'],
  ] as const)('works the step out from position %i once Try again reads what %s failed to', async (position, read) => {
    accountHolds()
    vi.mocked(vendorOnboardingService[read]).mockRejectedValueOnce(new Error('down'))
    renderAccount('PENDING', position)
    await screen.findByText('Something went wrong')
    expect(progress()).toEqual({ open: position, completed: before(position), furthest: position })

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await currentStepIs(9)
    await loaded()
    expect(screen.queryByText('Something went wrong')).toBeNull()
    expect(progress()).toEqual({ open: 9, completed: before(9), furthest: 9 })
    expect(vendorOnboardingService[read]).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['before the check ends', 9],
    // The save returns to the step the vendor left, with the later ones unlocked.
    ['after the check ends', 6],
  ])('undoes nothing when a save completes %s', async (order, opens) => {
    accountHolds()
    const checkout = deferred<typeof READY_CHECKOUT>()
    vi.mocked(vendorOnboardingService.getCheckoutOptions).mockReturnValue(checkout.promise)
    const write = deferred<undefined>()
    vi.spyOn(vendorOnboardingService, 'assignProducts').mockReturnValue(write.promise)
    renderAccount('PENDING', 6)
    await currentStepIs(6)
    await waitFor(() => expect(vendorOnboardingService.getCheckoutOptions).toHaveBeenCalledTimes(1))
    await goToStep(5)
    await loaded()
    const lemonade = { id: 32, name: 'Lemonade', description: null, imageUrl: null, measurementId: 2, measurementName: null, categoryId: 10 }
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, products: [...draft.products, lemonade] }), 5))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(vendorOnboardingService.assignProducts).toHaveBeenCalledTimes(1))

    if (order === 'before the check ends') {
      await act(async () => write.resolve(undefined))
      await currentStepIs(6)
      expect(stepSpinner()).toBeTruthy()
      await act(async () => checkout.resolve(READY_CHECKOUT))
    } else {
      await act(async () => checkout.resolve(READY_CHECKOUT))
      await waitFor(() => expect(progress()).toEqual({ open: 5, completed: before(9), furthest: 9 }))
      await act(async () => write.resolve(undefined))
    }

    await currentStepIs(opens)
    await loaded()
    expect(progress()).toEqual({ open: opens, completed: before(9), furthest: 9 })
    const state = useOnboardingStore.getState()
    expect(state.draft.products.map(({ id }) => id)).toEqual([31, 32])
    expect(state.savedBaselines[5]?.products.map(({ id }) => id)).toEqual([31, 32])
    expect(state.editedSteps).not.toContain(5)
    expect(vendorOnboardingService.assignProducts).toHaveBeenCalledTimes(1)
  })

  it('reopens a Step 10 vendor on Step 9 with their details and images, and sends them all again', async () => {
    accountHolds()
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) => kind === 'logo' ? LOGO : BANNER)
    const save = vi.spyOn(vendorOnboardingService, 'saveStorefront').mockResolvedValue(undefined)
    vi.mocked(vendorOnboardingService.getVendorProfile).mockResolvedValue({
      businessName: 'Test Store', businessType: 'Beverages', businessTypeId: 7, contactNumber: '+919876543210',
    })
    const draft = createEmptyOnboardingDraft()
    useOnboardingStore.setState({
      draft: { ...draft, mobileVerified: true, currentStep: 10, completedSteps: [1, 2, 3, 4, 5, 6, 7, 8, 9] as OnboardingStep[],
        storefront: { ...draft.storefront, tagline: 'Fresh daily', businessLocation: 'Test Market' } },
      furthestVisitedStep: 10, draftOwnerId: '91',
    })
    renderAccount('PENDING', 4)

    await currentStepIs(9)
    expect((await screen.findByAltText('Logo upload preview')).getAttribute('src')).toBe(LOGO)
    expect(screen.getByAltText('Banner upload preview').getAttribute('src')).toBe(BANNER)
    expect((screen.getByLabelText('Store name') as HTMLInputElement).value).toBe('Test Store')
    expect((screen.getByLabelText(/^Tagline/) as HTMLInputElement).value).toBe('Fresh daily')
    expect(save).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Review readiness' }))
    await currentStepIs(10)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('91', expect.objectContaining({
      storeName: 'Test Store', tagline: 'Fresh daily', businessLocation: 'Test Market', uploadedLogoUrl: LOGO, uploadedBannerUrl: BANNER,
    }))
  })

  // A delivery or payments save after the type change leaves the account at Step 9.
  it('shows and sends again the images of a vendor whose account came back to Step 9', async () => {
    accountHolds()
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) => kind === 'logo' ? LOGO : BANNER)
    const save = vi.spyOn(vendorOnboardingService, 'saveStorefront').mockResolvedValue(undefined)
    renderAccount('PENDING', 9)

    await currentStepIs(9)
    expect((await screen.findByAltText('Logo upload preview')).getAttribute('src')).toBe(LOGO)
    expect((await screen.findByAltText('Banner upload preview')).getAttribute('src')).toBe(BANNER)
    act(() => {
      useOnboardingStore.getState().updateDraft((draft) => ({
        ...draft, storefront: { ...draft.storefront, businessLocation: 'Test Market' },
      }), 9)
      useOnboardingStore.getState().updateRuntime({ orderWhatsapp: '9876543210' })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Review readiness' }))
    await currentStepIs(10)
    expect(save).toHaveBeenCalledWith('91', expect.objectContaining({ uploadedLogoUrl: LOGO, uploadedBannerUrl: BANNER }))
  })

  it('reads the saved images on Step 9 even after a failed check', async () => {
    accountHolds({ checkout: null })
    vi.mocked(vendorOnboardingService.getCheckoutOptions).mockRejectedValueOnce(new Error('down'))
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) => kind === 'logo' ? LOGO : BANNER)
    renderAccount('PENDING', 6)
    await currentStepIs(6)
    await loaded()
    await waitFor(() => expect(continueDisabled()).toBe(false))
    expect(imageReads()).toEqual([])

    act(() => useOnboardingStore.setState({ furthestVisitedStep: 9 }))
    await goToStep(9)
    expect((await screen.findByAltText('Logo upload preview')).getAttribute('src')).toBe(LOGO)
    expect(imageReads()).toEqual(['logo', 'banner'])
  })

  describe('read again during a visit', () => {
    const changeType = async (name: string, returnsTo: number) => {
      const saves = vi.mocked(vendorOnboardingService.saveBusinessType).mock.calls.length
      await goToStep(3)
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(`${name}$`) }))
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(vendorOnboardingService.saveBusinessType).toHaveBeenCalledTimes(saves + 1))
      await currentStepIs(returnsTo)
    }

    beforeEach(() => {
      vi.mocked(vendorOnboardingService.getBusinessTypes).mockResolvedValue({
        items: ['Beverages', 'Bakery', 'Grocery'].map((name, index) => ({ id: 7 + index, name, icon: null, displayOrder: index })),
        pageNumber: 0, pageSize: 9, totalPages: 1, totalElements: 3, lastPage: true,
      })
      // As the backend does: a type save moves the position back to Step 4.
      vi.mocked(vendorOnboardingService.saveBusinessType).mockImplementation(async () => {
        vi.mocked(vendorOnboardingService.getVendorContext).mockResolvedValue(contextAt(4))
      })
      vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) => kind === 'logo' ? LOGO : BANNER)
    })

    it('still reads the saved images on Step 9, and loses no progress', async () => {
      vi.mocked(vendorOnboardingService.getCheckoutOptions).mockResolvedValue(DELIVERY_ONLY)
      vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
      renderAccount('PENDING', 8)
      await currentStepIs(8)
      await loaded()
      await changeType('Bakery', 8)
      await changeType('Grocery', 8)
      expect(vendorOnboardingService.getVendorContext).toHaveBeenCalledTimes(3)
      expect(progress()).toEqual({ open: 8, completed: before(8), furthest: 8 })

      fireEvent.click(screen.getByRole('checkbox', { name: /cash on delivery/i }))
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
      await currentStepIs(9)
      expect((await screen.findByAltText('Logo upload preview')).getAttribute('src')).toBe(LOGO)
      expect(imageReads()).toEqual(['logo', 'banner'])
    })

    it('reads a failed image again on Step 10’s Try again instead of taking it for missing', async () => {
      accountHolds()
      vi.mocked(vendorOnboardingService.getCheckoutOptions).mockRejectedValueOnce(new Error('down'))
      vi.mocked(vendorImagesService.getImage).mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'))
      renderAccount('PENDING', 10)
      await screen.findByText('Something went wrong')
      await changeType('Bakery', 10)
      await changeType('Grocery', 10)
      expect(progress().furthest).toBe(10)

      fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
      await waitFor(() => expect(useOnboardingStore.getState().runtime).toMatchObject({ savedLogoUrl: LOGO, savedBannerUrl: BANNER }))
    })

    it('opens Step 9 with the saved images when setup is left and opened again after a type save', async () => {
      accountHolds()
      renderAccount('PENDING', 10)
      await currentStepIs(10)
      await loaded()
      await changeType('Bakery', 10)
      cleanup()
      invalidateOnboardingResources('91', ['logo', 'banner'])
      useOnboardingStore.setState((state) => ({ runtime: { ...state.runtime, logoUrl: null, savedLogoUrl: null, bannerUrl: null, savedBannerUrl: null } }))

      render(<MemoryRouter><OnboardingWizard /></MemoryRouter>)
      await currentStepIs(9)
      expect((await screen.findByAltText('Logo upload preview')).getAttribute('src')).toBe(LOGO)
      expect(screen.getByAltText('Banner upload preview').getAttribute('src')).toBe(BANNER)
    })
  })
})
