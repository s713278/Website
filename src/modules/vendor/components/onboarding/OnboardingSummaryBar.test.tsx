// @vitest-environment jsdom

import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createEmptyOnboardingDraft } from '../../data/onboarding-defaults'
import { useOnboardingStore } from '../../store/onboarding-store'
import type { DraftSku } from '../../types/onboarding'
import { OnboardingSummaryBar } from './OnboardingSummaryBar'

beforeEach(() => useOnboardingStore.getState().abandonDraft())
afterEach(cleanup)

function size(patch: Partial<DraftSku>): DraftSku {
  return {
    id: 'draft-sku-31-1',
    productId: 31,
    name: 'Tomatoes',
    description: '',
    skuType: 'ITEM',
    measurementType: 'WEIGHT',
    unit: 'kg',
    quantity: 1,
    listPrice: 50,
    salePrice: 40,
    active: true,
    homeDelivery: true,
    storePickup: true,
    ...patch,
  }
}

const category = (id: number) => ({ id, name: `Category ${id}`, businessTypeId: null, description: null, imageUrl: null, displayOrder: null })
const product = (id: number) => ({ id, categoryId: 10, name: `Product ${id}`, description: null, imageUrl: null, measurementId: null, measurementName: null })

/** Two categories, three products and three sizes that could be sold, beside some that could not. */
function stockDraft() {
  const draft = createEmptyOnboardingDraft()
  draft.categories = [category(10), category(11)]
  draft.products = [product(31), product(32), product(33)]
  draft.skus = [
    size({}),
    size({ id: 'draft-sku-31-2', quantity: 2 }),
    // The same quantity and unit on another product is not a duplicate.
    size({ id: 'draft-sku-32-1', productId: 32 }),
    size({ id: 'draft-sku-31-3', quantity: 3, active: false }),
    size({ id: 'draft-sku-31-4', quantity: null }),
    // Two sizes of one product that repeat each other: neither can be sold.
    size({ id: 'draft-sku-33-1', productId: 33 }),
    size({ id: 'draft-sku-33-2', productId: 33 }),
  ]
  useOnboardingStore.setState({ draft })
}

function submit(approvalStatus: string) {
  useOnboardingStore.setState({
    storeSubmission: { storeIdentifier: 'test-store', approvalStatus, vendorStatus: 'ACTIVE' },
  })
}

const bar = () => screen.getByRole('contentinfo', { name: 'Setup summary' })
const valueOf = (label: string) => within(bar()).getByText(label, { selector: 'dt' }).nextElementSibling?.textContent

describe('OnboardingSummaryBar', () => {
  it('counts the draft, taking only active, valid sizes as configured', () => {
    stockDraft()
    render(<OnboardingSummaryBar />)

    expect(valueOf('Categories')).toBe('2 Selected')
    expect(valueOf('Products')).toBe('3 Added')
    expect(valueOf('Sizes')).toBe('3 Configured')
  })

  it('shows the account’s counts over the draft’s', () => {
    stockDraft()
    render(
      <OnboardingSummaryBar
        accountParts={{
          categories: [{ id: 10, name: 'Fresh Juices' }],
          products: [
            { id: 31, name: 'Mango Juice', categoryId: 10, imageUrl: null },
            { id: 34, name: 'Lime Juice', categoryId: 10, imageUrl: null },
          ],
          sizes: 7,
        }}
      />,
    )

    expect(valueOf('Categories')).toBe('1 Selected')
    expect(valueOf('Products')).toBe('2 Added')
    expect(valueOf('Sizes')).toBe('7 Configured')
  })

  it('takes each account count on its own, including none', () => {
    stockDraft()
    render(<OnboardingSummaryBar accountParts={{ sizes: 0 }} />)

    expect(valueOf('Categories')).toBe('2 Selected')
    expect(valueOf('Products')).toBe('3 Added')
    expect(valueOf('Sizes')).toBe('0 Configured')
  })

  it('shows the setup time before the store is submitted', () => {
    render(<OnboardingSummaryBar />)

    expect(valueOf('Total time')).toBe('~10 Minutes')
    expect(within(bar()).queryByText('Store status')).toBeNull()
  })

  it.each([
    ['PENDING', 'Under review'],
    ['APPROVED', 'Approved'],
  ])('shows the store status in place of the setup time once submitted (%s)', (approvalStatus, status) => {
    submit(approvalStatus)
    render(<OnboardingSummaryBar />)

    expect(valueOf('Store status')).toBe(status)
    expect(within(bar()).queryByText('Total time')).toBeNull()
    expect(within(bar()).queryByText('~10 Minutes')).toBeNull()
  })

  it.each([null, 'PENDING', 'APPROVED'])('says sizes, never SKUs or WhatsApp Orders (approval: %s)', (approvalStatus) => {
    stockDraft()
    if (approvalStatus) submit(approvalStatus)
    render(<OnboardingSummaryBar />)

    expect(within(bar()).getByText('Sizes')).toBeTruthy()
    expect(bar().textContent).not.toMatch(/sku|whatsapp orders/i)
  })
})
