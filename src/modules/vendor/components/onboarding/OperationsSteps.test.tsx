// @vitest-environment jsdom

import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render as renderBare, screen, waitFor, within } from '@testing-library/react'
import { accountSkuId, localSkuId } from '../../lib/onboarding-sku-id'
import { createOnboardingStore, useOnboardingStore } from '../../store/onboarding-store'
import { OnboardingStoreContext } from '../../store/onboarding-store-context'
import type { DraftCategory, DraftSku, SelectedProduct, ValidationIssue } from '../../types/onboarding'
import { OnboardingFeedbackProvider } from './OnboardingFeedbackProvider'
import { PaymentStep, SkuStep } from './OperationsSteps'

const render = (ui: ReactNode) => renderBare(ui, { wrapper: OnboardingFeedbackProvider })

afterEach(() => {
  cleanup()
  useOnboardingStore.getState().abandonDraft()
  useOnboardingStore.getState().setStoreSubmission(null)
  vi.restoreAllMocks()
})

function category(id: number, name: string): DraftCategory {
  return { id, name, businessTypeId: 7, description: null, imageUrl: null, displayOrder: null }
}

// Measurement 3 is COUNT in the sample catalog, and `pcs` is its first unit, so the
// reconcile effect leaves these sizes untouched.
function product(id: number, name: string, categoryId: number): SelectedProduct {
  return { id, name, description: null, imageUrl: null, measurementId: 3, measurementName: null, categoryId }
}

function sizeFor(productId: number, prices: Pick<DraftSku, 'listPrice' | 'salePrice'>): DraftSku {
  return {
    id: localSkuId(productId, []),
    productId,
    name: `Product ${productId}`,
    description: '',
    skuType: 'ITEM',
    measurementType: 'COUNT',
    unit: 'pcs',
    quantity: 1,
    active: true,
    homeDelivery: true,
    storePickup: true,
    ...prices,
  }
}

const fruits = category(10, 'Fruits')
const dairy = category(20, 'Dairy')
// The two faulty products sit in different categories, so the auto-open behaviour has to
// choose between category panels rather than products inside one panel.
const productA = product(501, 'Apples', fruits.id)
const productB = product(502, 'Butter', dairy.id)
const skuA = sizeFor(productA.id, { listPrice: 100, salePrice: 150 })
const skuB = sizeFor(productB.id, { listPrice: 100, salePrice: 150 })

const issues: ValidationIssue[] = [
  { step: 6, field: `sku-${skuA.id}-sale-price`, message: 'Discounted price cannot exceed MRP.' },
  { step: 6, field: `sku-${skuB.id}-sale-price`, message: 'Discounted price cannot exceed MRP.' },
]

function seedDraft(
  products: SelectedProduct[] = [productA, productB],
  skus: DraftSku[] = [skuA, skuB],
  categories: DraftCategory[] = [fruits, dairy],
) {
  useOnboardingStore.getState().updateDraft((current) => ({ ...current, categories, products, skus }))
}

function panel(key: number | 'other') {
  const details = document.getElementById(`sku-category-${key}`)
  if (!(details instanceof HTMLDetailsElement)) throw new Error(`Expected a panel for category ${key}`)
  return details
}

function summaryElement(details: HTMLDetailsElement) {
  const summary = details.querySelector('summary')
  if (!summary) throw new Error(`Expected a summary in ${details.id}`)
  return summary
}

function summaryOf(details: HTMLDetailsElement) {
  return summaryElement(details).textContent ?? ''
}

// The category's product-count line under its name.
function metaOf(details: HTMLDetailsElement) {
  return summaryElement(details).querySelector('p')?.textContent ?? ''
}

const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

// The vendor toggling a panel: the browser flips `open`, then fires a non-bubbling toggle.
function setPanelOpen(key: number | 'other', open: boolean) {
  act(() => {
    const details = panel(key)
    details.open = open
    fireEvent(details, new Event('toggle'))
  })
}

function input(id: string) {
  const element = document.getElementById(id)
  if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement)) {
    throw new Error(`Expected a form control #${id}`)
  }
  return element
}

const salePriceInput = (sku: DraftSku) => input(`sku-${sku.id}-sale-price`) as HTMLInputElement

