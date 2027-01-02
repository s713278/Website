// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { configureApiClient, mapVendorContext, vendorOnboardingService, type MeasurementCatalog } from '@/shared/api'
import { SAMPLE_MEASUREMENT_CATALOG } from '../../data/onboarding-measurement-sample'
import { writeReferenceCache } from '../../lib/onboarding-catalog-cache'
import { useOnboardingStore } from '../../store/onboarding-store'
import { createEmptyOnboardingDraft } from '../../data/onboarding-defaults'
import { ONBOARDING_CONFIG, type OnboardingStep } from '../../types/onboarding'
import { OnboardingWizard } from './OnboardingWizard'
import { deferred } from '@/test/deferred'
import {
  installWizardTestHooks,
  type OnboardingStoreState,
  savedSize,
  renderAccount,
  hideAndShowTab,
  liveRegion,
  shownCopies,
  goToStep,
  openSizes,
  expectSavedInPlace,
  fillNewSize,
  EMPTY_PAGE,
  stubReferencePages,
  accountReadCounts,
  READY_CHECKOUT,
  stepSpinner,
  continueDisabled,
} from './onboarding-wizard-test-harness'

installWizardTestHooks()

describe('onboarding account hydration and size permissions', () => {
  it.each(['APPROVED', 'ACTIVE'])('shows the Store & Share panels and dashboard link for %s approval', async (approvalStatus) => {
    renderAccount(approvalStatus)

    expect(await screen.findByRole('heading', { name: 'Put this on your counter' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Your shop link' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save QR image' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Go to dashboard' }).getAttribute('href')).toBe('/vendor')
  })

  it('keeps the QR panels and dashboard link out of the under-review step', async () => {
    renderAccount('PENDING')

    expect(await screen.findByRole('heading', { name: 'Under review' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Put this on your counter' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Go to dashboard' })).toBeNull()
  })

  it('opens active approved but unfinished setup at the backend step with editable controls', async () => {
    renderAccount('APPROVED', 7)
    expect(await screen.findByRole('button', { name: /Step 7,.*You are here/ })).toBeTruthy()
    expect(useOnboardingStore.getState().storeSubmission).toBeNull()
    const add = await openSizes()
    expect(add.matches(':disabled')).toBe(false)
  })

  it('keeps a completed pending vendor unable to create sizes', async () => {
    renderAccount('PENDING')
    const add = await openSizes()
    // The status row above the form; the summary bar names the same state at the foot.
    const status = screen.getByText('You can still add categories and products.').closest<HTMLElement>('[role="status"]')!
    expect(within(status).getByText('Under review')).toBeTruthy()
    expect(screen.getByText('Sizes and prices unlock after approval.')).toBeTruthy()
    expect(screen.queryByText('Your store is with us for review.')).toBeNull()
    expect(add.matches(':disabled')).toBe(true)
    const card = screen.getByRole('group', { name: 'Test Juice, 1 L size' })
    expect(screen.queryByLabelText('Quantity')).toBeNull()
    expect(within(card).getByRole('switch', { name: '1 L status: active' }).matches(':disabled')).toBe(true)
    expect(within(card).getByRole('button', { name: 'Remove 1 L' }).matches(':disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })
    expect(vendorOnboardingService.createSkus).not.toHaveBeenCalled()
  })

  it('renders approved saved sizes as editable rows with a working status switch', async () => {
    renderAccount('APPROVED')
    await openSizes()

    const card = screen.getByRole('group', { name: 'Test Juice, 1 L size' })
    expect((within(card).getByLabelText('Quantity') as HTMLInputElement).value).toBe('1')
    expect((within(card).getByLabelText('Unit') as HTMLSelectElement).value).toBe('L')
    expect((within(card).getByLabelText('MRP (₹)') as HTMLInputElement).value).toBe('100')
    expect((within(card).getByLabelText('Discounted price (₹)') as HTMLInputElement).value).toBe('90')

    const activeSwitch = within(card).getByRole('switch', { name: '1 L status: active' })
    expect(activeSwitch.matches(':disabled')).toBe(false)
    expect(within(card).getByRole('button', { name: 'Remove 1 L' }).matches(':disabled')).toBe(true)
  })

  it('saves an approved saved size quantity, unit and price edit in place', async () => {
    renderAccount('APPROVED')
    await openSizes()
    const card = screen.getByRole('group', { name: 'Test Juice, 1 L size' })
    fireEvent.change(within(card).getByLabelText('Quantity'), { target: { value: '500' } })
    fireEvent.change(within(card).getByLabelText('Unit'), { target: { value: 'ml' } })
    fireEvent.change(within(card).getByLabelText('MRP (₹)'), { target: { value: '60' } })
    fireEvent.change(within(card).getByLabelText('Discounted price (₹)'), { target: { value: '55' } })
    const productReads = vi.mocked(vendorOnboardingService.getVendorProducts).mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await expectSavedInPlace()
    // Step 6 already read the products, so the save maps them without reading again.
    expect(vendorOnboardingService.getVendorProducts).toHaveBeenCalledTimes(productReads)
    expect(vendorOnboardingService.updateSku).toHaveBeenCalledWith('91', 4001, { quantity: 500, unit: 'ml', active: true })
    expect(vendorOnboardingService.updateSkuPrice).toHaveBeenCalledWith(4001, 8001, { listPrice: 60, salePrice: 55 })
    expect(vendorOnboardingService.createSkus).not.toHaveBeenCalled()
    expect(vendorOnboardingService.deleteSku).not.toHaveBeenCalled()
  })

  it('keeps an approved store on Step 6 after a save, with no next-step read', async () => {
    renderAccount('APPROVED')
    await openSizes()
    fireEvent.change(within(screen.getByRole('group', { name: 'Test Juice, 1 L size' })).getByLabelText('MRP (₹)'), { target: { value: '110' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await expectSavedInPlace()
    expect(vendorOnboardingService.updateSkuPrice).toHaveBeenCalledWith(4001, 8001, { listPrice: 110, salePrice: 90 })
    expect(screen.getByRole('button', { name: /Step 6,.*You are here/ })).toBeTruthy()
    expect(vendorOnboardingService.getCheckoutOptions).not.toHaveBeenCalled()
    const state = useOnboardingStore.getState()
    expect(state.editedSteps).not.toContain(6)
    expect(state.draft.completedSteps).toContain(6)
  })

  it('stays on Step 6 and writes nothing when an approved store saves unchanged sizes', async () => {
    renderAccount('APPROVED')
    await openSizes()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await expectSavedInPlace()
    for (const write of ['createSkus', 'updateSku', 'updateSkuStatus', 'updateSkuPrice', 'deleteSku'] as const) {
      expect(vendorOnboardingService[write]).not.toHaveBeenCalled()
    }
    expect(vendorOnboardingService.getCheckoutOptions).not.toHaveBeenCalled()
  })

  it('removes the saved confirmation once the vendor edits Step 6 again', async () => {
    renderAccount('APPROVED')
    await openSizes()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await expectSavedInPlace()

    fireEvent.change(within(screen.getByRole('group', { name: 'Test Juice, 1 L size' })).getByLabelText('MRP (₹)'), { target: { value: '120' } })

    expect(document.querySelector('[data-slot="toast"]:not([data-ending-style])')?.textContent ?? '').not.toContain('Changes saved.')
  })

  it('keeps the vendor on Step 6 and displays a rejected saved size edit', async () => {
    renderAccount('APPROVED')
    await openSizes()
    fireEvent.change(within(screen.getByRole('group', { name: 'Test Juice, 1 L size' })).getByLabelText('Quantity'), { target: { value: '2' } })
    vi.mocked(vendorOnboardingService.updateSku).mockRejectedValue(new Error('Please check the input request and try again.'))

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(document.getElementById('skus-error')?.textContent).toBe('Please check the input request and try again.'))
    expect(vendorOnboardingService.createSkus).not.toHaveBeenCalled()
    expect(vendorOnboardingService.deleteSku).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().draft.currentStep).toBe(6)
  })

  it('saves an approved saved size switched off with a status-only update', async () => {
    vi.mocked(vendorOnboardingService.getVendorSkus).mockResolvedValue([savedSize, {
      ...savedSize, skuId: 4002, priceId: 8002, size: '2 L', quantity: 2,
    }])
    renderAccount('APPROVED')
    await openSizes()
    fireEvent.click(within(screen.getByRole('group', { name: 'Test Juice, 1 L size' })).getByRole('switch', { name: '1 L status: active' }))

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await expectSavedInPlace()
    expect(vendorOnboardingService.updateSkuStatus).toHaveBeenCalledWith('91', 4001, false)
    expect(vendorOnboardingService.updateSku).not.toHaveBeenCalled()
    expect(vendorOnboardingService.createSkus).not.toHaveBeenCalled()
    expect(vendorOnboardingService.deleteSku).not.toHaveBeenCalled()
  })

  it('deletes an approved saved size the vendor removed, and sends nothing else', async () => {
    const second = { ...savedSize, skuId: 4002, priceId: 8002, size: '2 L', quantity: 2 }
    vi.mocked(vendorOnboardingService.getVendorSkus).mockResolvedValue([savedSize, second])
    renderAccount('APPROVED')
    await openSizes()
    vi.mocked(vendorOnboardingService.deleteSku).mockImplementation(async () => {
      vi.mocked(vendorOnboardingService.getVendorSkus).mockResolvedValue([savedSize])
    })
    fireEvent.click(within(screen.getByRole('group', { name: 'Test Juice, 2 L size' })).getByRole('button', { name: 'Remove 2 L' }))

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await expectSavedInPlace()
    expect(vendorOnboardingService.deleteSku).toHaveBeenCalledOnce()
    expect(vendorOnboardingService.deleteSku).toHaveBeenCalledWith('91', 4002)
    expect(vendorOnboardingService.createSkus).not.toHaveBeenCalled()
    expect(vendorOnboardingService.updateSku).not.toHaveBeenCalled()
    expect(vendorOnboardingService.updateSkuStatus).not.toHaveBeenCalled()
    expect(vendorOnboardingService.updateSkuPrice).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().accountCatalog.skuIds).toEqual([4001])
  })

  it('keeps an approved product from switching off its only size', async () => {
    renderAccount('APPROVED')
    await openSizes()
    fireEvent.click(within(screen.getByRole('group', { name: 'Test Juice, 1 L size' })).getByRole('switch', { name: '1 L status: active' }))

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(document.body.textContent).toContain('Turn on at least one size for Test Juice.'))
    expect(vendorOnboardingService.updateSkuStatus).not.toHaveBeenCalled()
  })

  it('keeps inactive approved sizes visibly muted without enabling removal', async () => {
    vi.mocked(vendorOnboardingService.getVendorSkus).mockResolvedValue([{
      ...savedSize,
      isActive: false,
    }])
    renderAccount('APPROVED')
    await openSizes()

    const card = screen.getByRole('group', { name: 'Test Juice, 1 L size' })
    const activeSwitch = within(card).getByRole('switch', { name: '1 L status: inactive' })
    const removeButton = within(card).getByRole('button', { name: 'Remove 1 L' })
    expect(activeSwitch.getAttribute('aria-checked')).toBe('false')
    expect(activeSwitch.className).toContain('bg-[color-mix(in_srgb,var(--ob-ink-soft)_75%,var(--ob-sheet))]')
    expect(removeButton.className).toContain('text-[var(--ob-ink-soft)]')
    expect(removeButton.className).not.toContain('destructive')
    expect(removeButton.matches(':disabled')).toBe(true)
  })

  it('uses the compact switch and remove action for newly added editable sizes', async () => {
    renderAccount('APPROVED')
    const add = await openSizes()
    fireEvent.click(add)
    fillNewSize()

    const card = screen.getByRole('group', { name: 'Test Juice, 2 L size, not saved' })
    const activeSwitch = within(card).getByRole('switch', { name: '2 L status: active' })
    const removeButton = within(card).getByRole('button', { name: 'Remove 2 L' })
    expect(activeSwitch.matches(':disabled')).toBe(false)
    expect(activeSwitch.className).toContain('h-7 w-12')
    expect(removeButton.matches(':disabled')).toBe(false)
    expect(removeButton.className).toContain('size-9')
    expect(removeButton.className).not.toContain('pointer-events-none')
    // No fill at rest; only the hover wash.
    expect(removeButton.className.split(/\s+/).filter((name) => name.startsWith('bg-'))).toEqual([])

    fireEvent.click(activeSwitch)
    expect(activeSwitch.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(removeButton)
    // Removal is immediate: no confirmation dialog stands between the click and the row going.
    expect(screen.queryByRole('group', { name: 'Test Juice, 2 L size, not saved' })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByText('Remove this size?')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove size' })).toBeNull()
  })

  it('counts backend usage omitted from the size list against the plan limit', async () => {
    renderAccount('APPROVED', 11, 2, 2)
    const add = await openSizes()
    const status = screen.getByText('You can add to your catalog, edit sizes and update store details.').closest<HTMLElement>('[role="status"]')!
    expect(within(status).getByText('Approved')).toBeTruthy()
    expect(add.matches(':disabled')).toBe(true)
  })

  it('saves an approved size addition, leaves the saved size untouched and enforces the plan limit', async () => {
    renderAccount('APPROVED')
    const add = await openSizes()
    expect(add.matches(':disabled')).toBe(false)
    expect(within(screen.getByRole('group', { name: 'Test Juice, 1 L size' })).getByRole('button', { name: 'Remove 1 L' }).matches(':disabled')).toBe(true)
    fireEvent.click(add)
    fillNewSize()
    expect(add.matches(':disabled')).toBe(true)
    vi.mocked(vendorOnboardingService.createSkus).mockImplementation(async () => {
      vi.mocked(vendorOnboardingService.getVendorSkus).mockResolvedValue([
        savedSize,
        { ...savedSize, skuId: 4002, priceId: 8002, size: '2 L', quantity: 2, listPrice: 180, salePrice: 160 },
      ])
    })

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await expectSavedInPlace()
    expect(vendorOnboardingService.createSkus).toHaveBeenCalledOnce()
    expect(vendorOnboardingService.createSkus).toHaveBeenCalledWith('91', expect.objectContaining({
      sizes: [{ quantity: 2, unit: 'L', measurementType: 'VOLUME', listPrice: 180, salePrice: 160 }],
    }), 900)
    expect(vendorOnboardingService.updateSku).not.toHaveBeenCalled()
    expect(vendorOnboardingService.updateSkuPrice).not.toHaveBeenCalled()
    expect(vendorOnboardingService.deleteSku).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().accountCatalog.skuIds).toEqual([4001, 4002])
  })

  it('keeps the vendor on Step 6 and displays a failed size save', async () => {
    renderAccount('APPROVED')
    fireEvent.click(await openSizes())
    fillNewSize()
    vi.mocked(vendorOnboardingService.createSkus).mockRejectedValue(new Error('Could not create size'))

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    // The failure is shown inline on Step 6, once, and never in a wizard-level summary.
    await waitFor(() => expect(document.getElementById('skus-error')?.textContent).toBe('Could not create size'))
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('skus')))
    expect(document.getElementById('skus')?.getAttribute('tabindex')).toBe('-1')
    // Field-specific, so inline only: no toast repeats it.
    expect(liveRegion().textContent).toBe('')
    expect(shownCopies('Could not create size')).toHaveLength(1)
    expect(screen.queryByText(/Please fix/)).toBeNull()
    expect(useOnboardingStore.getState().draft.currentStep).toBe(6)
  })
})

describe('account copy per step around unsaved edits', () => {
  const localProduct = {
    id: 77, name: 'Local Juice', description: null, imageUrl: null,
    measurementId: null, measurementName: null, categoryId: 10,
  }

  function seedEdited(editedSteps: OnboardingStep[], fieldEdits: OnboardingStoreState['fieldEdits'] = {}) {
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        mobileVerified: true,
        currentStep: 5,
        completedSteps: [1, 2, 3, 4] as OnboardingStep[],
        products: [localProduct],
      },
      furthestVisitedStep: 5,
      draftOwnerId: '91',
      editedSteps,
      fieldEdits,
    })
  }

  it('takes the account copy for unedited steps, merges the edited one, and opens the account’s step', async () => {
    // The product was added when the account held none.
    seedEdited([5], { products: { at: 1, saved: [] } })
    renderAccount('PENDING', 7)

    // Saved progress is the account's: the unsaved Step 5 edit does not hold the vendor there.
    await screen.findByRole('button', { name: /^Step 7,.*You are here/ })
    expect(useOnboardingStore.getState().furthestVisitedStep).toBe(7)
    await goToStep(6)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toEqual([3, 4, 5, 6, 7, 8]))
    const state = useOnboardingStore.getState()
    expect(state.draft.categories.map((category) => category.id)).toEqual([10])
    expect(state.draft.business.businessType?.id).toBe(7)
    // The unsaved addition stays, and so does the product the account has saved since.
    expect(state.draft.products.map((product) => product.id)).toEqual([localProduct.id, 31])
    expect(state.draft.products[0]).toEqual(localProduct)
    // Step 6 builds only from saved products, so the unsaved local product gets no size.
    expect(state.draft.skus.some((sku) => sku.productId === localProduct.id)).toBe(false)
    expect(state.editedSteps).toEqual([5])
    expect(state.recoveryMessage ?? '').not.toMatch(/Picked up/)
  })

  it('rebuilds the whole draft from the account when nothing is edited', async () => {
    seedEdited([])
    renderAccount('PENDING', 7)

    await waitFor(() => expect(useOnboardingStore.getState().draft.currentStep).toBe(7))
    await goToStep(6)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(6))
    const state = useOnboardingStore.getState()
    expect(state.draft.categories.map((category) => category.id)).toEqual([10])
    expect(state.draft.products.map((product) => product.id)).toEqual([31])
    expect(state.draft.skus.map((sku) => sku.id)).toEqual(['sku-4001'])
    expect(state.furthestVisitedStep).toBe(7)
    expect(state.recoveryMessage).toMatch(/Picked up/)
  })

  it('lets the account win every step once the store is submitted', async () => {
    stubReferencePages()
    seedEdited([5])
    renderAccount('PENDING')

    await waitFor(() => expect(useOnboardingStore.getState().draft.currentStep).toBe(10))
    expect(useOnboardingStore.getState().editedSteps).toEqual([])
    act(() => useOnboardingStore.getState().goToStep(5))
    await waitFor(() => expect(useOnboardingStore.getState().draft.products.map((product) => product.id)).toEqual([31]))
  })

  it('leaves a step whose read failed alone and unloaded', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorSkus').mockRejectedValue(new Error('down'))
    stubReferencePages()
    seedEdited([5])
    renderAccount('PENDING', 6)

    expect(await screen.findByText('Something went wrong')).toBeTruthy()
    expect(useOnboardingStore.getState().loadedSteps).toEqual([3, 4, 5])
    expect(useOnboardingStore.getState().draft.skus).toEqual([])
  })
})

