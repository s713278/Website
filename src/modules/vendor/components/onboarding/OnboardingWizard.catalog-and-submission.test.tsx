// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { configureApiClient, vendorOnboardingService } from '@/shared/api'
import { loadOnboardingResource, peekOnboardingResource } from '../../lib/onboarding-resource-cache'
import type { OnboardingResource } from '../../lib/onboarding-resume'
import { loadVendorContext, peekVendorContext } from '../../lib/vendor-context-cache'
import { useOnboardingStore } from '../../store/onboarding-store'
import { createEmptyOnboardingDraft } from '../../data/onboarding-defaults'
import type { OnboardingStep } from '../../types/onboarding'
import { OnboardingWizard } from './OnboardingWizard'
import { deferred } from '@/test/deferred'
import {
  installWizardTestHooks,
  type OnboardingStoreState,
  renderAccount,
  follows,
  liveRegion,
  shownCopies,
  goToStep,
  openSizes,
  fillNewSize,
  EMPTY_PAGE,
  stubReferencePages,
  seedReadyAccount,
  stepSpinner,
  continueDisabled,
} from './onboarding-wizard-test-harness'

installWizardTestHooks()

describe('catalog dependencies guide a revisit save', () => {
  // Sample catalog in demo mode: references come from local sample data, so no read or
  // write reaches an account and Step 4-6 choices are real cards.
  const freshProduce = { id: -201, businessTypeId: -101, name: 'Fresh produce', description: 'Everyday fruit and vegetables', imageUrl: null, displayOrder: 1 }
  const pantry = { id: -202, businessTypeId: -101, name: 'Pantry', description: 'Staples, grains, and cooking essentials', imageUrl: null, displayOrder: 2 }
  const tomatoes = { id: -301, name: 'Tomatoes', description: 'Fresh local tomatoes', imageUrl: null, measurementId: null, measurementName: 'WEIGHT', categoryId: -201 }
  const bananas = { id: -302, name: 'Bananas', description: 'Naturally ripened bananas', imageUrl: null, measurementId: null, measurementName: 'COUNT', categoryId: -201 }
  const sizeOf = (productId: number, measurementType: 'WEIGHT' | 'COUNT', unit: string) => ({
    id: `draft-sku-${Math.abs(productId)}-1`, productId, name: '', description: '', skuType: 'ITEM' as const,
    measurementType, unit, quantity: 1, listPrice: 100, salePrice: 90, active: true, homeDelivery: true, storePickup: false,
  })
  const currentStepIs = (step: number) => screen.findByRole('button', { name: new RegExp(`^Step ${step},.*You are here`) })
  const stepLabel = (step: number) => screen.getByRole('button', { name: new RegExp(`^Step ${step},`) }).getAttribute('aria-label')
  const saveChanges = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  const fillSize = (productId: number) => {
    const card = within(document.getElementById(`product-${productId}`)!)
    fireEvent.change(card.getByLabelText('Quantity'), { target: { value: '1' } })
    fireEvent.change(card.getByLabelText('MRP (₹)'), { target: { value: '100' } })
    fireEvent.change(card.getByLabelText('Discounted price (₹)'), { target: { value: '90' } })
  }

  function renderReadyDemo(patch: Partial<ReturnType<typeof createEmptyOnboardingDraft>> = {}, currentStep: OnboardingStep = 9, unsaved: Partial<OnboardingStoreState> = {}) {
    vi.stubEnv('VITE_USE_API', 'false')
    configureApiClient({ useApi: false })
    const empty = createEmptyOnboardingDraft()
    useOnboardingStore.setState({
      draft: {
        ...empty,
        catalogSource: 'sample',
        mobileVerified: true,
        currentStep,
        completedSteps: ([1, 2, 3, 4, 5, 6, 7, 8, 9] as OnboardingStep[]).filter((step) => step < currentStep),
        business: { businessType: { id: -101, name: 'Grocery & essentials', icon: null, displayOrder: 1 }, businessName: 'Test Store' },
        categories: [freshProduce],
        products: [tomatoes],
        skus: [sizeOf(tomatoes.id, 'WEIGHT', 'kg')],
        delivery: { ...empty.delivery, shipping: { ...empty.delivery.shipping, charge: 45 } },
        payments: empty.payments.map((option) => option.type === 'CASH_ON_DELIVERY' ? { ...option, enabled: true, isDefault: true } : option),
        storefront: { ...empty.storefront, storeName: 'Test Store', businessLocation: 'Test City', tagline: 'Unchanged tagline' },
        ...patch,
      },
      runtime: { ...useOnboardingStore.getState().runtime, orderWhatsapp: '9876543210' },
      furthestVisitedStep: currentStep,
      draftOwnerId: '91',
      ...unsaved,
    })
    render(<MemoryRouter><OnboardingWizard /></MemoryRouter>)
  }

  it('9 → 4 adds a category: Save goes to 5, then 6, then back to 9, leaving Steps 7-9 untouched', async () => {
    renderReadyDemo()
    await currentStepIs(9)
    const before = useOnboardingStore.getState().draft
    expect(stepLabel(5)).not.toMatch(/needs attention/i)

    fireEvent.click(screen.getByRole('button', { name: /^Step 4,/ }))
    await currentStepIs(4)
    fireEvent.click(await screen.findByRole('button', { name: /^Pantry/ }))
    // An unsaved pick lights no other step, and nothing is locked.
    expect(stepLabel(5)).not.toMatch(/needs attention/i)
    expect(screen.getByRole('button', { name: /^Step 9,/ }).matches(':disabled')).toBe(false)
    saveChanges()

    await currentStepIs(5)
    // Saved without a product, the category needs attention: marked in place and opened.
    expect(stepLabel(5)).toMatch(/needs attention/i)
    const panel = document.getElementById(`category-products-${pantry.id}`) as HTMLDetailsElement
    expect(panel.open).toBe(true)
    expect(panel.getAttribute('data-attention')).toBe('true')
    expect(within(panel).getByText('Needs a product')).toBeTruthy()
    fireEvent.click(await within(panel).findByRole('button', { name: /^Toor dal/ }))
    // The pick is unsaved: Step 5 stays marked until it is saved, and Step 6 is not lit.
    expect(stepLabel(5)).toMatch(/needs attention/i)
    expect(stepLabel(6)).not.toMatch(/needs attention/i)
    saveChanges()

    await currentStepIs(6)
    expect(stepLabel(5)).not.toMatch(/needs attention/i)
    expect(stepLabel(6)).toMatch(/needs attention/i)
    const product = document.getElementById('product--312')!
    expect(product.getAttribute('data-attention')).toBe('true')
    expect(within(product).getByText('Needs a size')).toBeTruthy()
    fillSize(-312)
    expect(stepLabel(6)).toMatch(/needs attention/i)
    saveChanges()

    await currentStepIs(9)
    expect(stepLabel(6)).not.toMatch(/needs attention/i)
    const after = useOnboardingStore.getState().draft
    expect(after.completedSteps).toEqual(before.completedSteps)
    expect(after.delivery).toEqual(before.delivery)
    expect(after.payments).toEqual(before.payments)
    expect(after.storefront).toEqual(before.storefront)
    expect(useOnboardingStore.getState().editedSteps).toEqual([])
  })

  it('a new product without a size goes to 6, then back to 9', async () => {
    renderReadyDemo()
    await currentStepIs(9)

    fireEvent.click(screen.getByRole('button', { name: /^Step 5,/ }))
    await currentStepIs(5)
    fireEvent.click(await screen.findByRole('button', { name: /^Bananas/ }))
    saveChanges()

    await currentStepIs(6)
    fillSize(bananas.id)
    saveChanges()
    await currentStepIs(9)
  })

  it('a catalog edit that leaves everything valid returns straight to 9', async () => {
    renderReadyDemo({ products: [tomatoes, bananas], skus: [sizeOf(tomatoes.id, 'WEIGHT', 'kg'), sizeOf(bananas.id, 'COUNT', 'pc')] })
    await currentStepIs(9)

    fireEvent.click(screen.getByRole('button', { name: /^Step 5,/ }))
    await currentStepIs(5)
    fireEvent.click(await screen.findByRole('button', { name: /^Bananas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove product' }))
    saveChanges()

    await currentStepIs(9)
  })

  it('keeps Step 10 submission blocked while a category has no product', async () => {
    renderReadyDemo({ categories: [freshProduce, pantry] }, 10)
    await currentStepIs(10)
    expect(stepLabel(5)).toMatch(/needs attention/i)

    fireEvent.click(screen.getByRole('button', { name: 'Save private preview' }))

    const readiness = await waitFor(() => document.getElementById('readiness-issues')!)
    expect(within(readiness).getByText('Choose at least one product in Pantry.')).toBeTruthy()
    expect(useOnboardingStore.getState().draft.publication.state).not.toBe('prototype-complete')
    // Let the readiness list's focus and scroll timers finish inside the test.
    await waitFor(() => expect(document.activeElement?.id).toBe('readiness-issues'))
    await new Promise((resolve) => setTimeout(resolve, 50))
  })

  describe('saved and unsaved catalog', () => {
    const toorDal = { id: -312, name: 'Toor dal', description: 'Cleaned pigeon peas', imageUrl: null, measurementId: null, measurementName: 'WEIGHT', categoryId: -202 }
    const readiness = () => within(document.getElementById('readiness-issues')!).getAllByRole('button')
      .map((item) => item.firstElementChild?.textContent)
    const summaryValue = (label: string) => within(screen.getByLabelText('Store summary')).getByText(label).nextElementSibling?.textContent
    const goTo = async (step: number) => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Step ${step},`) }))
      await currentStepIs(step)
    }

    it('keeps an unsaved product pick off Step 6 and counts it on Step 10 as one unsaved step', async () => {
      renderReadyDemo({}, 10)
      await currentStepIs(10)

      await goTo(5)
      fireEvent.click(await screen.findByRole('button', { name: /^Bananas/ }))
      expect(stepLabel(6)).not.toMatch(/needs attention/i)

      await goTo(6)
      expect(document.getElementById(`product-${bananas.id}`)).toBeNull()
      expect(useOnboardingStore.getState().draft.skus.map((sku) => sku.productId)).toEqual([tomatoes.id])

      await goTo(10)
      expect(readiness()).toEqual(['Save or undo your changes to products.'])
      expect(summaryValue('Products')).toBe('1')
    })

    it('counts a blank unsaved size row on Step 10 as one unsaved step, not as sizes or fields', async () => {
      renderReadyDemo({}, 10)
      await currentStepIs(10)

      await goTo(6)
      fireEvent.click(screen.getByRole('button', { name: 'Add another size to Tomatoes' }))

      await goTo(10)
      expect(readiness()).toEqual(['Save or undo your changes to sizes and prices.'])
      expect(summaryValue('Sizes')).toBe('1 active · 0 inactive')
    })

    it('asks for a size for a saved product without one, judged on what is saved', async () => {
      renderReadyDemo({ products: [tomatoes, bananas] }, 10)
      await currentStepIs(10)
      expect(readiness()).toEqual(['Add a size for Bananas.'])
      expect(stepLabel(6)).toMatch(/needs attention/i)

      await goTo(6)
      // Saved without a size, the product gets a starter row; filling it saves nothing yet.
      fillSize(bananas.id)

      await goTo(10)
      // The size item says what Step 6 needs, so no generic line repeats it.
      expect(readiness()).toEqual(['Add a size for Bananas.'])
    })

    it('keeps products under an unsaved category hidden and unsent until the category is saved', async () => {
      renderReadyDemo({ categories: [freshProduce, pantry], products: [tomatoes, toorDal] }, 10, {
        editedSteps: [4, 5],
        fieldEdits: { categories: { at: 1, saved: [freshProduce] }, products: { at: 1, saved: [tomatoes] } },
      })
      await currentStepIs(10)
      expect(readiness()).toEqual(['Save or undo your changes to categories.', 'Save or undo your changes to products.'])
      expect(summaryValue('Products')).toBe('1')

      await goTo(5)
      expect(document.getElementById(`category-products-${pantry.id}`)).toBeNull()
      saveChanges()
      await currentStepIs(10)
      expect(useOnboardingStore.getState().savedBaselines[5]?.products).toEqual([tomatoes])
      expect(useOnboardingStore.getState().draft.products).toEqual([tomatoes, toorDal])

      // Saving the category brings its product back, still to be saved, then its size.
      await goTo(4)
      saveChanges()
      await currentStepIs(5)
      const panel = document.getElementById(`category-products-${pantry.id}`) as HTMLDetailsElement
      expect(within(panel).getByRole('button', { name: /^Toor dal/ }).getAttribute('aria-pressed')).toBe('true')
      saveChanges()
      await currentStepIs(6)
      expect(document.getElementById(`product-${toorDal.id}`)).toBeTruthy()
    })
  })
})

describe('stale validation errors', () => {
  const lastField = (label: string) => screen.getAllByLabelText(label).at(-1) as HTMLInputElement
  const fieldError = (input: HTMLInputElement) => document.getElementById(`${input.id}-error`)
  // Issues are shown only inline on their own step; the wizard-level summary is gone.
  const expectNoSummary = () => {
    expect(screen.queryByText(/Please fix/)).toBeNull()
    expect(document.getElementById('error-summary-heading')).toBeNull()
    expect(screen.queryAllByRole('alert').filter((alert) => /Please fix/.test(alert.textContent ?? ''))).toHaveLength(0)
  }

  // The full suite runs these well past the 5 s default under load.
  const timeout = 15_000

  it('clears a shown field error once the vendor fixes the field, before Continue', { timeout }, async () => {
    renderAccount('APPROVED')
    fireEvent.click(await openSizes())
    fillNewSize()
    fireEvent.change(lastField('Discounted price (₹)'), { target: { value: '200' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    const price = lastField('Discounted price (₹)')
    await waitFor(() => expect(fieldError(price)?.textContent).toBe('Discounted price cannot exceed MRP.'))
    expect(price.getAttribute('aria-invalid')).toBe('true')
    // The first faulty field takes focus once the step has rendered, and its message is announced.
    await waitFor(() => expect(document.activeElement).toBe(price))
    // Field-specific, so inline only: no toast repeats it.
    expect(liveRegion().textContent).toBe('')
    expectNoSummary()

    fireEvent.change(price, { target: { value: '160' } })

    expect(fieldError(lastField('Discounted price (₹)'))).toBeNull()
    expect(lastField('Discounted price (₹)').getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByText('Discounted price cannot exceed MRP.')).toBeNull()
    expect(liveRegion().textContent).toBe('')
    expectNoSummary()
    expect(vendorOnboardingService.createSkus).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().draft.currentStep).toBe(6)
  })

  it('clears only the fixed error and never adds a new one before Continue', { timeout }, async () => {
    renderAccount('APPROVED')
    fireEvent.click(await openSizes())
    fillNewSize()
    fireEvent.change(lastField('Quantity'), { target: { value: '' } })
    fireEvent.change(lastField('Discounted price (₹)'), { target: { value: '200' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(fieldError(lastField('Quantity'))?.textContent).toBe('Required field.'))
    // Each field error renders directly below its own input.
    expect(lastField('Quantity').nextElementSibling).toBe(fieldError(lastField('Quantity')))
    expect(lastField('Discounted price (₹)').nextElementSibling).toBe(fieldError(lastField('Discounted price (₹)')))
    expectNoSummary()
    expect(fieldError(lastField('Discounted price (₹)'))?.textContent).toBe('Discounted price cannot exceed MRP.')

    fireEvent.change(lastField('Quantity'), { target: { value: '2' } })

    expect(fieldError(lastField('Quantity'))).toBeNull()
    expect(lastField('Quantity').getAttribute('aria-invalid')).toBeNull()
    expect(fieldError(lastField('Discounted price (₹)'))?.textContent).toBe('Discounted price cannot exceed MRP.')
    expect(lastField('Discounted price (₹)').getAttribute('aria-invalid')).toBe('true')

    // A new problem typed in (MRP with three decimals) waits for the next Continue.
    fireEvent.change(lastField('MRP (₹)'), { target: { value: '180.555' } })

    expect(fieldError(lastField('MRP (₹)'))).toBeNull()
    expect(screen.queryByText('MRP can have at most two decimal places.')).toBeNull()
    expect(fieldError(lastField('Discounted price (₹)'))?.textContent).toBe('Discounted price cannot exceed MRP.')

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(fieldError(lastField('MRP (₹)'))?.textContent).toBe('MRP can have at most two decimal places.'))
    expect(fieldError(lastField('Discounted price (₹)'))?.textContent).toBe('Discounted price cannot exceed MRP.')
    expectNoSummary()
  })

  it('keeps a failed save message while the vendor edits fields', { timeout }, async () => {
    renderAccount('APPROVED')
    fireEvent.click(await openSizes())
    fillNewSize()
    vi.mocked(vendorOnboardingService.createSkus).mockRejectedValue(new Error('Could not create size'))

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(document.getElementById('skus-error')?.textContent).toBe('Could not create size'))
    expectNoSummary()

    fireEvent.change(lastField('Discounted price (₹)'), { target: { value: '150' } })
    fireEvent.change(lastField('MRP (₹)'), { target: { value: '170' } })

    expect(document.getElementById('skus-error')?.textContent).toBe('Could not create size')
    expect(shownCopies('Could not create size')).toHaveLength(1)
    expectNoSummary()
    expect(useOnboardingStore.getState().draft.currentStep).toBe(6)
  })
})

describe('Continue on an unchanged catalog step', () => {
  it('advances without re-reading or writing the account, and saves again once something changes', async () => {
    renderAccount('APPROVED', 7)
    await openSizes()
    const products = vi.mocked(vendorOnboardingService.getVendorProducts)
    const skus = vi.mocked(vendorOnboardingService.getVendorSkus)
    const productReads = products.mock.calls.length
    const skuReads = skus.mock.calls.length

    // Revisiting a saved step: saving returns to Step 7, where the vendor came from.
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })

    expect(products.mock.calls.length).toBe(productReads)
    expect(skus.mock.calls.length).toBe(skuReads)
    expect(vendorOnboardingService.createSkus).not.toHaveBeenCalled()
    expect(vendorOnboardingService.updateSku).not.toHaveBeenCalled()

    await openSizes()
    fireEvent.click(screen.getByRole('button', { name: 'Add another size to Test Juice' }))
    fillNewSize()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(vendorOnboardingService.createSkus).toHaveBeenCalledTimes(1))
  })
})

describe('Continue on unchanged checkout settings', () => {
  it('sends the shared Step 7-8 payload once, and again only after it changes', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    renderAccount('APPROVED', 7)
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 8,.*You are here/ })
    expect(save).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /^Step 7,/ }))
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 8,.*You are here/ })
    expect(save).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('checkbox', { name: /cash on delivery/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 9,.*You are here/ })
    expect(save).toHaveBeenCalledTimes(2)
  })
})

describe('save failures shown inline on their own step', () => {
  const expectNoSummary = () => {
    expect(screen.queryByText(/Please fix/)).toBeNull()
    expect(document.getElementById('error-summary-heading')).toBeNull()
  }

  it('shows a failed Step 7 save under the fulfilment choices', async () => {
    vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockRejectedValue(new Error('Could not save checkout'))
    renderAccount('APPROVED', 7)
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => expect(document.getElementById('fulfillment-error')?.textContent).toBe('Could not save checkout'))
    // Directly below the fulfilment choices it belongs to.
    expect(follows(document.getElementById('fulfillment')!, document.getElementById('fulfillment-error')!)).toBe(true)
    expect(shownCopies('Could not save checkout')).toHaveLength(1)
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('fulfillment')))
    // Field-specific, so inline only: no toast repeats it.
    expect(liveRegion().textContent).toBe('')
    expectNoSummary()
    expect(useOnboardingStore.getState().draft.currentStep).toBe(7)
  })

  it('shows a failed Step 8 save in the payments area', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    renderAccount('APPROVED', 7)
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 8,.*You are here/ })
    expect(document.getElementById('payments-error')).toBeNull()

    save.mockRejectedValue(new Error('Could not save payments'))
    fireEvent.click(screen.getByRole('checkbox', { name: /cash on delivery/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => expect(document.getElementById('payments-error')?.textContent).toBe('Could not save payments'))
    expect(document.getElementById('payments')?.contains(document.getElementById('payments-error'))).toBe(true)
    expect(shownCopies('Could not save payments')).toHaveLength(1)
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('payments')))
    expect(document.getElementById('payments')?.getAttribute('tabindex')).toBe('-1')
    // Field-specific, so inline only: no toast repeats it.
    expect(liveRegion().textContent).toBe('')
    expectNoSummary()
    expect(useOnboardingStore.getState().draft.currentStep).toBe(8)
  })

  it('shows a failed go-live on Step 10 above the consequence sentence', async () => {
    seedReadyAccount('Test Road')
    renderAccount('APPROVED', 10)
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    await waitFor(() => expect(continueDisabled('Submit for review')).toBe(false))
    vi.spyOn(vendorOnboardingService, 'goLive').mockRejectedValue(new Error('Could not submit the store'))

    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Submit for review' }))

    await waitFor(() => expect(document.getElementById('store-name-error')?.textContent).toBe('Could not submit the store'))
    const error = document.getElementById('store-name-error')!
    expect(document.getElementById('store-name')?.contains(error)).toBe(true)
    expect(follows(error, screen.getByText(/^Submitting sends your store for review/))).toBe(true)
    expect(shownCopies('Could not submit the store')).toHaveLength(1)
    expectNoSummary()
    expect(useOnboardingStore.getState().storeSubmission).toBeNull()
  })
})

describe('Products action feedback', () => {
  const toProducts = async () => {
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue(EMPTY_PAGE)
    renderAccount('PENDING', 5)
    await screen.findByRole('button', { name: /Step 5,.*You are here/ })
    await waitFor(() => expect(screen.getByRole('button', { name: /^Continue/ }).hasAttribute('disabled')).toBe(false))
  }

  it('shows only a red toast, with no inline message or scrolling, when no product is selected', async () => {
    await toProducts()
    const scroll = vi.mocked(HTMLElement.prototype.scrollIntoView)
    scroll.mockClear()
    fireEvent.click(screen.getByRole('button', { name: /^Continue/ }))
    const message = 'Choose at least one product to continue.'
    expect(liveRegion().textContent).toBe(message)
    expect(liveRegion().closest('[data-slot="toast"]')?.className).toContain('text-red-900')
    expect(document.getElementById('products-error')).toBeNull()
    expect(shownCopies(message)).toHaveLength(0)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(scroll).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().draft.currentStep).toBe(5)
    fireEvent.click(screen.getByRole('button', { name: /^Step 4,/ }))
    await waitFor(() => expect(liveRegion().textContent).toBe(''))
  })

  it('toasts a category with no product and still opens and scrolls to its panel, without an inline message', async () => {
    await toProducts()
    const scroll = vi.mocked(HTMLElement.prototype.scrollIntoView)
    scroll.mockClear()
    // A saved category: Step 5 offers products only under those.
    const second = { id: 11, name: 'Smoothies', businessTypeId: 7, description: null, imageUrl: null, displayOrder: 2 }
    act(() => {
      useOnboardingStore.getState().setAccountCatalog({ categoryIds: [10, second.id] })
      useOnboardingStore.getState().updateDraft((draft) => ({
        ...draft,
        categories: [...draft.categories, second],
        products: [{ id: 31, name: 'Test Juice', description: null, imageUrl: null, measurementId: 2, measurementName: null, categoryId: 10 }],
      }), 5)
    })
    fireEvent.click(screen.getByRole('button', { name: /^Continue/ }))
    const message = `Choose at least one product in ${second.name}.`
    expect(liveRegion().textContent).toBe(message)
    expect(document.getElementById(`category-products-${second.id}-error`)).toBeNull()
    expect(shownCopies(message)).toHaveLength(0)
    await waitFor(() => expect((document.getElementById(`category-products-${second.id}`) as HTMLDetailsElement).open).toBe(true))
    await waitFor(() => expect(scroll).toHaveBeenCalled())
  })
})

describe('Missing choices on Steps 3 and 4', () => {
  it.each([
    [3, 'Choose a business type.', 'business-type'],
    [4, 'Choose at least one category.', 'categories'],
  ])('Step %i shows only a toast, with no inline message or scrolling', async (step, message, field) => {
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue(EMPTY_PAGE)
    renderAccount('PENDING', step)
    await screen.findByRole('button', { name: new RegExp(`Step ${step},.*You are here`) })
    await waitFor(() => expect(stepSpinner()).toBeNull())
    act(() => useOnboardingStore.getState().updateDraft((draft) => step === 3
      ? { ...draft, business: { ...draft.business, businessType: null }, categories: [], products: [], skus: [] }
      : { ...draft, categories: [], products: [], skus: [] }, step as 3 | 4))
    const scroll = vi.mocked(HTMLElement.prototype.scrollIntoView)
    scroll.mockClear()

    fireEvent.click(screen.getByRole('button', { name: /^Continue/ }))

    expect(liveRegion().textContent).toBe(message)
    expect(document.getElementById(`${field}-error`)).toBeNull()
    expect(shownCopies(message)).toHaveLength(0)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(scroll).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().draft.currentStep).toBe(step)
  })
})

describe('Plan-limit messages on Step 4', () => {
  it('stay inline as well as in the toast', async () => {
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue(EMPTY_PAGE)
    // One category is saved, so three more pass the limit of three.
    renderAccount('PENDING', 5)
    await goToStep(4)
    await waitFor(() => expect(stepSpinner()).toBeNull())
    const extra = [11, 12, 13].map((id) => ({ id, name: `Extra ${id}`, businessTypeId: 7, description: null, imageUrl: null, displayOrder: id }))
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, categories: [...draft.categories, ...extra] }), 4))

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    const message = 'Your plan allows 3 categories in total, including those already saved to your store.'
    expect(liveRegion().textContent).toBe(message)
    expect(document.getElementById('categories-error')?.textContent).toBe(message)
  })
})

const ALL_RESOURCES: readonly OnboardingResource[] = [
  'profile', 'categories', 'products', 'skus', 'checkout',
]

/** Fill the shared account cache for vendor 91, as an earlier visit would have. */
async function cacheEveryResource() {
  // The vendor record names the saved type, so Steps 3-4 know it without further reads.
  const cached: Partial<Record<OnboardingResource, unknown>> = {
    profile: { businessName: 'Test Store', businessType: 'Beverages', businessTypeId: 7, contactNumber: '' },
    checkout: null,
  }
  await Promise.all(ALL_RESOURCES.map((resource) => loadOnboardingResource('91', resource, async () => (
    (resource in cached ? cached[resource] : []) as never
  ))))
}

/** The resources still resolved in the shared cache for vendor 91. */
const cachedResources = () => ALL_RESOURCES.filter((resource) => peekOnboardingResource('91', resource))

describe('Step 10 readiness issues', () => {
  it('focuses the readiness list when Submit finds issues owned by earlier steps', async () => {
    renderAccount('APPROVED', 10)
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    // An unsubmitted Step 10 reads every account resource.
    await waitFor(() => expect(cachedResources()).toEqual(ALL_RESOURCES))
    const goLive = vi.spyOn(vendorOnboardingService, 'goLive').mockResolvedValue(undefined)

    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))

    const list = document.getElementById('readiness-issues')
    expect(list).not.toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(list))
    const first = within(list!).getAllByRole('button')[0]
    expect(liveRegion().textContent).not.toBe('')
    expect(first.textContent).toContain(liveRegion().textContent!)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(goLive).not.toHaveBeenCalled()
  })
})

describe('Step 10 store summary', () => {
  it('groups checkout settings under Checkout Options and shows WhatsApp numbers in full', async () => {
    renderAccount('APPROVED', 10)
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    expect(screen.getByRole('heading', { level: 1, name: 'Review your store' })).toBeTruthy()
    expect(screen.getByText('Check your store before submitting.')).toBeTruthy()
    act(() => {
      useOnboardingStore.getState().updateRuntime({ orderWhatsapp: '9876543210', supportWhatsapp: '9000000001' })
    })

    const summary = screen.getByLabelText('Store summary')
    expect(within(summary).getByRole('heading', { name: 'Checkout Options' })).toBeTruthy()
    expect(within(summary).queryByRole('heading', { name: 'Orders' })).toBeNull()
    const value = (label: string) => within(summary).getByText(label).nextElementSibling?.textContent
    expect(value('Order WhatsApp')).toBe('9876543210')
    expect(value('Support WhatsApp')).toBe('9000000001')
    expect(summary.textContent).not.toContain('•')
  })

  it('reads Not added for a missing order number and drops an empty support row', async () => {
    renderAccount('APPROVED', 10)
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    act(() => {
      useOnboardingStore.getState().updateRuntime({ orderWhatsapp: '', supportWhatsapp: '' })
    })

    const summary = screen.getByLabelText('Store summary')
    expect(within(summary).getByText('Order WhatsApp').nextElementSibling?.textContent).toBe('Not added')
    expect(within(summary).queryByText('Support WhatsApp')).toBeNull()
  })
})

describe('what a save clears from the shared account cache', () => {
  it('drops only the categories and the context after a Step 4 save', async () => {
    stubReferencePages()
    const save = vi.spyOn(vendorOnboardingService, 'saveCategories').mockResolvedValue(undefined)
    await cacheEveryResource()
    renderAccount('APPROVED', 7)
    fireEvent.click(await screen.findByRole('button', { name: /^Step 4,/ }))
    await screen.findByRole('button', { name: /Step 4,.*You are here/ })
    await waitFor(() => expect(continueDisabled('Continue')).toBe(false))
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft,
      categories: [...draft.categories, { id: 11, name: 'Smoothies', businessTypeId: 7, description: null, imageUrl: null, displayOrder: 2 }],
    }), 4))
    expect(peekVendorContext('91')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(useOnboardingStore.getState().draft.currentStep).not.toBe(4))

    expect(save).toHaveBeenCalledWith('91', [11])
    expect(cachedResources()).toEqual(['profile', 'products', 'skus', 'checkout'])
    expect(peekVendorContext('91')).toBeNull()
  })

  it('drops only the checkout settings and the context after a Step 7 save', async () => {
    vi.spyOn(vendorOnboardingService, 'saveCheckoutOptions').mockResolvedValue(undefined)
    await cacheEveryResource()
    renderAccount('APPROVED', 7)
    await screen.findByRole('button', { name: /Step 7,.*You are here/ })
    await waitFor(() => expect(peekVendorContext('91')).not.toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 8,.*You are here/ })

    expect(cachedResources()).toEqual(['profile', 'categories', 'products', 'skus'])
    expect(peekVendorContext('91')).toBeNull()
  })
})

describe('submitting the store for review', () => {
  it('reads the submitted context back once and shares it with the dashboard', async () => {
    seedReadyAccount('Test Road')
    renderAccount('APPROVED', 10)
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    // An unsubmitted Step 10 reads every account resource.
    await waitFor(() => expect(cachedResources()).toEqual(ALL_RESOURCES))
    const goLive = vi.spyOn(vendorOnboardingService, 'goLive').mockResolvedValue(undefined)
    const context = vi.mocked(vendorOnboardingService.getVendorContext)
    const readsBefore = context.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Submit for review' }))
    await waitFor(() => expect(goLive).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(context.mock.calls.length).toBe(readsBefore + 1))
    // Go-live changes everything the account holds.
    expect(cachedResources()).toEqual([])

    // The dashboard's provider reads through the same cache, so opening it costs nothing.
    const shared = await loadVendorContext('91', vendorOnboardingService.getVendorContext)
    expect(shared.approvalStatus).toBe('APPROVED')
    expect(context.mock.calls.length).toBe(readsBefore + 1)
  })
})

describe('step messages', () => {
  const saveNote = (text: string) => {
    const note = screen.getByText(text)
    // In the footer beside Continue, not in the scrolling step a vendor may never scroll through.
    expect(document.getElementById('onboarding-form-scroll')!.contains(note)).toBe(false)
    return note
  }

  it('shows what saving a catalog step cannot undo beside Continue, only while it reaches the account', async () => {
    renderAccount('APPROVED', 7)
    fireEvent.click(await screen.findByRole('button', { name: /^Step 4,/ }))
    await screen.findByRole('button', { name: /Step 4,.*You are here/ })
    saveNote('Saved categories can’t be removed here.')

    fireEvent.click(screen.getByRole('button', { name: /^Step 5,/ }))
    await screen.findByRole('button', { name: /Step 5,.*You are here/ })
    saveNote('Saved products can only be made inactive.')

    act(() => useOnboardingStore.getState().updateDraft((draft) => ({ ...draft, catalogSource: 'sample' })))
    expect(screen.queryByText('Saved products can only be made inactive.')).toBeNull()
  })

  it('notes that store details are saved but not shown until approval', async () => {
    renderAccount('APPROVED', 9)
    await screen.findByRole('button', { name: /Step 9,.*You are here/ })
    saveNote('Saved now, but shown here only after approval.')
  })

  it('drops the store details note once the store is under review and Step 9 is read-only', async () => {
    renderAccount('PENDING')
    fireEvent.click(await screen.findByRole('button', { name: /^Step 9,/ }))
    await screen.findByRole('button', { name: /Step 9,.*You are here/ })
    expect(screen.queryByText('Saved now, but shown here only after approval.')).toBeNull()
  })

  it('states the size limit once, with no usage count', async () => {
    renderAccount('APPROVED', 11, 1, 1)
    await openSizes()
    expect(screen.getAllByText('You’ve reached your plan’s limit, counting sizes already saved to your store.')).toHaveLength(1)
    expect(screen.queryByText(/sizes used/)).toBeNull()
  })

  it('keeps step guidance in the description instead of a notice', async () => {
    renderAccount('APPROVED', 8)
    await screen.findByRole('button', { name: /Step 8,.*You are here/ })
    expect(screen.getByText('Choose how customers pay, and pick one default.')).toBeTruthy()
    expect(screen.queryByText('Choose accepted methods and one default.')).toBeNull()
  })
})

describe('catalog rules after submission', () => {
  const stepLabel = (step: number) => screen.getByRole('button', { name: new RegExp(`^Step ${step},`) }).getAttribute('aria-label')
  const openStep = async (step: number) => {
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^Step ${step},`) }))
    await screen.findByRole('button', { name: new RegExp(`^Step ${step},.*You are here`) })
  }
  // A category saved after go-live, still without a product.
  const withEmptyCategory = () => vi.mocked(vendorOnboardingService.getVendorCategories).mockResolvedValue([
    { vendorCategoryId: 500, platformCategoryId: 10, name: 'Juices', imageUrl: null },
    { vendorCategoryId: 501, platformCategoryId: 20, name: 'Teas', imageUrl: null },
  ])
  // A product saved after go-live, still without a size.
  const withSizelessProduct = () => vi.mocked(vendorOnboardingService.getVendorProducts).mockResolvedValue([
    { vendorProductId: 900, platformProductId: 31, platformCategoryId: 10, name: 'Test Juice', measurementId: 2 },
    { vendorProductId: 901, platformProductId: 32, platformCategoryId: 10, name: 'Test Tea', measurementId: 2 },
  ])

  it.each(['APPROVED', 'PENDING'])('a %s store marks Step 5 and blocks it while a category has no product', async (approvalStatus) => {
    withEmptyCategory()
    renderAccount(approvalStatus)
    await openStep(5)

    await waitFor(() => expect(stepLabel(5)).toMatch(/needs attention/i))
    const panel = document.getElementById('category-products-20')!
    expect(within(panel).getByText('Needs a product')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))

    await waitFor(() => expect(document.body.textContent).toContain('Choose at least one product in Teas.'))
    expect(useOnboardingStore.getState().draft.currentStep).toBe(5)
  })

  it('an approved store marks Step 6, starts a blank size for a product without one, and blocks it', async () => {
    withSizelessProduct()
    renderAccount('APPROVED', 11, 5)
    await openSizes()

    await waitFor(() => expect(stepLabel(6)).toMatch(/needs attention/i))
    const tea = screen.getByRole('group', { name: 'Test Tea' })
    expect(within(tea).getByText('Needs a size')).toBeTruthy()
    // The same starter row as setup, unmarked: the product has no saved size yet.
    const starter = within(tea).getByLabelText('Quantity') as HTMLInputElement
    expect(starter.value).toBe('')
    expect(tea.querySelector('.border-dashed')).toBeNull()
    expect(within(tea).queryByRole('group', { name: /not saved/ })).toBeNull()
    // The saved product's own size is left as it was.
    expect(useOnboardingStore.getState().draft.skus.filter((sku) => sku.productId === 31)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(starter.getAttribute('aria-invalid')).toBe('true'))
    expect(screen.queryByText('Changes saved.')).toBeNull()
    expect(vendorOnboardingService.createSkus).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().draft.currentStep).toBe(6)
  })

  it('lands an approved store on Step 5 after a Step 4 save leaves a category without a product', async () => {
    vi.spyOn(vendorOnboardingService, 'saveCategories').mockImplementation(async () => { withEmptyCategory() })
    renderAccount('APPROVED')
    await openStep(4)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(4))
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft,
      categories: [...draft.categories, { id: 20, businessTypeId: 7, name: 'Teas', description: null, imageUrl: null, displayOrder: 2 }],
    }), 4))

    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))

    await screen.findByRole('button', { name: /Step 5,.*You are here/ })
    expect(vendorOnboardingService.saveCategories).toHaveBeenCalledWith('91', [20])
    await waitFor(() => expect(within(document.getElementById('category-products-20')!).getByText('Needs a product')).toBeTruthy())
  })

  it('lands an approved store on Step 6 after a Step 5 save, with a starter size for the new product', async () => {
    vi.spyOn(vendorOnboardingService, 'assignProducts').mockImplementation(async () => { withSizelessProduct() })
    renderAccount('APPROVED', 11, 5)
    await openStep(5)
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(5))
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft,
      products: [...draft.products, { id: 32, name: 'Test Tea', description: null, imageUrl: null, measurementId: 2, measurementName: null, categoryId: 10 }],
    }), 5))

    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))

    await screen.findByRole('button', { name: /Step 6,.*You are here/ })
    expect(vendorOnboardingService.assignProducts).toHaveBeenCalledWith('91', 10, [32])
    const tea = await screen.findByRole('group', { name: 'Test Tea' })
    expect((await within(tea).findByLabelText('Quantity') as HTMLInputElement).value).toBe('')
    expect(tea.querySelector('.border-dashed')).toBeNull()
  })

  // A list not read yet is unknown, not empty: marking from it would flag a complete catalog.
  it.each([['an approved store', 11], ['a store in setup', 7]])('%s marks no step before its own reads land', async (_, nextStep) => {
    vi.mocked(vendorOnboardingService.getVendorSkus).mockReturnValue(new Promise(() => {}))
    const products = deferred<Awaited<ReturnType<typeof vendorOnboardingService.getVendorProducts>>>()
    vi.mocked(vendorOnboardingService.getVendorProducts).mockReturnValue(products.promise)
    renderAccount('APPROVED', nextStep)

    await openStep(4)
    await waitFor(() => expect(useOnboardingStore.getState().draft.categories.map(({ id }) => id)).toEqual([10]))
    expect(stepLabel(5)).not.toMatch(/needs attention/i)

    await openStep(5)
    products.resolve([{ vendorProductId: 900, platformProductId: 31, platformCategoryId: 10, name: 'Test Juice', measurementId: 2 }])
    await waitFor(() => expect(useOnboardingStore.getState().loadedSteps).toContain(5))
    expect(stepLabel(5)).not.toMatch(/needs attention/i)
    expect(stepLabel(6)).not.toMatch(/needs attention/i)
  })

  it('leaves a store under review unmarked and unblocked on Step 6, where sizes cannot be added', async () => {
    withSizelessProduct()
    renderAccount('PENDING')
    await openSizes()
    // Its catalog is in hand, and Step 5 has nothing missing.
    expect(stepLabel(5)).not.toMatch(/needs attention/i)
    expect(stepLabel(6)).not.toMatch(/needs attention/i)
    expect(screen.queryByText('Needs a size')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await screen.findByRole('button', { name: /Step 7,.*You are here/ })
    expect(document.body.textContent).not.toContain('Add a size for Test Tea.')
  })
})