describe('SkuStep failed-Continue panel', () => {
  it('opens the category of the first faulty product when issues first arrive', () => {
    seedDraft()
    const { rerender } = render(<SkuStep issues={[]} />)

    // Move the vendor off the first category so the issue effect has something to do.
    setPanelOpen(dairy.id, true)
    expect(panel(dairy.id).open).toBe(true)
    expect(panel(fruits.id).open).toBe(false)

    rerender(<SkuStep issues={issues} />)

    expect(panel(fruits.id).open).toBe(true)
    expect(panel(dairy.id).open).toBe(false)
  })

  it('keeps the vendor in a second faulty category while editing its price', () => {
    seedDraft()
    render(<SkuStep issues={issues} />)
    expect(panel(fruits.id).open).toBe(true)

    // The vendor opens the second faulty product's category to fix it.
    setPanelOpen(dairy.id, true)
    expect(panel(dairy.id).open).toBe(true)

    const price = salePriceInput(skuB)
    price.focus()
    fireEvent.change(price, { target: { value: '9' } })

    expect(useOnboardingStore.getState().draft.skus.find((sku) => sku.id === skuB.id)?.salePrice).toBe(9)
    // The stale issues must not drag the accordion back to the first faulty category.
    expect(panel(dairy.id).open).toBe(true)
    expect(panel(fruits.id).open).toBe(false)
  })

  it('keeps the vendor in a second faulty category when its issue is resolved', () => {
    seedDraft()
    const { rerender } = render(<SkuStep issues={[issues[0], issues[1]]} />)
    expect(panel(fruits.id).open).toBe(true)

    setPanelOpen(dairy.id, true)
    expect(panel(dairy.id).open).toBe(true)

    // B's issue is fixed: the wizard passes a new, shrunken list.
    rerender(<SkuStep issues={[issues[0]]} />)

    expect(panel(dairy.id).open).toBe(true)
    expect(panel(fruits.id).open).toBe(false)
  })

  it('still opens the category of the first faulty product when a new issue arrives', () => {
    seedDraft()
    const { rerender } = render(<SkuStep issues={issues} />)

    setPanelOpen(dairy.id, true)
    expect(panel(dairy.id).open).toBe(true)

    const newIssue: ValidationIssue = { step: 6, field: `sku-${skuA.id}-list-price`, message: 'Required field.' }
    rerender(<SkuStep issues={[...issues, newIssue]} />)

    expect(panel(fruits.id).open).toBe(true)
    expect(panel(dairy.id).open).toBe(false)
  })
})

describe('SkuStep category grouping', () => {
  const pricedA = sizeFor(productA.id, { listPrice: 100, salePrice: 90 })
  const unpricedB = sizeFor(productB.id, { listPrice: null, salePrice: null })

  it('renders each product inside its own category panel with a product count', () => {
    seedDraft([productA, productB], [pricedA, unpricedB])
    render(<SkuStep issues={[]} />)

    const fruitsPanel = panel(fruits.id)
    const dairyPanel = panel(dairy.id)
    // Single-open accordion: the first category starts open.
    expect(fruitsPanel.open).toBe(true)
    expect(dairyPanel.open).toBe(false)

    expect(fruitsPanel.querySelector(`#product-${productA.id}`)).not.toBeNull()
    expect(fruitsPanel.querySelector(`#product-${productB.id}`)).toBeNull()
    expect(dairyPanel.querySelector(`#product-${productB.id}`)).not.toBeNull()
    expect(dairyPanel.querySelector(`#product-${productA.id}`)).toBeNull()
    expect(within(fruitsPanel).getByRole('heading', { level: 4, name: 'Apples' }).id).toBe(`sku-product-${productA.id}`)
    expect(within(dairyPanel).getByRole('heading', { level: 4, name: 'Butter' }).id).toBe(`sku-product-${productB.id}`)

    // The meta line is the count alone, priced or not: no pricing status.
    expect(summaryOf(fruitsPanel)).toContain('Fruits')
    expect(metaOf(fruitsPanel)).toBe('1 product')
    expect(summaryOf(dairyPanel)).toContain('Dairy')
    expect(metaOf(dairyPanel)).toBe('1 product')
    for (const details of [fruitsPanel, dairyPanel]) {
      expect(summaryOf(details)).not.toMatch(/pricing|All priced/)
    }

    // Each product offers its own "+ Size" action, named for the product.
    expect(within(fruitsPanel).getByRole('button', { name: 'Add another size to Apples' })).toBeTruthy()
    expect(within(dairyPanel).getByRole('button', { name: 'Add another size to Butter' })).toBeTruthy()
  })

  it('counts every product in a category and prompts when no panel is open', () => {
    const cheese = product(503, 'Cheese', dairy.id)
    seedDraft(
      [productA, productB, cheese],
      [pricedA, unpricedB, sizeFor(cheese.id, { listPrice: null, salePrice: null })],
    )
    render(<SkuStep issues={[]} />)

    expect(metaOf(panel(dairy.id))).toBe('2 products')
    expect(summaryOf(panel(dairy.id))).not.toMatch(/pricing/)
    expect(screen.queryByText('Tap a category to set prices.')).toBeNull()

    setPanelOpen(fruits.id, false)

    expect(panel(fruits.id).open).toBe(false)
    expect(panel(dairy.id).open).toBe(false)
    expect(screen.getByText('Tap a category to set prices.')).toBeTruthy()
  })

  it('collects a product whose category is not in the draft under Other products', () => {
    const stray = product(509, 'Mystery Box', 99)
    seedDraft([productA, stray], [pricedA, sizeFor(stray.id, { listPrice: 50, salePrice: 40 })], [fruits])
    render(<SkuStep issues={[]} />)

    const other = panel('other')
    expect(summaryOf(other)).toContain('Other products')
    expect(other.querySelector(`#product-${stray.id}`)).not.toBeNull()
    expect(panel(fruits.id).querySelector(`#product-${stray.id}`)).toBeNull()
    expect(document.getElementById('sku-category-99')).toBeNull()
  })
})