describe('payment methods setup does not offer', () => {
  it('takes the account’s bank details for a Step 8 that is still unsaved', async () => {
    const payments = [
      { type: 'PRE_PAID', enabled: false, isDefault: false },
      { type: 'CASH_ON_DELIVERY', enabled: true, isDefault: false },
      { type: 'ONLINE', enabled: true, isDefault: true },
    ]
    stubReferencePages()
    vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockResolvedValue({
      ...READY_CHECKOUT,
      payments: [
        { type: 'CASH_ON_DELIVERY', isDefault: false, details: {} },
        { type: 'ONLINE', isDefault: true, details: { account_number: '000111222333', ifsc_code: 'TEST0000001' } },
      ],
    })
    // UPI switched on here and not saved yet.
    const local = payments.map((payment) => payment.type === 'PRE_PAID' ? { ...payment, enabled: true } : payment)
    useOnboardingStore.setState({
      draft: { ...createEmptyOnboardingDraft(), mobileVerified: true, payments: local },
      draftOwnerId: '91',
      editedSteps: [8],
      fieldEdits: { payments: { at: 1, saved: payments } },
    })
    renderAccount('PENDING', 8)

    await waitFor(() => expect(useOnboardingStore.getState().runtime.paymentDetails.bankAccountNumber).toBe('000111222333'))
    expect(useOnboardingStore.getState().runtime.paymentDetails.bankIfscCode).toBe('TEST0000001')
    expect(useOnboardingStore.getState().draft.payments).toEqual(local)
    expect(screen.queryByText('000111222333')).toBeNull()
  })
})