describe('unsaved store details on Step 10', () => {
  const restyle = () => act(() => useOnboardingStore.getState().updateDraft((draft) => ({
    ...draft, storefront: { ...draft.storefront, themePreset: null, fontFamily: 'Poppins', buttonShape: 'PILL' },
  }), 9))
  const submit = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog.textContent).toContain('unsaved store details will be saved first')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit for review' }))
  }
  async function openReview() {
    seedReadyAccount('Test Road')
    renderAccount('APPROVED', 10)
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    await waitFor(() => expect(cachedResources()).toEqual(ALL_RESOURCES))
  }

  it('names the changes without blocking, and Discard puts them back', async () => {
    await openReview()
    const before = useOnboardingStore.getState().draft.storefront
    restyle()

    expect(screen.getByRole('heading', { name: 'Your store is ready' })).toBeTruthy()
    expect(screen.getByText('Store changes will be saved when you submit: Font, Button shape.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))

    expect(useOnboardingStore.getState().draft.storefront).toEqual(before)
    expect(screen.queryByText(/Store changes will be saved/)).toBeNull()
  })

  it('still blocks on invalid store details, with no notice', async () => {
    await openReview()
    act(() => useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft, storefront: { ...draft.storefront, storeName: 'ab' },
    }), 9))

    expect(document.getElementById('readiness-issues')).not.toBeNull()
    expect(screen.queryByText(/Store changes will be saved/)).toBeNull()
  })

  it('saves them before going live', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveStorefront').mockResolvedValue(undefined)
    const goLive = vi.spyOn(vendorOnboardingService, 'goLive').mockResolvedValue(undefined)
    await openReview()
    restyle()
    await submit()

    await waitFor(() => expect(goLive).toHaveBeenCalledTimes(1))
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][1].theme).toMatchObject({ fontFamily: 'Poppins', buttonShape: 'PILL' })
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(goLive.mock.invocationCallOrder[0])
    expect(useOnboardingStore.getState().editedSteps).not.toContain(9)
  })

  it('does not go live when that save fails, and sends it again on retry', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveStorefront')
      .mockRejectedValueOnce(new Error('Could not save the store')).mockResolvedValue(undefined)
    const goLive = vi.spyOn(vendorOnboardingService, 'goLive').mockResolvedValue(undefined)
    await openReview()
    // A WhatsApp number lives in runtime alone, so nothing persisted marks it unsaved.
    act(() => useOnboardingStore.getState().updateRuntime({ supportWhatsapp: '9000000001' }, 9))
    await submit()

    expect((await screen.findAllByText('Could not save the store')).length).toBeGreaterThan(0)
    expect(goLive).not.toHaveBeenCalled()

    await waitFor(() => expect(continueDisabled('Submit for review')).toBe(false))
    await submit()
    await waitFor(() => expect(goLive).toHaveBeenCalledTimes(1))
    expect(save).toHaveBeenCalledTimes(2)
  })
})