describe('SkuStep category panel', () => {
  it('puts the chevron first in the summary and the count pill last', () => {
    seedDraft()
    render(<SkuStep issues={[]} />)

    const summary = summaryElement(panel(fruits.id))
    const first = summary.firstElementChild
    expect(first?.getAttribute('aria-hidden')).toBe('true')
    expect(first?.querySelector('svg')).not.toBeNull()
    expect(summary.lastElementChild?.textContent).toBe('1')
    expect(summary.querySelector('h3')?.textContent).toBe('Fruits')
  })

  it('shows "No products" for an empty category', () => {
    seedDraft([productA], [skuA], [fruits, dairy])
    render(<SkuStep issues={[]} />)

    expect(metaOf(panel(dairy.id))).toBe('No products')
    expect(summaryElement(panel(dairy.id)).lastElementChild?.textContent).toBe('0')
  })
})

describe('SkuStep size row', () => {
  it('exposes Quantity, Unit, MRP, Discounted price, status and remove in order within the size group', () => {
    seedDraft([productA], [skuA], [fruits])
    render(<SkuStep issues={[]} />)

    const quantity = input(`sku-${skuA.id}-quantity`)
    const row = quantity.closest('fieldset')
    if (!row) throw new Error('Expected the quantity input inside a size fieldset')
    expect(row.getAttribute('aria-label')).toMatch(/^Apples, .+ size$/)
    const group = within(panel(fruits.id)).getByRole('group', { name: row.getAttribute('aria-label')! })
    expect(group).toBe(row)
    // The product block is itself a group named by its heading, and holds the row.
    const productBlock = within(panel(fruits.id)).getByRole('group', { name: 'Apples' })
    expect(productBlock.id).toBe(`product-${productA.id}`)
    expect(productBlock.contains(row)).toBe(true)

    const controls = [
      within(group).getByLabelText('Quantity'),
      within(group).getByLabelText('Unit'),
      within(group).getByLabelText('MRP (₹)'),
      within(group).getByLabelText('Discounted price (₹)'),
      within(group).getByRole('switch'),
      within(group).getByRole('button', { name: /^Remove / }),
    ]
    expect(controls.slice(0, 4).map((control) => control.id)).toEqual([
      `sku-${skuA.id}-quantity`,
      `sku-${skuA.id}-unit`,
      `sku-${skuA.id}-list-price`,
      `sku-${skuA.id}-sale-price`,
    ])
    expect(controls[1].tagName).toBe('SELECT')
    for (let index = 1; index < controls.length; index += 1) {
      expect(follows(controls[index - 1], controls[index])).toBe(true)
    }
    expect(within(group).queryByLabelText('Price (₹)')).toBeNull()
  })

  it('renders each field error directly below its own input, tied to it', () => {
    seedDraft([productA], [skuA], [fruits])
    const listIssue: ValidationIssue = { step: 6, field: `sku-${skuA.id}-list-price`, message: 'MRP must be greater than zero.' }
    render(<SkuStep issues={[issues[0], listIssue]} />)

    const price = salePriceInput(skuA)
    const error = document.getElementById(`${price.id}-error`)
    expect(error?.tagName).toBe('P')
    expect(error?.textContent).toBe('Discounted price cannot exceed MRP.')
    expect(price.getAttribute('aria-invalid')).toBe('true')
    expect(price.getAttribute('aria-describedby')?.split(/\s+/)).toContain(`${price.id}-error`)
    // In the input's own cell, straight after it, so it sits before the row's remove button.
    expect(price.nextElementSibling).toBe(error)
    const remove = screen.getByRole('button', { name: /^Remove / })
    expect(follows(error!, remove)).toBe(true)

    const mrp = input(`sku-${skuA.id}-list-price`)
    const mrpError = document.getElementById(`${mrp.id}-error`)
    expect(mrpError?.textContent).toBe('MRP must be greater than zero.')
    expect(mrp.getAttribute('aria-invalid')).toBe('true')
    expect(mrp.getAttribute('aria-describedby')?.split(/\s+/)).toContain(`${mrp.id}-error`)
    expect(mrp.nextElementSibling).toBe(mrpError)
    // Inputs without an issue carry no error.
    expect(document.getElementById(`sku-${skuA.id}-quantity-error`)).toBeNull()
    expect(input(`sku-${skuA.id}-quantity`).getAttribute('aria-invalid')).toBeNull()
  })

  it('keeps Required field errors under quantity and discounted price, with status and remove in the row grid', () => {
    seedDraft([productA], [skuA], [fruits])
    render(
      <SkuStep
        issues={[
          { step: 6, field: `sku-${skuA.id}-quantity`, message: 'Required field.' },
          { step: 6, field: `sku-${skuA.id}-sale-price`, message: 'Required field.' },
        ]}
      />,
    )

    const quantity = input(`sku-${skuA.id}-quantity`)
    const price = salePriceInput(skuA)
    const quantityError = document.getElementById(`${quantity.id}-error`)
    const priceError = document.getElementById(`${price.id}-error`)
    for (const [control, error] of [[quantity, quantityError], [price, priceError]] as const) {
      expect(error?.textContent).toBe('Required field.')
      expect(control.nextElementSibling).toBe(error)
      expect(error?.parentElement).toBe(control.parentElement)
      expect(control.getAttribute('aria-invalid')).toBe('true')
      expect(control.getAttribute('aria-describedby')?.split(/\s+/)).toContain(`${control.id}-error`)
    }
    // Each cell is its own column; the grid holding them also holds the switch and remove button.
    expect(quantity.parentElement).not.toBe(price.parentElement)
    const grid = quantity.parentElement?.parentElement
    if (!grid) throw new Error('Expected the quantity cell inside the row grid')
    expect(price.parentElement?.parentElement).toBe(grid)
    const row = quantity.closest('fieldset')!
    expect(grid).not.toBe(row)
    expect(row.contains(grid)).toBe(true)
    expect(grid.contains(within(row).getByRole('switch'))).toBe(true)
    expect(grid.contains(within(row).getByRole('button', { name: /^Remove / }))).toBe(true)
    // No size-level error for field issues.
    expect(document.getElementById(`sku-${skuA.id}-error`)).toBeNull()
    expect(row.getAttribute('aria-describedby')).toBeNull()
  })
})