describe('saved progress belongs to the account', () => {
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

  beforeEach(() => {
    stubReferencePages()
    vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockResolvedValue(SAVED_CHECKOUT)
  })

  it('opens the account’s step on reload even with an unsaved earlier edit, keeping the edit', async () => {
    // A store detail, recorded with the saved value it started from (store details are
    // unreadable before approval, so that record is what keeps it pending).
    const storefront = { ...createEmptyOnboardingDraft().storefront, tagline: 'Unsaved tagline' }
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        mobileVerified: true,
        currentStep: 3,
        completedSteps: [1, 2] as OnboardingStep[],
        storefront,
      },
      furthestVisitedStep: 3,
      draftOwnerId: '91',
      editedSteps: [9],
      fieldEdits: { 'storefront.tagline': { at: 1, saved: '' } },
    })
    renderAccount('PENDING', 10)

    await currentStepIs(10)
    const state = useOnboardingStore.getState()
    expect(state.furthestVisitedStep).toBe(10)
    expect(state.draft.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(state.draft.storefront.tagline).toBe('Unsaved tagline')
    expect(state.editedSteps).toEqual([9])
    // Submission waits on Step 9: its specific readiness items stand in for the generic line.
    expect(await screen.findByText('Enter a business location.')).toBeTruthy()
    expect(screen.queryByText('Save or undo your changes to store details.')).toBeNull()
  })

  it('leaves later steps reachable after an earlier edit is reverted, writing nothing', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    renderAccount('PENDING', 9)
    await currentStepIs(9)

    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await currentStepIs(7)
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    expect(useOnboardingStore.getState().editedSteps).toEqual([7])
    fireEvent.change(deliveryCharge(), { target: { value: '30' } })
    expect(useOnboardingStore.getState().editedSteps).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: /^Step 9,/ }))
    await currentStepIs(9)
    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await currentStepIs(7)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(8)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await currentStepIs(9)
    expect(save).not.toHaveBeenCalled()
  })

  it('saves an edit to an earlier step and returns to where the vendor came from', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    renderAccount('PENDING', 9)
    await currentStepIs(9)

    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await currentStepIs(7)
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(9)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]![1].shipping.charge).toBe(45)
    expect(useOnboardingStore.getState().editedSteps).toEqual([])
    expect(screen.getByRole('button', { name: 'Review readiness' })).toBeTruthy()
  })

  it('saves Step 7 with Step 8’s saved values, leaving Step 8’s edit unsaved and unsent', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    renderAccount('PENDING', 9)
    await currentStepIs(9)

    fireEvent.click(screen.getByRole('button', { name: /^Step 8,/ }))
    await currentStepIs(8)
    fireEvent.click(screen.getByRole('checkbox', { name: /cash on delivery/i }))
    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await currentStepIs(7)
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(9)
    expect(save).toHaveBeenCalledTimes(1)
    const [, delivery, payments] = save.mock.calls[0]!
    expect(delivery.shipping.charge).toBe(45)
    expect(payments.options.find((option) => option.type === 'CASH_ON_DELIVERY')).toMatchObject({ enabled: true, isDefault: true })
    // Still unsaved: it stays in the draft, and still counts as an edit.
    const state = useOnboardingStore.getState()
    expect(state.draft.payments.find((option) => option.type === 'CASH_ON_DELIVERY')?.enabled).toBe(false)
    expect(state.editedSteps).toEqual([8])
  })

  it('reads the saved checkout first when Step 8’s saved values are unknown', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    renderAccount('PENDING', 9)
    await currentStepIs(9)
    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await currentStepIs(7)
    const reads = vi.mocked(vendorOnboardingService.getCheckoutOptions).mock.calls.length
    act(() => useOnboardingStore.getState().recordSavedBaselines({ 8: undefined }))

    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(9)
    expect(vendorOnboardingService.getCheckoutOptions).toHaveBeenCalledTimes(reads + 1)
    expect(save.mock.calls[0]![2].options.find((option) => option.type === 'CASH_ON_DELIVERY')).toMatchObject({ enabled: true })
  })

  it('follows the same rules in demo mode, with no account reads or writes', async () => {
    vi.stubEnv('VITE_USE_API', 'false')
    configureApiClient({ useApi: false })
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    const context = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockRejectedValue(new Error('no reads in demo'))
    useOnboardingStore.setState({
      draft: {
        ...createEmptyOnboardingDraft(),
        mobileVerified: true,
        currentStep: 9,
        completedSteps: [1, 2, 3, 4, 5, 6, 7, 8] as OnboardingStep[],
      },
      furthestVisitedStep: 9,
      draftOwnerId: '91',
    })
    render(<MemoryRouter><OnboardingWizard /></MemoryRouter>)
    await currentStepIs(9)

    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await currentStepIs(7)
    fireEvent.change(deliveryCharge(), { target: { value: '45' } })
    expect(useOnboardingStore.getState().furthestVisitedStep).toBe(9)
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await currentStepIs(9)
    expect(useOnboardingStore.getState().editedSteps).toEqual([])
    expect(save).not.toHaveBeenCalled()
    expect(context).not.toHaveBeenCalled()
  })
})