describe('the primary action on a revisited step', () => {
  it('reads Continue until something changes, and then writes nothing on the way forward', async () => {
    const save = vi.spyOn(vendorOnboardingService, 'saveStorefront').mockResolvedValue(undefined)
    seedReadyAccount('Test Road')
    renderAccount('APPROVED', 10)
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    await waitFor(() => expect(cachedResources()).toEqual(ALL_RESOURCES))

    fireEvent.click(screen.getByRole('button', { name: 'Edit store' }))
    await screen.findByRole('button', { name: /Step 9,.*You are here/ })
    await waitFor(() => expect(continueDisabled('Continue')).toBe(false))
    expect(screen.queryByText(/Unsaved changes/)).toBeNull()

    act(() => useOnboardingStore.getState().updateDraft((draft) => ({
      ...draft, storefront: { ...draft.storefront, themePreset: null, fontFamily: 'Poppins' },
    }), 9))
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy()
    expect(screen.getByText('Unsaved changes: Font')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    expect(save).not.toHaveBeenCalled()
  })

  it('advances one step, not back to where the vendor came from', async () => {
    seedReadyAccount('Test Road')
    renderAccount('APPROVED', 10)
    await screen.findByRole('button', { name: /Step 10,.*You are here/ })
    await waitFor(() => expect(cachedResources()).toEqual(ALL_RESOURCES))

    fireEvent.click(screen.getByRole('button', { name: /^Step 3,/ }))
    await screen.findByRole('button', { name: /Step 3,.*You are here/ })
    await waitFor(() => expect(continueDisabled('Continue')).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await screen.findByRole('button', { name: /Step 4,.*You are here/ })
    expect(vendorOnboardingService.saveBusinessType).not.toHaveBeenCalled()
  })
})