describe('SkuStep step and size-level issues', () => {
  it('renders a size-level issue after the row grid, tied to the row', () => {
    const second: DraftSku = { ...skuA, id: localSkuId(productA.id, [skuA]), quantity: 6 }
    seedDraft([productA], [skuA, second], [fruits])
    const sizeIssue: ValidationIssue = { step: 6, field: `sku-${second.id}`, message: 'This size no longer matches its product.' }
    const priceIssue: ValidationIssue = { step: 6, field: `sku-${second.id}-sale-price`, message: 'Discounted price cannot exceed MRP.' }
    render(<SkuStep issues={[priceIssue, sizeIssue]} />)

    const row = document.getElementById(`sku-${second.id}`)
    expect(row?.tagName).toBe('FIELDSET')
    const error = document.getElementById(`sku-${second.id}-error`)
    expect(error?.textContent).toBe('This size no longer matches its product.')
    expect(row?.getAttribute('aria-describedby')?.split(/\s+/)).toContain(`sku-${second.id}-error`)
    // The field error stays in its cell; the size-level error follows the whole grid.
    const saleInput = salePriceInput(second)
    const saleError = document.getElementById(`sku-${second.id}-sale-price-error`)
    expect(saleInput.nextElementSibling).toBe(saleError)
    const remove = within(row!).getByRole('button', { name: /^Remove / })
    expect(follows(remove, error!)).toBe(true)
    expect(saleInput.parentElement?.parentElement?.contains(error)).toBe(false)
    expect(row?.contains(error)).toBe(true)
    // The other size carries no error.
    expect(document.getElementById(`sku-${skuA.id}-error`)).toBeNull()
  })

  it('renders a step-level size issue inline, described by the sizes area', () => {
    seedDraft([productA], [skuA], [fruits])
    render(<SkuStep issues={[{ step: 6, field: 'skus', message: 'Could not create size' }]} />)

    const error = document.getElementById('skus-error')
    expect(error?.textContent).toBe('Could not create size')
    const area = document.getElementById('skus')
    expect(area?.contains(error)).toBe(true)
    expect(area?.getAttribute('aria-describedby')).toBe('skus-error')
  })
})