describe('measurement catalog reads', () => {
  const emptyPage = { items: [], pageNumber: 0, pageSize: 12, totalPages: 0, totalElements: 0, lastPage: true }

  // StrictMode as well: development double-runs the loading effect, which must still share one read.
  it.each([false, true])('makes none on Steps 3-4 and one on reaching Step 5, kept for the session (StrictMode: %s)', async (strict) => {
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue(emptyPage)
    const productList = vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue(emptyPage)
    let answer!: (catalog: MeasurementCatalog) => void
    const getMeasurements = vi.spyOn(vendorOnboardingService, 'getMeasurements')
      .mockReturnValue(new Promise((resolve) => { answer = resolve }))
    renderAccount('PENDING', 4, 2, 1, strict)

    await screen.findByRole('button', { name: /Step 4,.*You are here/ })
    expect(getMeasurements).not.toHaveBeenCalled()

    // The vendor has saved a category on Step 4 and moves on.
    act(() => {
      useOnboardingStore.getState().setAccountCatalog({ categoryIds: [10] })
      useOnboardingStore.setState((state) => ({
        furthestVisitedStep: 5,
        draft: { ...state.draft, categories: [{ id: 10, name: 'Juices', businessTypeId: null, description: null, imageUrl: null, displayOrder: null }] },
      }))
      useOnboardingStore.getState().goToStep(5)
    })
    expect(await screen.findByRole('status', { name: 'Loading this step' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Continue' }).matches(':disabled')).toBe(true)
    // Step 5 stays unmounted until the catalog lands, so its own list is not started early,
    // torn down and sent again.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(productList).not.toHaveBeenCalled()

    await act(async () => answer(SAMPLE_MEASUREMENT_CATALOG))
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading this step' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Continue' }).matches(':disabled')).toBe(false)
    expect(useOnboardingStore.getState().productMeasurementCatalog).toBe(SAMPLE_MEASUREMENT_CATALOG)
    // At most once: the list cache is module-level, so a test that ran earlier may have filled it.
    await waitFor(() => expect(screen.getByRole('button', { name: /Step 5,.*You are here/ })).toBeTruthy())
    expect(productList.mock.calls.length).toBeLessThanOrEqual(1)

    act(() => useOnboardingStore.getState().goToStep(4))
    act(() => useOnboardingStore.getState().goToStep(5))
    await screen.findByRole('button', { name: /Step 5,.*You are here/ })
    expect(getMeasurements).toHaveBeenCalledTimes(1)
  })
})

describe('per-step account reads', () => {
  it('lands on Step 7 reading only the context, the profile and checkout, and reads Step 4 on opening it', async () => {
    stubReferencePages()
    const checkout = deferred<null>()
    vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockReturnValue(checkout.promise)
    renderAccount('APPROVED', 7)

    await screen.findByRole('button', { name: /Step 7,.*You are here/ })
    expect(stepSpinner()).toBeTruthy()
    expect(continueDisabled()).toBe(true)

    await act(async () => checkout.resolve(null))
    await waitFor(() => expect(stepSpinner()).toBeNull())
    expect(continueDisabled()).toBe(false)
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1, getCheckoutOptions: 1 })

    act(() => useOnboardingStore.getState().goToStep(4))
    await waitFor(() => expect(stepSpinner()).toBeNull())
    expect(accountReadCounts()).toEqual({
      getVendorContext: 1, getVendorProfile: 1, getCheckoutOptions: 1, getVendorCategories: 1,
    })
  })

  describe('Step 4’s first category list', () => {
    /** The step's own controls; the live preview repeats the category names as filters. */
    const form = () => within(document.getElementById('onboarding-form-panel')!)

    const category = (id: number, name: string) => ({ id, businessTypeId: 7, name, description: null, icon: null, imageUrl: null, displayOrder: id })
    const listed = { ...EMPTY_PAGE, pageSize: ONBOARDING_CONFIG.categoryReadSize, totalPages: 1, totalElements: 1, items: [category(11, 'Smoothies')] }

    beforeEach(() => {
      // The reference cache is module-level; 48 other keys push an earlier test's categories out.
      for (let index = 0; index < 48; index++) writeReferenceCache(`test-filler:${index}`, EMPTY_PAGE, false)
    })

    it('reads the saved categories and the first list page at once, showing one spinner until both land', async () => {
      const saved = deferred<Awaited<ReturnType<typeof vendorOnboardingService.getVendorCategories>>>()
      const getVendorCategories = vi.spyOn(vendorOnboardingService, 'getVendorCategories').mockReturnValue(saved.promise)
      const list = deferred<Awaited<ReturnType<typeof vendorOnboardingService.getCategories>>>()
      const getCategories = vi.spyOn(vendorOnboardingService, 'getCategories').mockReturnValue(list.promise)
      renderAccount('PENDING', 5)

      await goToStep(4)
      expect(stepSpinner()).toBeTruthy()
      // The list's read starts while the saved categories are still being read.
      await waitFor(() => expect(getCategories).toHaveBeenCalledTimes(1))
      expect(getVendorCategories).toHaveBeenCalledTimes(1)
      expect(getCategories.mock.calls[0][0]).toMatchObject({ pageNumber: 0, pageSize: ONBOARDING_CONFIG.categoryReadSize })
      expect(getCategories.mock.calls[0][0]).not.toHaveProperty('business_type_id')

      await act(async () => saved.resolve([{ vendorCategoryId: 500, platformCategoryId: 10, name: 'Juices', imageUrl: null }]))
      expect(stepSpinner()).toBeTruthy()
      expect(screen.queryByLabelText('Search category')).toBeNull()
      expect(document.querySelector('[data-slot="skeleton"]')).toBeNull()

      await act(async () => list.resolve(listed))
      expect(await form().findByRole('button', { name: /Juices/ })).toBeTruthy()
      expect(form().getByRole('button', { name: /Smoothies/ })).toBeTruthy()
      expect(stepSpinner()).toBeNull()
      expect(screen.queryByRole('status', { name: 'Loading categories' })).toBeNull()
      expect(screen.getByLabelText('Search category')).toBeTruthy()
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
      expect(getCategories).toHaveBeenCalledTimes(1)
    })

    it('opens the step when the list’s read fails, the step reading it once more and showing only the error until Try again', async () => {
      const getCategories = vi.spyOn(vendorOnboardingService, 'getCategories')
        .mockRejectedValueOnce(new Error('Categories are down'))
        .mockRejectedValueOnce(new Error('Categories are down'))
        .mockResolvedValueOnce(listed)
      renderAccount('PENDING', 5)
      await goToStep(4)

      expect(await screen.findByText('Something went wrong')).toBeTruthy()
      expect(screen.queryByText('Categories are down')).toBeNull()
      expect(stepSpinner()).toBeNull()
      expect(continueDisabled('Continue')).toBe(false)
      expect(form().queryByRole('button', { name: /Smoothies/ })).toBeNull()
      // The step's read failed and cached nothing, so the step read the page itself.
      expect(getCategories).toHaveBeenCalledTimes(2)

      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      expect(await form().findByRole('button', { name: /Smoothies/ })).toBeTruthy()
      expect(form().getByRole('button', { name: /Juices/ })).toBeTruthy()
      expect(screen.queryByText('Something went wrong')).toBeNull()
      expect(getCategories).toHaveBeenCalledTimes(3)
    })
  })

  describe('Step 3’s business types', () => {
    const type = (id: number) => ({ id, name: `Type ${id}`, icon: null, displayOrder: id })

    beforeEach(() => {
      // The reference cache is module-level; 48 other keys push an earlier test's types out.
      for (let index = 0; index < 48; index++) writeReferenceCache(`test-filler:${index}`, EMPTY_PAGE, false)
    })

    it('reads only the profile on Step 3; the picker reads its own first page of nine', async () => {
      const profile = deferred<Awaited<ReturnType<typeof vendorOnboardingService.getVendorProfile>>>()
      vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockReturnValue(profile.promise)
      const getBusinessTypes = vi.spyOn(vendorOnboardingService, 'getBusinessTypes')
        .mockResolvedValueOnce({
          items: Array.from({ length: 9 }, (_, index) => type(index + 1)),
          pageNumber: 0, pageSize: 9, totalPages: 2, totalElements: 12, lastPage: false,
        })
        .mockResolvedValueOnce({ items: [type(10), type(11), type(12)], pageNumber: 1, pageSize: 9, totalPages: 2, totalElements: 12, lastPage: true })
        .mockResolvedValueOnce({ items: [type(5)], pageNumber: 0, pageSize: 9, totalPages: 1, totalElements: 1, lastPage: true })
      renderAccount('PENDING', 3)

      await screen.findByRole('button', { name: /Step 3,.*You are here/ })
      await waitFor(() => expect(vendorOnboardingService.getVendorProfile).toHaveBeenCalledTimes(1))
      expect(stepSpinner()).toBeTruthy()

      await act(async () => profile.resolve({
        businessName: 'Test Store', businessType: 'Others', businessTypeId: 30, contactNumber: '',
      }))
      expect(await screen.findByRole('button', { name: /Type 9$/ })).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Type 10$/ })).toBeNull()
      expect(stepSpinner()).toBeNull()
      expect(getBusinessTypes).toHaveBeenCalledTimes(1)
      expect(getBusinessTypes.mock.calls[0][0]).toEqual({ pageNumber: 0, pageSize: 9, sortBy: 'id', sortOrder: 'ASC' })

      // Show more reads the step's own page 1 of nine.
      fireEvent.click(screen.getByRole('button', { name: 'Show more business types' }))
      expect(await screen.findByRole('button', { name: /Type 12$/ })).toBeTruthy()
      expect(getBusinessTypes.mock.calls[1][0]).toMatchObject({ pageNumber: 1, pageSize: 9 })

      fireEvent.change(screen.getByLabelText('Search business type'), { target: { value: 'type 5' } })
      fireEvent.submit(screen.getByRole('search'))
      await waitFor(() => expect(getBusinessTypes).toHaveBeenCalledTimes(3))
      expect(getBusinessTypes.mock.calls[2][0]).toMatchObject({ keyword: 'type 5', pageNumber: 0, pageSize: 9 })
      expect(await screen.findByRole('button', { name: /Type 5$/ })).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Type 12$/ })).toBeNull()
      expect(getBusinessTypes.mock.calls.some(([params]) => params?.pageSize === 100)).toBe(false)
    })
  })

  describe('Step 5’s default panel', () => {
    const reference = (id: number, name: string) => ({
      id, name, description: null, icon: null, imageUrl: null, measurementId: null, measurementName: 'COUNT',
    })
    const listed = { ...EMPTY_PAGE, totalPages: 1, totalElements: 1, items: [reference(32, 'Apple Juice')] }
    const panel = () => within(document.getElementById('category-products-10')!)

    beforeEach(() => {
      // The reference cache is module-level; 48 other keys push an earlier test's products out.
      for (let index = 0; index < 48; index++) writeReferenceCache(`test-filler:${index}`, EMPTY_PAGE, false)
    })

    it('reads the saved products and the panel’s first page at once, then paints both together', async () => {
      const saved = deferred<Awaited<ReturnType<typeof vendorOnboardingService.getVendorProducts>>>()
      const getVendorProducts = vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockReturnValue(saved.promise)
      const list = deferred<Awaited<ReturnType<typeof vendorOnboardingService.getProductsByCategory>>>()
      const getProducts = vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockReturnValue(list.promise)
      renderAccount('PENDING', 6)

      await goToStep(5)
      expect(stepSpinner()).toBeTruthy()
      // The panel's read starts while the saved products are still being read.
      await waitFor(() => expect(getProducts).toHaveBeenCalledTimes(1))
      expect(getVendorProducts).toHaveBeenCalledTimes(1)
      expect(getProducts.mock.calls[0][0]).toBe(10)

      await act(async () => saved.resolve([
        { vendorProductId: 900, platformProductId: 31, platformCategoryId: 10, name: 'Test Juice', measurementId: 2 },
      ]))
      expect(stepSpinner()).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Test Juice/ })).toBeNull()

      await act(async () => list.resolve(listed))
      expect(await screen.findByRole('button', { name: /Test Juice/ })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Apple Juice/ })).toBeTruthy()
      expect(stepSpinner()).toBeNull()
      expect(panel().queryByRole('status', { name: 'Loading products' })).toBeNull()
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
      expect(getProducts).toHaveBeenCalledTimes(1)
    })

    it('reads no products for a category picked on Step 4 and not saved, and shows no panel for it', async () => {
      const juices = { id: 10, name: 'Juices', imageUrl: null, businessTypeId: 7, description: null, displayOrder: null }
      const smoothies = { ...juices, id: 12, name: 'Smoothies' }
      const empty = createEmptyOnboardingDraft()
      useOnboardingStore.setState({
        draft: { ...empty, mobileVerified: true, categories: [smoothies, juices] },
        editedSteps: [4],
        fieldEdits: { categories: { at: Date.now(), saved: [juices] } },
        draftOwnerId: '91',
      })
      const getProducts = vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue(listed)
      renderAccount('PENDING', 5)

      expect(await screen.findByRole('button', { name: /Apple Juice/ })).toBeTruthy()
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
      expect(useOnboardingStore.getState().draft.categories.map((category) => category.id)).toEqual([12, 10])
      expect(document.getElementById('category-products-12')).toBeNull()
      expect(getProducts.mock.calls.map((call) => call[0])).toEqual([10])
    })

    it('opens the step when the panel’s read fails, the panel showing only its error until a retry lists every product', async () => {
      const getProducts = vi.spyOn(vendorOnboardingService, 'getProductsByCategory')
        .mockRejectedValueOnce(new Error('Products are down'))
        .mockRejectedValueOnce(new Error('Products are down'))
        .mockResolvedValueOnce(listed)
      renderAccount('PENDING', 6)
      await goToStep(5)

      await screen.findByText('Something went wrong')
      expect(panel().getByText('Something went wrong')).toBeTruthy()
      expect(screen.queryByText('Products are down')).toBeNull()
      expect(stepSpinner()).toBeNull()
      expect(continueDisabled('Continue')).toBe(false)
      expect(screen.queryByRole('button', { name: /Test Juice/ })).toBeNull()
      expect(screen.queryByLabelText('Search in Juices')).toBeNull()
      // The step's read failed and cached nothing, so the panel read the page itself.
      expect(getProducts).toHaveBeenCalledTimes(2)

      fireEvent.click(panel().getByRole('button', { name: 'Try again' }))
      expect(await screen.findByRole('button', { name: /Apple Juice/ })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Test Juice/ })).toBeTruthy()
      expect(getProducts).toHaveBeenCalledTimes(3)
    })
  })

  it('opens an approved store on Step 10 with the context and profile alone, and the phone preview', async () => {
    renderAccount('APPROVED')

    expect(await screen.findByRole('heading', { name: 'Put this on your counter' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Your store' })).toBeTruthy()
    expect(screen.getByText('Share your store link.')).toBeTruthy()
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1 })
    expect(document.querySelector('.onboarding-preview-stage')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Your shop' })).toBeTruthy()
  })

  it('opens a pending store on Step 10 with the context and profile alone, and the phone preview', async () => {
    renderAccount('PENDING')

    expect(await screen.findByRole('heading', { name: 'Under review' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Your store' })).toBeTruthy()
    expect(screen.getByText('Submitted for review. You can still add categories and products.')).toBeTruthy()
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1 })
    expect(document.querySelector('.onboarding-preview-stage')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Your shop' })).toBeTruthy()
  })

  it('fills a submitted Step 10 phone preview from the context catalog summary, without reading the catalog', async () => {
    renderAccount('APPROVED', 11, 2, 1, false, {
      categories: [{ id: 10, name: 'Fresh Juices' }],
      products: [{ id: 31, name: 'Mango Juice', category_id: 10, image_url: null, price: 60 }],
      active_sku_count: 4,
    })

    expect(await screen.findByRole('heading', { name: 'Put this on your counter' })).toBeTruthy()
    const stage = document.querySelector<HTMLElement>('.onboarding-preview-stage:not([role])')!
    const summary = screen.getByRole('contentinfo', { name: 'Setup summary' })
    const count = (label: string) => within(summary).getByText(label).nextElementSibling?.textContent
    expect(count('Categories')).toBe('1 Selected')
    expect(count('Products')).toBe('1 Added')
    expect(count('Sizes')).toBe('4 Configured')
    for (const preview of document.querySelectorAll<HTMLElement>('.onboarding-preview-stage')) {
      for (const label of ['Categories', 'Products', 'Sizes']) expect(within(preview).queryByText(label)).toBeNull()
    }
    expect(within(stage).getByText('Fresh Juices')).toBeTruthy()
    expect(within(stage).getByText('Mango Juice')).toBeTruthy()
    expect(within(stage).getByText('₹60')).toBeTruthy()
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1 })
    expect(useOnboardingStore.getState().draft.categories).toEqual([])
  })

  it('still shows a submitted store its status when the profile read fails', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockRejectedValue(new Error('down'))
    renderAccount('APPROVED')

    expect(await screen.findByRole('heading', { name: 'Put this on your counter' })).toBeTruthy()
    expect(screen.queryByText('Something went wrong')).toBeNull()
    // Nothing named the store, so the status names it by its fallback, 'your shop'. That name
    // is only rendered in the QR image's alt text, and jsdom has no canvas to draw the QR.
    const { draft } = useOnboardingStore.getState()
    expect(draft.storefront.storeName).toBe('')
    expect(draft.business.businessName).toBe('')
  })

  it('blocks a step whose read failed until Try again reads that resource alone', async () => {
    vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockRejectedValueOnce(new Error('down'))
    renderAccount('APPROVED', 7)

    expect(await screen.findByText('Something went wrong')).toBeTruthy()
    expect(continueDisabled()).toBe(true)
    expect(screen.getByRole('button', { name: 'Back' }).matches(':disabled')).toBe(false)
    expect(screen.getByRole('button', { name: /^Step 6,/ }).matches(':disabled')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByText('Something went wrong')).toBeNull())
    await waitFor(() => expect(continueDisabled()).toBe(false))
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1, getCheckoutOptions: 2 })
  })

  it('does not read the profile again while its read has failed', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockRejectedValueOnce(new Error('down'))
    renderAccount('APPROVED', 3)

    expect(await screen.findByText('Something went wrong')).toBeTruthy()
    await act(async () => {})
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1 })

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(continueDisabled()).toBe(false))
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 2 })
  })

  it('keeps an edit made while its step’s read was in flight', async () => {
    const products = deferred<Awaited<ReturnType<typeof vendorOnboardingService.getVendorProducts>>>()
    vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockReturnValue(products.promise)
    stubReferencePages()
    renderAccount('APPROVED', 6)
    await goToStep(5)
    const local = {
      id: 77, name: 'Local Juice', description: null, imageUrl: null,
      measurementId: null, measurementName: null, categoryId: 10,
    }
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, products: [local] }), 5))

    await act(async () => products.resolve([
      { vendorProductId: 900, platformProductId: 31, platformCategoryId: 10, name: 'Test Juice', measurementId: 2 },
    ]))

    await waitFor(() => expect(useOnboardingStore.getState().accountCatalog.productIds).toEqual([31]))
    // The edit stays, and the account's saved product joins it: assigned products are never dropped.
    expect(useOnboardingStore.getState().draft.products.map((product) => product.id)).toEqual([77, 31])
    expect(useOnboardingStore.getState().draft.products[0]).toEqual(local)
    expect(useOnboardingStore.getState().editedSteps).toContain(5)
  })

  it('applies a read that lands after the vendor moved on, without disturbing the new step', async () => {
    const products = deferred<Awaited<ReturnType<typeof vendorOnboardingService.getVendorProducts>>>()
    vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockReturnValue(products.promise)
    stubReferencePages()
    renderAccount('APPROVED', 6)
    await goToStep(5)
    act(() => useOnboardingStore.getState().goToStep(4))
    await waitFor(() => expect(stepSpinner()).toBeNull())

    await act(async () => products.resolve([
      { vendorProductId: 900, platformProductId: 31, platformCategoryId: 10, name: 'Test Juice', measurementId: 2 },
    ]))

    expect(useOnboardingStore.getState().draft.products.map((product) => product.id)).toEqual([31])
    expect(useOnboardingStore.getState().draft.currentStep).toBe(4)
    expect(stepSpinner()).toBeNull()
    expect(continueDisabled('Continue')).toBe(false)
  })

  it('drops a read that lands after the wizard has gone', async () => {
    const products = deferred<Awaited<ReturnType<typeof vendorOnboardingService.getVendorProducts>>>()
    vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockReturnValue(products.promise)
    stubReferencePages()
    renderAccount('APPROVED', 6)
    await goToStep(5)
    cleanup()

    await act(async () => products.resolve([
      { vendorProductId: 900, platformProductId: 31, platformCategoryId: 10, name: 'Test Juice', measurementId: 2 },
    ]))

    expect(useOnboardingStore.getState().draft.products).toEqual([])
    expect(useOnboardingStore.getState().accountCatalog.productIds).toEqual([])
  })

  it('opens Step 6 on sample units when the units read fails', async () => {
    vi.spyOn(vendorOnboardingService, 'getMeasurements').mockRejectedValue(new Error('down'))
    renderAccount('APPROVED', 7)

    expect(await openSizes()).toBeTruthy()
    expect(screen.queryByText('Something went wrong')).toBeNull()
    const state = useOnboardingStore.getState()
    expect(state.measurementCatalog).toBe(SAMPLE_MEASUREMENT_CATALOG)
    expect(state.productMeasurementCatalog).toEqual([])
    expect(state.draft.skus.map((sku) => sku.id)).toEqual(['sku-4001'])
  })

  it('applies the account sizes to Step 6 after an upstream edit, so its Continue deletes none', async () => {
    stubReferencePages()
    renderAccount('APPROVED', 7)
    await goToStep(5)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toEqual([3, 4, 5, 7, 8]))

    // Back on Step 4, a category change rewrites the never-loaded sizes section.
    act(() => {
      useOnboardingStore.getState().goToStep(4)
      useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, skus: [] }), 4)
      useOnboardingStore.getState().goToStep(6)
    })

    await waitFor(() => expect(useOnboardingStore.getState().draft.skus.map((sku) => sku.id)).toEqual(['sku-4001']))
    expect(useOnboardingStore.getState().editedSteps).not.toContain(6)
    await waitFor(() => expect(continueDisabled('Continue')).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })
    expect(vendorOnboardingService.deleteSku).not.toHaveBeenCalled()
  })

  it('blocks every step while the context is unread, and Try again reads it and the step', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockRejectedValueOnce(new Error('Context is down'))
    renderAccount('APPROVED', 7)

    expect(await screen.findByText('Context is down')).toBeTruthy()
    expect(screen.getByText('Something went wrong')).toBeTruthy()
    expect(continueDisabled()).toBe(true)
    expect(vendorOnboardingService.getCheckoutOptions).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })
    await waitFor(() => expect(continueDisabled()).toBe(false))
    expect(screen.queryByText('Context is down')).toBeNull()
    expect(accountReadCounts()).toEqual({ getVendorContext: 2, getVendorProfile: 1, getCheckoutOptions: 1 })
  })

  it('without a resume pointer, holds Step 10 on a failed read and derives the step once it succeeds', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorSkus').mockRejectedValueOnce(new Error('down'))
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(mapVendorContext({
      data: {
        vendor_id: 91, vendor_status: 'SETTING_UP', approval_status: 'PENDING',
        onboarding: { status: 'IN_PROGRESS', next_step: null },
      },
    }))
    render(<MemoryRouter><OnboardingWizard /></MemoryRouter>)

    expect(await screen.findByText('Something went wrong')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Step 10,.*You are here/ })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    // Saved sizes but no checkout yet: delivery is the first unfinished step.
    expect(await screen.findByRole('button', { name: /Step 7,.*You are here/ })).toBeTruthy()
  })
})