describe('SkuStep remove and new sizes', () => {
  it("shows a product's only size with a disabled, non-interactive cross", () => {
    seedDraft([productA], [skuA], [fruits])
    render(<SkuStep issues={[]} />)

    const remove = within(panel(fruits.id)).getByRole('button', { name: 'Remove 1 pcs' })
    expect(remove.matches(':disabled')).toBe(true)
    expect(remove.className).toContain('pointer-events-none')
    expect(remove.querySelector('svg.lucide-x')).not.toBeNull()
    expect(remove.querySelector('svg[class*="trash"]')).toBeNull()
    fireEvent.click(remove)
    expect(useOnboardingStore.getState().draft.skus.map((sku) => sku.id)).toEqual([skuA.id])
  })

  it('enables the cross once the product has a second size', () => {
    const second: DraftSku = { ...skuA, id: localSkuId(productA.id, [skuA]), quantity: 6 }
    seedDraft([productA], [skuA, second], [fruits])
    render(<SkuStep issues={[]} />)

    const remove = within(panel(fruits.id)).getByRole('button', { name: 'Remove 6 pcs' })
    expect(remove.matches(':disabled')).toBe(false)
    expect(remove.className).not.toContain('pointer-events-none')
  })

  it('removes one of two sizes immediately, without asking first', () => {
    const second: DraftSku = { ...skuA, id: localSkuId(productA.id, [skuA]), quantity: 6 }
    seedDraft([productA], [skuA, second], [fruits])
    render(<SkuStep issues={[]} />)

    fireEvent.click(within(panel(fruits.id)).getByRole('button', { name: 'Remove 6 pcs' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByText('Remove this size?')).toBeNull()
    expect(useOnboardingStore.getState().draft.skus.map((sku) => sku.id)).toEqual([skuA.id])
    expect(within(panel(fruits.id)).queryByRole('button', { name: 'Remove 6 pcs' })).toBeNull()
    // The size left behind is now the product's only one, so its cross locks.
    expect(within(panel(fruits.id)).getByRole('button', { name: 'Remove 1 pcs' }).matches(':disabled')).toBe(true)
  })

  it('moves focus to the product\'s "+ Size" after removing a size', async () => {
    const second: DraftSku = { ...skuA, id: localSkuId(productA.id, [skuA]), quantity: 6 }
    seedDraft([productA], [skuA, second], [fruits])
    render(<SkuStep issues={[]} />)

    const remove = within(panel(fruits.id)).getByRole('button', { name: 'Remove 6 pcs' })
    remove.focus()
    fireEvent.click(remove)

    const add = within(panel(fruits.id)).getByRole('button', { name: 'Add another size to Apples' })
    await waitFor(() => expect(document.activeElement).toBe(add))
  })

  it('adds a blank size with "+ Size" and leaves the previous size untouched', () => {
    seedDraft([productA], [skuA], [fruits])
    render(<SkuStep issues={[]} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add another size to Apples' }))

    const skus = useOnboardingStore.getState().draft.skus
    expect(skus).toHaveLength(2)
    const added = skus[1]
    expect(added).toMatchObject({ quantity: null, listPrice: null, salePrice: null, unit: 'pcs' })
    expect((input(`sku-${added.id}-quantity`) as HTMLInputElement).value).toBe('')
    expect((input(`sku-${added.id}-list-price`) as HTMLInputElement).value).toBe('')
    expect((input(`sku-${added.id}-sale-price`) as HTMLInputElement).value).toBe('')
    expect(input(`sku-${added.id}-unit`).value).toBe('pcs')
    expect((input(`sku-${skuA.id}-quantity`) as HTMLInputElement).value).toBe('1')
  })

  it('scaffolds a blank first size for a product without one', () => {
    seedDraft([productA], [], [fruits])
    render(<SkuStep issues={[]} />)

    const skus = useOnboardingStore.getState().draft.skus
    expect(skus).toHaveLength(1)
    expect(skus[0]).toMatchObject({ productId: productA.id, quantity: null, listPrice: null, salePrice: null, unit: 'pcs' })
    expect((input(`sku-${skus[0].id}-quantity`) as HTMLInputElement).value).toBe('')
  })
})

describe('SkuStep builds from saved products only', () => {
  // Apples is saved without a size; Butter was picked on Step 5 and not saved.
  function seedPickedButter() {
    seedDraft([productA, productB], [], [fruits, dairy])
    act(() => useOnboardingStore.setState({
      editedSteps: [5],
      savedBaselines: { 4: { categories: [fruits, dairy] }, 5: { products: [productA] }, 6: { skus: [] } },
    }))
  }

  it('shows no product box and scaffolds no size for an unsaved product', () => {
    seedPickedButter()
    render(<SkuStep issues={[]} />)

    expect(document.getElementById(`product-${productB.id}`)).toBeNull()
    expect(metaOf(panel(dairy.id))).toBe('No products')
    const skus = useOnboardingStore.getState().draft.skus
    expect(skus.map((sku) => sku.productId)).toEqual([productA.id])
  })

  it('gives a saved product without a size a normal starter row', () => {
    seedPickedButter()
    render(<SkuStep issues={[]} />)

    const [starter] = useOnboardingStore.getState().draft.skus
    expect(starter).toMatchObject({ productId: productA.id, quantity: null, active: true })
    expect((input(`sku-${starter.id}-quantity`) as HTMLInputElement).value).toBe('')
  })
})

describe('SkuStep keeps one size switched on', () => {
  const second: DraftSku = { ...skuA, id: localSkuId(productA.id, [skuA]), quantity: 6, active: false }
  const statusOf = (heading: string) => within(panel(fruits.id)).getByRole('switch', { name: new RegExp(`^${heading} status`) })
  const refusal = () => screen.queryByText('Turn on at least one size for Apples.')

  it('refuses to switch off or remove a product’s last switched-on size', () => {
    seedDraft([productA], [skuA, second], [fruits])
    render(<SkuStep issues={[]} />)

    fireEvent.click(statusOf('1 pcs'))
    expect(refusal()?.closest('[data-slot="toast"]')).toBeTruthy()
    fireEvent.click(within(panel(fruits.id)).getByRole('button', { name: 'Remove 1 pcs' }))
    expect(useOnboardingStore.getState().draft.skus).toEqual([skuA, second])
  })

  it('lets any other size be switched off or removed', () => {
    seedDraft([productA], [skuA, { ...second, active: true }], [fruits])
    render(<SkuStep issues={[]} />)

    fireEvent.click(statusOf('1 pcs'))
    expect(useOnboardingStore.getState().draft.skus.map((sku) => sku.active)).toEqual([false, true])
    fireEvent.click(within(panel(fruits.id)).getByRole('button', { name: 'Remove 1 pcs' }))
    expect(useOnboardingStore.getState().draft.skus.map((sku) => sku.id)).toEqual([second.id])
    expect(refusal()).toBeNull()
  })
})

describe('SkuStep read-only size row', () => {
  it('gives the saved price cells accessible MRP and Discounted price context, MRP first', () => {
    const saved: DraftSku = { ...sizeFor(productA.id, { listPrice: 100, salePrice: 90 }), id: accountSkuId(4001) }
    seedDraft([productA], [saved], [fruits])
    useOnboardingStore.getState().setStoreSubmission({ storeIdentifier: 'test-store', approvalStatus: 'PENDING', vendorStatus: 'ACTIVE' })
    render(<SkuStep issues={[]} />)

    const row = within(panel(fruits.id)).getByRole('group', { name: /^Apples, .+ size$/ })
    expect(within(row).queryByLabelText('Quantity')).toBeNull()
    // The visible amounts stay bare; the smallest element around each one that also carries
    // its label is the cell, and that cell reads as "<label> <amount>" and nothing else.
    const cell = (amount: string, label: string) => {
      let element: HTMLElement | null = within(row).getByText(amount)
      while (element && element !== row && !element.textContent?.includes(label)) element = element.parentElement
      return (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
    }
    expect(cell('₹90', 'Discounted price')).toMatch(/^Discounted price:? ?₹90$/)
    expect(cell('₹100', 'MRP')).toMatch(/^MRP:? ?₹100$/)
    expect(follows(within(row).getByText('₹100'), within(row).getByText('₹90'))).toBe(true)
  })
})

describe('SkuStep saved size status after submission', () => {
  const saved: DraftSku = { ...sizeFor(productA.id, { listPrice: 100, salePrice: 90 }), id: accountSkuId(4001) }

  it('lets an approved store edit a saved size in place, keeping its account ID', () => {
    seedDraft([productA], [saved], [fruits])
    useOnboardingStore.getState().setStoreSubmission({ storeIdentifier: 'test-store', approvalStatus: 'APPROVED', vendorStatus: 'ACTIVE' })
    render(<SkuStep issues={[]} />)

    const row = within(panel(fruits.id)).getByRole('group', { name: /^Apples, .+ size$/ })
    fireEvent.change(within(row).getByLabelText('Quantity'), { target: { value: '3' } })
    fireEvent.change(within(row).getByLabelText('Unit'), { target: { value: 'dozen' } })
    fireEvent.change(within(row).getByLabelText('MRP (₹)'), { target: { value: '120' } })
    fireEvent.change(within(row).getByLabelText('Discounted price (₹)'), { target: { value: '110' } })
    fireEvent.click(within(row).getByRole('switch'))

    expect(useOnboardingStore.getState().draft.skus).toEqual([expect.objectContaining({
      id: accountSkuId(4001), quantity: 3, unit: 'dozen', listPrice: 120, salePrice: 110, active: false,
    })])
  })

  it('lets an approved store remove a saved size only while its product keeps another', () => {
    const second: DraftSku = { ...saved, id: accountSkuId(4002), quantity: 2 }
    const butterSize: DraftSku = { ...sizeFor(productB.id, { listPrice: 50, salePrice: 45 }), id: accountSkuId(4003) }
    seedDraft([productA, productB], [saved, second, butterSize])
    useOnboardingStore.getState().setStoreSubmission({ storeIdentifier: 'test-store', approvalStatus: 'APPROVED', vendorStatus: 'ACTIVE' })
    render(<SkuStep issues={[]} />)

    const butter = within(panel(dairy.id)).getByRole('button', { name: /^Remove / })
    expect(butter.matches(':disabled')).toBe(true)
    expect(butter.className).toContain('pointer-events-none')

    const removes = within(panel(fruits.id)).getAllByRole('button', { name: /^Remove / })
    expect(removes).toHaveLength(2)
    expect(removes.every((button) => !button.matches(':disabled'))).toBe(true)
    fireEvent.click(removes[1])

    expect(useOnboardingStore.getState().draft.skus.map((sku) => sku.id)).toEqual([accountSkuId(4001), accountSkuId(4003)])
    // The product's remaining size is now its only one, so it cannot be removed too.
    const remaining = within(panel(fruits.id)).getByRole('button', { name: /^Remove / })
    expect(remaining.matches(':disabled')).toBe(true)
  })

  it('keeps saved size controls disabled while the store is under review', () => {
    seedDraft([productA], [saved, { ...saved, id: accountSkuId(4002), quantity: 2 }], [fruits])
    useOnboardingStore.getState().setStoreSubmission({ storeIdentifier: 'test-store', approvalStatus: 'PENDING', vendorStatus: 'ACTIVE' })
    render(<SkuStep issues={[]} />)

    const [row] = within(panel(fruits.id)).getAllByRole('group', { name: /^Apples, .+ size$/ })
    const status = within(row).getByRole('switch')
    expect(status.matches(':disabled')).toBe(true)
    expect(status.getAttribute('title')).toBe('Sizes and prices unlock after approval.')
    const remove = within(row).getByRole('button', { name: /^Remove / })
    expect(remove.matches(':disabled')).toBe(true)
    expect(remove.className).not.toContain('pointer-events-none')
    expect(remove.getAttribute('title')).toBe('Sizes and prices unlock after approval.')
  })
})

describe('SkuStep marks only optional extra sizes', () => {
  const rowOf = (sku: DraftSku) => {
    const row = document.getElementById(`sku-${sku.id}`)
    if (!(row instanceof HTMLFieldSetElement)) throw new Error(`Expected a size row for ${sku.id}`)
    return row
  }
  // Every row keeps the same border width and padding, so marking one never moves it.
  const dashed = (row: HTMLElement) => {
    expect(row.className).toMatch(/\bborder-2\b/)
    expect(row.className).not.toMatch(/inset_3px|bg-\[var\(--ob-brand-soft\)\]/)
    return row.className.includes('border-dashed')
  }
  // A whole class, not a focus or hover variant of one.
  const tinted = (element: HTMLElement) => element.className.split(/\s+/)
    .some((name) => name === 'bg-[var(--ob-brand-soft)]' || name === 'ring-[var(--ob-brand-soft)]')
  const keyLine = () => screen.queryByText(/saved yet|marked like this/i)
  const second: DraftSku = { ...skuA, id: localSkuId(productA.id, [skuA]), quantity: 6 }

  function seedSaved(skus: DraftSku[], savedSkus: DraftSku[] = [skuA]) {
    seedDraft([productA], skus, [fruits])
    act(() => useOnboardingStore.setState({
      savedBaselines: { 4: { categories: [fruits] }, 5: { products: [productA] }, 6: { skus: savedSkus } },
    }))
  }

  it('marks nothing on a product without a saved size: starter, filled or extra rows', () => {
    seedSaved([], [])
    render(<SkuStep issues={[]} />)
    const [starter] = useOnboardingStore.getState().draft.skus
    expect(dashed(rowOf(starter))).toBe(false)

    fireEvent.change(input(`sku-${starter.id}-quantity`), { target: { value: '2' } })
    fireEvent.change(input(`sku-${starter.id}-list-price`), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add another size to Apples' }))
    const extra = useOnboardingStore.getState().draft.skus.at(-1)!

    for (const sku of [starter, extra]) {
      expect(dashed(rowOf(sku))).toBe(false)
      expect(rowOf(sku).getAttribute('aria-label')).not.toMatch(/saved|changes/)
      expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull()
    }
    expect(keyLine()).toBeNull()
  })

  it('dashes a size added to a product that has a saved size, and names it not saved', () => {
    seedSaved([skuA])
    render(<SkuStep issues={[]} />)
    expect(dashed(rowOf(skuA))).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Add another size to Apples' }))
    const added = useOnboardingStore.getState().draft.skus.at(-1)!

    expect(dashed(rowOf(added))).toBe(true)
    expect(rowOf(added).getAttribute('aria-label')).toMatch(/, not saved$/)
    expect(dashed(rowOf(skuA))).toBe(false)
    expect(keyLine()).toBeNull()
  })

  it('tints only the changed input of an edited saved size and swaps its remove for Undo', () => {
    seedSaved([skuA, second], [skuA, second])
    render(<SkuStep issues={[]} />)

    fireEvent.change(salePriceInput(skuA), { target: { value: '90' } })

    const row = rowOf(skuA)
    expect(dashed(row)).toBe(false)
    expect(row.getAttribute('aria-label')).toMatch(/, unsaved changes$/)
    expect(tinted(salePriceInput(skuA))).toBe(true)
    for (const key of ['quantity', 'unit', 'list-price']) expect(tinted(input(`sku-${skuA.id}-${key}`))).toBe(false)
    expect(within(row).queryByRole('button', { name: /^Remove/ })).toBeNull()
    expect(within(row).getByRole('button', { name: 'Undo changes' })).toBeTruthy()
    // The untouched saved size keeps its remove action and no marks.
    expect(within(rowOf(second)).getByRole('button', { name: 'Remove 6 pcs' })).toBeTruthy()
    expect(tinted(salePriceInput(second))).toBe(false)
    expect(keyLine()).toBeNull()
  })

  it('Undo restores the saved values and brings the remove action back', () => {
    seedSaved([skuA, second], [skuA, second])
    render(<SkuStep issues={[]} />)
    fireEvent.change(input(`sku-${skuA.id}-quantity`), { target: { value: '3' } })
    fireEvent.change(salePriceInput(skuA), { target: { value: '90' } })
    fireEvent.click(within(panel(fruits.id)).getByRole('switch', { name: /^3 pcs status/ }))

    const undo = within(rowOf(skuA)).getByRole('button', { name: 'Undo changes' })
    expect(tinted(within(rowOf(skuA)).getByRole('switch'))).toBe(true)
    undo.focus()
    fireEvent.click(undo)

    expect(useOnboardingStore.getState().draft.skus.find((sku) => sku.id === skuA.id)).toEqual(skuA)
    const remove = within(rowOf(skuA)).getByRole('button', { name: 'Remove 1 pcs' })
    // The same control changes its job, so focus stays on it.
    expect(document.activeElement).toBe(remove)
    expect(rowOf(skuA).getAttribute('aria-label')).not.toMatch(/changes|saved/)
    expect(tinted(salePriceInput(skuA))).toBe(false)
    expect(tinted(within(rowOf(skuA)).getByRole('switch'))).toBe(false)
  })

  it('moves focus to the quantity when Undo leaves a product’s only size with an inert cross', async () => {
    seedSaved([skuA])
    render(<SkuStep issues={[]} />)
    fireEvent.change(salePriceInput(skuA), { target: { value: '90' } })

    const undo = within(rowOf(skuA)).getByRole('button', { name: 'Undo changes' })
    undo.focus()
    fireEvent.click(undo)

    expect(within(rowOf(skuA)).getByRole('button', { name: 'Remove 1 pcs' }).matches(':disabled')).toBe(true)
    await waitFor(() => expect(document.activeElement).toBe(input(`sku-${skuA.id}-quantity`)))
  })

  it('refuses an Undo that would switch off the product’s last switched-on size', () => {
    const savedOff: DraftSku = { ...skuA, active: false }
    // Saved: 1 pcs off, 6 pcs on. Now 1 pcs is on and 6 pcs off, both unsaved.
    seedSaved([skuA, { ...second, active: false }], [savedOff, second])
    render(<SkuStep issues={[]} />)

    fireEvent.click(within(rowOf(skuA)).getByRole('button', { name: 'Undo changes' }))

    expect(screen.getByText('Turn on at least one size for Apples.')).toBeTruthy()
    expect(useOnboardingStore.getState().draft.skus.find((sku) => sku.id === skuA.id)?.active).toBe(true)
  })

  it('drops every mark once the sizes are saved', () => {
    seedSaved([skuA])
    render(<SkuStep issues={[]} />)
    fireEvent.change(salePriceInput(skuA), { target: { value: '90' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add another size to Apples' }))
    const added = useOnboardingStore.getState().draft.skus.at(-1)!

    act(() => useOnboardingStore.setState((state) => ({
      editedSteps: [], savedBaselines: { ...state.savedBaselines, 6: { skus: state.draft.skus } },
    })))

    expect(dashed(rowOf(added))).toBe(false)
    expect(tinted(salePriceInput(skuA))).toBe(false)
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull()
  })
})

describe('SkuStep on a provided setup store', () => {
  it('edits that store’s sizes and opens the category of its first faulty one', () => {
    const store = createOnboardingStore('memory')
    store.setState((state) => ({
      draft: { ...state.draft, categories: [fruits, dairy], products: [productA, productB], skus: [skuA, skuB] },
    }))
    const step = (found: ValidationIssue[]) => (
      <OnboardingStoreContext value={store}><SkuStep issues={found} /></OnboardingStoreContext>
    )
    const { rerender } = render(step([]))
    fireEvent.change(input(`sku-${skuB.id}-sale-price`), { target: { value: '90' } })

    expect(store.getState().draft.skus.find((sku) => sku.id === skuB.id)?.salePrice).toBe(90)
    expect(useOnboardingStore.getState().draft.skus).toEqual([])

    rerender(step([issues[1]]))
    expect(panel(dairy.id).open).toBe(true)
  })
})

it('sells a product measured in SIZE by quantity and letter, so a pack of three M can be priced', () => {
  const shirt = { ...product(601, 'T-shirt', fruits.id), measurementId: 8 }
  const size = { ...sizeFor(shirt.id, { listPrice: 500, salePrice: 400 }), measurementType: 'SIZE', unit: 'S', quantity: null }
  seedDraft([shirt], [size], [fruits])
  render(<SkuStep issues={[]} />)

  const row = document.getElementById(`sku-${size.id}`)
  if (!row) throw new Error('Expected the size row')
  const unit = within(row).getByLabelText<HTMLSelectElement>('Unit')
  expect([...unit.options].map((option) => option.text)).toEqual(['S', 'M', 'L', 'XL', 'XXL'])

  fireEvent.change(within(row).getByLabelText('Quantity'), { target: { value: '3' } })
  fireEvent.change(unit, { target: { value: 'M' } })
  expect(useOnboardingStore.getState().draft.skus[0]).toMatchObject({ measurementType: 'SIZE', unit: 'M', quantity: 3 })
  expect(screen.getByRole('group', { name: 'T-shirt, 3 M size' })).toBeTruthy()
})

describe('PaymentStep with methods setup does not offer', () => {
  it('lists each as kept, with no control for it', () => {
    useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      payments: [
        ...current.payments,
        { type: 'ONLINE', enabled: true, isDefault: false },
        { type: 'IN_STORE_PAYMENT', label: 'Pay at the store', enabled: true, isDefault: true },
      ],
    }), 8)
    render(<PaymentStep issues={[]} />)
    expect(screen.getByText('Your bank transfer is kept and can’t be changed here.')).toBeTruthy()
    expect(screen.getByText('Your “Pay at the store” payment is kept as your default and can’t be changed here.')).toBeTruthy()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  })
})

describe('PaymentStep UPI QR picker', () => {
  it('rejects a non-image and keeps UPI fields editable', () => {
    useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      payments: current.payments.map((payment) => payment.type === 'PRE_PAID'
        ? { ...payment, enabled: true, isDefault: true }
        : payment),
    }), 8)
    render(<PaymentStep issues={[]} />)
    expect(screen.getByText('No QR uploaded')).toBeTruthy()
    fireEvent.change(document.getElementById('upi-qr-file')!, {
      target: { files: [new File(['heic'], 'qr.heic', { type: 'image/heic' })] },
    })
    expect(document.getElementById('upi-qr-file-error')?.textContent).toContain('JPEG, PNG, WebP or GIF')
    expect(useOnboardingStore.getState().runtime.upiQrFile).toBeNull()
    expect(screen.getByLabelText('UPI ID')).toBeTruthy()
  })
})