describe('Continue prefetches the next step’s account reads', () => {
  async function openAt(step: OnboardingStep, approvalStatus = 'PENDING', action = 'Continue') {
    stubReferencePages()
    renderAccount(approvalStatus, step)
    await screen.findByRole('button', { name: new RegExp(`Step ${step},.*You are here`) })
    await waitFor(() => expect(stepSpinner()).toBeNull())
    await waitFor(() => expect(continueDisabled(action)).toBe(false))
  }

  it('reads Step 4’s categories while the Step 3 save is in flight, and Step 4 reuses them', async () => {
    const save = deferred<undefined>()
    vi.spyOn(vendorOnboardingService, 'saveBusinessType').mockReturnValue(save.promise)
    // A new account: nothing is assigned before the first type save.
    vi.mocked(vendorOnboardingService.getVendorCategories).mockResolvedValue([])
    await openAt(3)
    const categories = vi.mocked(vendorOnboardingService.getVendorCategories)
    expect(categories).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(vendorOnboardingService.saveBusinessType).toHaveBeenCalledTimes(1))
    expect(categories).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Continue' }).getAttribute('aria-busy')).toBe('true')

    await act(async () => save.resolve(undefined))
    await screen.findByRole('button', { name: /Step 4,.*You are here/ })
    await waitFor(() => expect(stepSpinner()).toBeNull())
    expect(categories).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('aria-busy')).toBe(false)
  })

  it('reads Step 5’s products but not the units on Continue; Step 5 reads the units when it opens', async () => {
    const save = deferred<undefined>()
    vi.spyOn(vendorOnboardingService, 'saveCategories').mockReturnValue(save.promise)
    await openAt(4)
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft,
      categories: [...draft.categories, { id: 11, name: 'Smoothies', businessTypeId: 7, description: null, imageUrl: null, displayOrder: 2 }],
    }), 4))
    const products = vi.mocked(vendorOnboardingService.getVendorProducts)
    const measurements = vi.mocked(vendorOnboardingService.getMeasurements)
    expect(products).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(vendorOnboardingService.saveCategories).toHaveBeenCalledTimes(1))
    expect(products).toHaveBeenCalledTimes(1)
    expect(measurements).not.toHaveBeenCalled()

    await act(async () => save.resolve(undefined))
    await screen.findByRole('button', { name: /Step 5,.*You are here/ })
    await waitFor(() => expect(stepSpinner()).toBeNull())
    expect(products).toHaveBeenCalledTimes(1)
    expect(measurements).toHaveBeenCalledTimes(1)
  })

  it('reads only what Step 10 still lacks on Continue from Step 9, and no units until it opens', async () => {
    const save = deferred<undefined>()
    vi.spyOn(vendorOnboardingService, 'saveStorefront').mockReturnValue(save.promise)
    vi.spyOn(vendorOnboardingService, 'saveBusinessType').mockResolvedValue(undefined)
    await openAt(9, 'PENDING', 'Review readiness')
    expect(accountReadCounts()).toEqual({ getVendorContext: 1, getVendorProfile: 1 })
    act(() => {
      useOnboardingStore.getState().updateDraft((draft) => ({
        ...draft, storefront: { ...draft.storefront, businessLocation: 'Test Market' },
      }), 9)
      useOnboardingStore.getState().updateRuntime({ orderWhatsapp: '9876543210' })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Review readiness' }))
    await waitFor(() => expect(vendorOnboardingService.saveStorefront).toHaveBeenCalledTimes(1))
    expect(accountReadCounts()).toEqual({
      getVendorContext: 1, getVendorProfile: 1,
      getVendorCategories: 1, getVendorProducts: 1, getVendorSkus: 1, getCheckoutOptions: 1,
    })

    await act(async () => save.resolve(undefined))
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    await waitFor(() => expect(vendorOnboardingService.getMeasurements).toHaveBeenCalledTimes(1))
    expect(accountReadCounts()).toMatchObject({
      getVendorProfile: 1,
      getVendorCategories: 1, getVendorProducts: 1, getVendorSkus: 1, getCheckoutOptions: 1,
    })
  })

  it('reads Step 7’s checkout settings while a setup store’s Step 6 save is in flight, then moves on', async () => {
    const save = deferred<undefined>()
    vi.mocked(vendorOnboardingService.createSkus).mockReturnValue(save.promise)
    await openAt(6)
    // The product's first size, in the blank row Step 6 offers.
    fillNewSize()
    const checkout = vi.mocked(vendorOnboardingService.getCheckoutOptions)
    expect(checkout).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(vendorOnboardingService.createSkus).toHaveBeenCalledTimes(1))
    expect(checkout).toHaveBeenCalledTimes(1)

    const { unit } = useOnboardingStore.getState().draft.skus[0]!
    vi.mocked(vendorOnboardingService.getVendorSkus).mockResolvedValue([{ ...savedSize, unit, quantity: 2, listPrice: 180, salePrice: 160 }])
    await act(async () => save.resolve(undefined))
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })
    expect(document.querySelector('[data-slot="toast"]:not([data-ending-style])')?.textContent ?? '').not.toContain('Changes saved.')
  })

  it('reads nothing on Continue from Step 7, whose checkout settings Step 8 already has', async () => {
    vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await openAt(7, 'APPROVED')
    const before = accountReadCounts()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 8,.*You are here/ })
    await waitFor(() => expect(stepSpinner()).toBeNull())
    expect(accountReadCounts()).toEqual(before)
  })

  it('keeps a failed prefetch off the current step; the next step reads again and shows its own failure', async () => {
    const save = deferred<undefined>()
    vi.spyOn(vendorOnboardingService, 'saveCategories').mockReturnValue(save.promise)
    const products = vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockRejectedValue(new Error('down'))
    await openAt(4)
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft,
      categories: [...draft.categories, { id: 11, name: 'Smoothies', businessTypeId: 7, description: null, imageUrl: null, displayOrder: 2 }],
    }), 4))

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(products).toHaveBeenCalledTimes(1))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByText('Something went wrong')).toBeNull()

    await act(async () => save.resolve(undefined))
    await screen.findByRole('button', { name: /Step 5,.*You are here/ })
    expect(await screen.findByText('Something went wrong')).toBeTruthy()
    expect(products).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})

describe('catalog saves reuse this visit’s account reads', () => {
  const smoothies = { id: 11, name: 'Smoothies', businessTypeId: 7, description: null, imageUrl: null, displayOrder: 2 }
  const lemonade = { id: 32, name: 'Lemonade', description: null, imageUrl: null, measurementId: 2, measurementName: null, categoryId: 10 }

  /** A catalog step reopened after its first save, so the account already holds an entry of it. */
  async function reopen(step: 4 | 5) {
    stubReferencePages()
    renderAccount('PENDING', step + 1)
    await goToStep(step)
    await waitFor(() => expect(stepSpinner()).toBeNull())
    await waitFor(() => expect(continueDisabled('Continue')).toBe(false))
  }
  const addCategory = () => act(() => useOnboardingStore.getState().updateDraft((draft) => ({
    ...draft, categories: [...draft.categories, smoothies],
  }), 4))
  const addProduct = () => act(() => useOnboardingStore.getState().updateDraft((draft) => ({
    ...draft, products: [...draft.products, lemonade],
  }), 5))

  it('assigns a new category against the categories Step 4 already read', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCategories').mockResolvedValue(undefined)
    await reopen(4)
    addCategory()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('button', { name: /Step 5,.*You are here/ })

    expect(save).toHaveBeenCalledWith('91', [11])
    expect(vendorOnboardingService.getVendorCategories).toHaveBeenCalledTimes(1)
  })

  it('assigns a new product against the products Step 5 already read', async () => {
    const assign = vi.spyOn(vendorOnboardingService, 'assignProducts').mockResolvedValue(undefined)
    await reopen(5)
    addProduct()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('button', { name: /Step 6,.*You are here/ })

    expect(assign).toHaveBeenCalledWith('91', 10, [32])
    expect(vendorOnboardingService.getVendorProducts).toHaveBeenCalledTimes(1)
  })

  it('assigns against the re-check’s read after an away, reading nothing more itself', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCategories').mockResolvedValue(undefined)
    await reopen(4)
    addCategory()
    // Another device assigned category 11 meanwhile: nothing is left to send.
    vi.mocked(vendorOnboardingService.getVendorCategories).mockResolvedValue([
      { vendorCategoryId: 500, platformCategoryId: 10, name: 'Juices', imageUrl: null },
      { vendorCategoryId: 501, platformCategoryId: 11, name: 'Smoothies', imageUrl: null },
    ])

    act(() => hideAndShowTab())
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('button', { name: /Step 5,.*You are here/ })

    expect(save).not.toHaveBeenCalled()
    expect(vendorOnboardingService.getVendorCategories).toHaveBeenCalledTimes(2)
  })

  it('reads the account again when retrying a failed category save, which may have landed', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCategories').mockRejectedValueOnce(new Error('Network Error'))
    await reopen(4)
    addCategory()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findAllByText('Network Error')).not.toHaveLength(0)
    expect(vendorOnboardingService.getVendorCategories).toHaveBeenCalledTimes(1)

    // It had landed after all.
    vi.mocked(vendorOnboardingService.getVendorCategories).mockResolvedValue([
      { vendorCategoryId: 500, platformCategoryId: 10, name: 'Juices', imageUrl: null },
      { vendorCategoryId: 501, platformCategoryId: 11, name: 'Smoothies', imageUrl: null },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('button', { name: /Step 5,.*You are here/ })

    expect(save).toHaveBeenCalledTimes(1)
    expect(vendorOnboardingService.getVendorCategories).toHaveBeenCalledTimes(2)
  })
})
