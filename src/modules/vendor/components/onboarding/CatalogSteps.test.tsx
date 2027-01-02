// @vitest-environment jsdom

import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render as renderBare, screen, waitFor, within } from '@testing-library/react'
import categoryFallbackImage from '@/assets/onboarding/category-fallback.svg'
import productFallbackImage from '@/assets/onboarding/product-fallback.svg'
import { vendorOnboardingService } from '@/shared/api'
import { createOnboardingStore, useOnboardingStore } from '../../store/onboarding-store'
import { OnboardingStoreContext } from '../../store/onboarding-store-context'
import { writeReferenceCache } from '../../lib/onboarding-catalog-cache'
import { ONBOARDING_CONFIG } from '../../types/onboarding'
import { invalidateOnboardingResources } from '../../lib/onboarding-resource-cache'
import { readCategoryReferenceFirstPage, readProductReferenceFirstPage, resetFirstPageReadsForTests } from '../../hooks/use-onboarding-catalog'
import { OnboardingFeedbackProvider } from './OnboardingFeedbackProvider'
import { BusinessStep, CategoryStep, ProductStep } from './CatalogSteps'

const render = (ui: ReactNode) => renderBare(ui, { wrapper: OnboardingFeedbackProvider })

// The reference cache is module-level with no reset; 48 other keys push every earlier entry out.
function emptyReferenceCache() {
  for (let index = 0; index < 48; index++) {
    writeReferenceCache(
      `test-filler:${index}`,
      { items: [], pageNumber: 0, pageSize: 9, totalElements: 0, totalPages: 0, lastPage: true },
      false,
    )
  }
}

afterEach(() => {
  cleanup()
  useOnboardingStore.getState().abandonDraft()
  useOnboardingStore.getState().setProductLimit(null)
  useOnboardingStore.getState().setAccountCatalog({ categoryIds: [], productIds: [] })
  vi.restoreAllMocks()
  vi.useRealTimers()
  invalidateOnboardingResources()
  resetFirstPageReadsForTests()
  // Flat catalog uses one cache key per mode; clear it so tests do not share pages.
  emptyReferenceCache()
})

function setCatalogDraft(
  businessTypeId: number,
  categories: Array<{
    id: number
    name: string
    businessTypeId: number
    description: string | null
    imageUrl: string | null
    displayOrder: number | null
  }>,
) {
  useOnboardingStore.getState().updateDraft((current) => ({
    ...current,
    catalogSource: 'account',
    business: {
      ...current.business,
      businessType: {
        id: businessTypeId,
        name: 'Test business',
        icon: null,
        displayOrder: null,
      },
    },
    categories,
    products: [],
  }), 3)
}

function imageFor(selector: string) {
  const image = document.querySelector(selector)
  if (!(image instanceof HTMLImageElement)) {
    throw new Error(`Expected an image matching ${selector}`)
  }
  return image
}

describe('catalog step reference images', () => {
  it('tries a category icon, then image_path, then the category fallback', async () => {
    const icon = 'https://cdn.example.test/categories/icon.svg'
    const imagePath = 'https://cdn.example.test/categories/image.jpg'
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue({
      items: [{
        id: 4101,
        businessTypeId: 41,
        name: 'Produce',
        description: 'Fresh produce',
        icon,
        imageUrl: imagePath,
        displayOrder: 1,
      }],
      pageNumber: 0,
      pageSize: 12,
      totalElements: 1,
      totalPages: 1,
      lastPage: true,
    })
    setCatalogDraft(41, [])

    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    const image = await waitFor(() => imageFor('#categories img'))

    expect(image.getAttribute('src')).toBe(icon)
    fireEvent.error(image)
    await waitFor(() => expect(image.getAttribute('src')).toBe(imagePath))
    fireEvent.error(image)
    await waitFor(() => expect(image.getAttribute('src')).toBe(categoryFallbackImage))
  })

  it('tries a product icon, then image_path, then the product fallback', async () => {
    const icon = 'https://cdn.example.test/products/icon.svg'
    const imagePath = 'https://cdn.example.test/products/image.jpg'
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue({
      items: [{
        id: 4201,
        name: 'Tomatoes',
        description: 'Fresh tomatoes',
        icon,
        imageUrl: imagePath,
        measurementId: null,
        measurementName: 'COUNT',
      }],
      pageNumber: 0,
      pageSize: 12,
      totalElements: 1,
      totalPages: 1,
      lastPage: true,
    })
    setCatalogDraft(42, [{
      id: 420,
      businessTypeId: 42,
      name: 'Produce',
      description: null,
      imageUrl: null,
      displayOrder: 1,
    }])

    render(<ProductStep issues={[]} confirm={() => undefined} />)
    const image = await waitFor(() => imageFor('#products img'))

    expect(image.getAttribute('src')).toBe(icon)
    fireEvent.error(image)
    await waitFor(() => expect(image.getAttribute('src')).toBe(imagePath))
    fireEvent.error(image)
    await waitFor(() => expect(image.getAttribute('src')).toBe(productFallbackImage))
  })
})

describe('resumed selections take the artwork the account did not send', () => {
  const art = (name: string) => `https://cdn.example.test/resumed/${name}`
  const category = (id: number, icon: string | null, imageUrl: string | null) =>
    ({ id, businessTypeId: 45, name: `Category ${id}`, description: null, icon, imageUrl, displayOrder: id })
  const product = (id: number, icon: string | null = null, imageUrl: string | null = null) =>
    ({ id, name: `Item ${id}`, description: null, icon, imageUrl, measurementId: null, measurementName: 'COUNT' })
  const card = (name: string) => screen.getByRole('button', { name: new RegExp(name) })
  const source = (name: string) => card(name).querySelector('img')?.getAttribute('src')
  const cardNames = (pattern: RegExp) =>
    screen.getAllByRole('button', { name: pattern }).map((item) => item.textContent?.match(pattern)?.[0])

  /** Steps through icon, image_path and the bundled fallback as each fails to load. */
  async function expectSources(name: string, sources: string[]) {
    for (const [index, expected] of sources.entries()) {
      await waitFor(() => expect(source(name)).toBe(expected))
      if (index < sources.length - 1) fireEvent.error(card(name).querySelector('img')!)
    }
  }

  function resumeProducts(products: Array<ReturnType<typeof product>>) {
    setCatalogDraft(46, [{ id: 460, businessTypeId: 46, name: 'Bakery', description: null, imageUrl: null, displayOrder: 1 }])
    useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      products: products.map((item) => ({ ...item, measurementName: null, categoryId: 460 })),
    }), 5)
  }

  const page = <T,>(items: T[], pageNumber = 0, lastPage = true) =>
    ({ items, pageNumber, pageSize: ONBOARDING_CONFIG.productPageSize, totalElements: items.length, totalPages: lastPage ? pageNumber + 1 : pageNumber + 2, lastPage })

  it('shows a saved category’s loaded artwork, still first, without touching the draft', async () => {
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue(page([
      category(4502, art('other.svg'), null),
      category(4501, art('saved.svg'), art('saved.jpg')),
    ]))
    setCatalogDraft(45, [category(4501, null, null)])
    const draft = useOnboardingStore.getState().draft

    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 4502/ })

    expect(cardNames(/Category \d+/)).toEqual(['Category 4501', 'Category 4502'])
    expect(card('Category 4501').getAttribute('aria-pressed')).toBe('true')
    expect(source('Category 4502')).toBe(art('other.svg'))
    await expectSources('Category 4501', [art('saved.svg'), art('saved.jpg'), categoryFallbackImage])
    expect(useOnboardingStore.getState().draft).toBe(draft)
  })

  it('shows a saved product’s loaded artwork, still first, without touching the draft', async () => {
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue(page([
      product(4602, art('other.svg')),
      product(4601, art('saved.svg'), art('saved.jpg')),
    ]))
    resumeProducts([product(4601)])
    const draft = useOnboardingStore.getState().draft

    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Item 4602/ })

    expect(cardNames(/Item \d+/)).toEqual(['Item 4601', 'Item 4602'])
    expect(source('Item 4602')).toBe(art('other.svg'))
    await expectSources('Item 4601', [art('saved.svg'), art('saved.jpg'), productFallbackImage])
    expect(useOnboardingStore.getState().draft).toBe(draft)
  })

  it('keeps the account’s product photo when the platform entry has none', async () => {
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue(page([product(4611)]))
    resumeProducts([product(4611, null, art('vendor.jpg'))])

    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Item 4611/ })

    await expectSources('Item 4611', [art('vendor.jpg'), productFallbackImage])
  })

  it('shows a later page’s saved product from the draft, or once its page arrives', async () => {
    const size = ONBOARDING_CONFIG.productPageSize
    const read = vi.spyOn(vendorOnboardingService, 'getProductsByCategory')
      .mockResolvedValueOnce(page(Array.from({ length: size }, (_, index) => product(4620 + index)), 0, false))
      .mockResolvedValueOnce(page([product(4698), product(4699, art('later.svg'))], 1))
    resumeProducts([product(4698, null, art('vendor.jpg')), product(4699)])

    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Item 4620/ })

    expect(source('Item 4698')).toBe(art('vendor.jpg'))
    expect(source('Item 4699')).toBe(productFallbackImage)
    expect(read).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Show more products' }))
    await waitFor(() => expect(source('Item 4699')).toBe(art('later.svg')))
    expect(read).toHaveBeenCalledTimes(2)
    expect(source('Item 4698')).toBe(art('vendor.jpg'))
    expect(cardNames(/Item \d+/).slice(0, 2)).toEqual(['Item 4698', 'Item 4699'])
  })
})

describe('product step messages', () => {
  const product = (id: number, name: string) => ({
    id, name, description: null, icon: null, imageUrl: null, measurementId: null, measurementName: 'COUNT',
  })

  function renderProducts() {
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue({
      items: [product(4301, 'Skim Milk'), product(4302, 'Cow Milk')],
      pageNumber: 0, pageSize: 12, totalElements: 2, totalPages: 1, lastPage: true,
    })
    setCatalogDraft(43, [{ id: 430, businessTypeId: 43, name: 'Dairy', description: null, imageUrl: null, displayOrder: 1 }])
    return render(<ProductStep issues={[]} confirm={() => undefined} />)
  }

  it('states the plan limit once, even after the vendor tries another product', async () => {
    useOnboardingStore.getState().setProductLimit(1)
    renderProducts()
    fireEvent.click(await screen.findByRole('button', { name: /Skim Milk/ }))
    fireEvent.click(screen.getByRole('button', { name: /Cow Milk/ }))

    expect(screen.getAllByText(/reached your plan.s limit of 1 products/)).toHaveLength(1)
    expect(screen.getByRole('button', { name: /Cow Milk/ }).getAttribute('aria-pressed')).toBe('false')
  })

  it('answers a tap on a saved product in one short sentence', async () => {
    renderProducts()
    fireEvent.click(await screen.findByRole('button', { name: /Skim Milk/ }))
    act(() => useOnboardingStore.getState().setAccountCatalog({ categoryIds: [430], productIds: [4301] }))
    fireEvent.click(screen.getByRole('button', { name: /Skim Milk/ }))

    const notice = screen.getByText('Skim Milk is saved. Set inactive in the next step.')
    expect(notice.closest('[data-slot="toast"]')?.className).toContain('bg-amber-50')
  })

  it('shows a dismissible toast outside the product grid without removing the saved product', async () => {
    const { container } = renderProducts()
    fireEvent.click(await screen.findByRole('button', { name: /Skim Milk/ }))
    act(() => useOnboardingStore.getState().setAccountCatalog({ categoryIds: [430], productIds: [4301] }))
    fireEvent.click(screen.getByRole('button', { name: /Skim Milk/ }))
    const notice = screen.getByText(/Skim Milk is saved/)
    expect(container.contains(notice)).toBe(false)
    expect(screen.getByRole('button', { name: /Skim Milk/ }).getAttribute('aria-pressed')).toBe('true')
    const viewport = notice.closest('[data-slot="toast-viewport"]')
    if (!viewport) throw new Error('Toast viewport missing')
    fireEvent.mouseEnter(viewport)
    fireEvent.click(await screen.findByRole('button', { name: 'Close toast' }))
    await waitFor(() => expect(screen.queryByText(/Skim Milk is saved/)).toBeNull())
  })

  it('removes the product toast when leaving the step', async () => {
    const { unmount } = renderProducts()
    fireEvent.click(await screen.findByRole('button', { name: /Skim Milk/ }))
    act(() => useOnboardingStore.getState().setAccountCatalog({ categoryIds: [430], productIds: [4301] }))
    fireEvent.click(screen.getByRole('button', { name: /Skim Milk/ }))
    expect(screen.getByText(/Skim Milk is saved/)).toBeTruthy()
    unmount()
    expect(screen.queryByText(/Skim Milk is saved/)).toBeNull()
  })

})

describe('category step messages', () => {
  it('shows a saved-category refusal as an amber toast', async () => {
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue({
      items: [{ id: 4401, businessTypeId: 44, name: 'Pickles', description: null, icon: null, imageUrl: null, displayOrder: 1 }],
      pageNumber: 0, pageSize: 12, totalElements: 1, totalPages: 1, lastPage: true,
    })
    setCatalogDraft(44, [{ id: 4401, businessTypeId: 44, name: 'Pickles', description: null, imageUrl: null, displayOrder: 1 }])
    useOnboardingStore.getState().setAccountCatalog({ categoryIds: [4401], productIds: [] })
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    const card = await screen.findByRole('button', { name: /Pickles/ })
    fireEvent.click(card)
    expect(screen.getByText('Pickles is saved and can’t be removed here.').closest('[data-slot="toast"]')?.className).toContain('bg-amber-50')
  })

  it('drops an unsaved category’s hidden products without asking', async () => {
    const pickles = { id: 4401, businessTypeId: 44, name: 'Pickles', description: null, imageUrl: null, displayOrder: 1 }
    const jams = { ...pickles, id: 4402, name: 'Jams', displayOrder: 2 }
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue({
      items: [{ ...pickles, icon: null }, { ...jams, icon: null }],
      pageNumber: 0, pageSize: 12, totalElements: 2, totalPages: 1, lastPage: true,
    })
    setCatalogDraft(44, [pickles, jams])
    useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      products: [{ id: 9901, categoryId: jams.id, name: 'Mango jam', description: null, imageUrl: null, measurementId: null, measurementName: 'COUNT' }],
    }), 5)
    useOnboardingStore.setState({ editedSteps: [4, 5], savedBaselines: { 4: { categories: [pickles] }, 5: { products: [] } } })
    const confirm = vi.fn()
    render(<CategoryStep issues={[]} confirm={confirm} />)

    fireEvent.click(await screen.findByRole('button', { name: /Jams/ }))

    expect(confirm).not.toHaveBeenCalled()
    expect(useOnboardingStore.getState().draft.categories).toEqual([pickles])
    expect(useOnboardingStore.getState().draft.products).toEqual([])
  })

  it('shows three skeleton tiles below the list, not a spinner, while more categories load', async () => {
    const category = (id: number) => ({ id, businessTypeId: 45, name: `Category ${id}`, description: null, icon: null, imageUrl: null, displayOrder: id })
    let resolveMore: (page: Awaited<ReturnType<typeof vendorOnboardingService.getCategories>>) => void = () => undefined
    vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockResolvedValueOnce({ items: [category(4501)], pageNumber: 0, pageSize: 9, totalElements: 2, totalPages: 2, lastPage: false })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveMore = resolve }))
    setCatalogDraft(45, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    const tiles = () => document.querySelectorAll('#categories ~ div[aria-hidden="true"] > [data-slot="skeleton"]')

    fireEvent.click(await screen.findByRole('button', { name: 'Show more categories' }))

    expect((await screen.findByRole('status')).textContent).toBe('Loading more categories.')
    expect(screen.getByRole('button', { name: 'Show more categories' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('button', { name: /Category 4501/ })).toBeTruthy()
    expect(tiles()).toHaveLength(3)
    expect(document.querySelector('svg.animate-spin')).toBeNull()

    await act(async () => resolveMore({ items: [category(4502)], pageNumber: 1, pageSize: 9, totalElements: 2, totalPages: 2, lastPage: true }))
    expect(screen.getByRole('status').textContent).toBe('All categories are loaded.')
    expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0)
  })
})

describe('business step loading', () => {
  const page = (id: number) => ({
    items: [{ id, name: `Business ${id}`, icon: null, displayOrder: id }],
    pageNumber: 0, pageSize: 9, totalElements: 1, totalPages: 1, lastPage: true,
  })
  const stepSpinner = () => screen.queryByRole('status', { name: 'Loading this step' })

  it('shows only the step spinner until the first list arrives, then the search and the list', async () => {
    emptyReferenceCache()
    let resolveFirst: (value: ReturnType<typeof page>) => void = () => undefined
    const read = vi.spyOn(vendorOnboardingService, 'getBusinessTypes')
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
    useOnboardingStore.getState().updateDraft((current) => ({ ...current, catalogSource: 'account' }), 3)
    render(<BusinessStep issues={[]} />)

    expect(stepSpinner()).toBeTruthy()
    expect(screen.queryByLabelText('Search business type')).toBeNull()

    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    expect(stepSpinner()).toBeTruthy()
    await act(async () => resolveFirst(page(61)))
    expect(await screen.findByRole('button', { name: /Business 61$/ })).toBeTruthy()
    expect(stepSpinner()).toBeNull()
    expect(screen.getByLabelText('Search business type')).toBeTruthy()
  })

  it('keeps the search input mounted while a search loads, with the spinner in the list', async () => {
    emptyReferenceCache()
    let resolveSearch: (value: ReturnType<typeof page>) => void = () => undefined
    vi.spyOn(vendorOnboardingService, 'getBusinessTypes')
      .mockResolvedValueOnce(page(62))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSearch = resolve }))
    useOnboardingStore.getState().updateDraft((current) => ({ ...current, catalogSource: 'account' }), 3)
    render(<BusinessStep issues={[]} />)
    await screen.findByRole('button', { name: /Business 62$/ })

    const input = screen.getByLabelText('Search business type')
    input.focus()
    fireEvent.change(input, { target: { value: 'bakery' } })
    fireEvent.submit(screen.getByRole('search'))

    expect(await screen.findByRole('status', { name: 'Loading business types' })).toBeTruthy()
    expect(stepSpinner()).toBeNull()
    expect(screen.getByLabelText('Search business type')).toBe(input)
    expect(document.activeElement).toBe(input)

    await act(async () => resolveSearch(page(63)))
    expect(await screen.findByRole('button', { name: /Business 63$/ })).toBeTruthy()
    expect(screen.queryByRole('status', { name: 'Loading business types' })).toBeNull()
    expect(screen.getByLabelText('Search business type')).toBe(input)
  })
})

describe('business step icons', () => {
  it('shows the listed icon on the saved card when the draft’s type carries none', async () => {
    emptyReferenceCache()
    const icon = 'https://cdn.example.test/business/x.svg'
    vi.spyOn(vendorOnboardingService, 'getBusinessTypes').mockResolvedValueOnce({
      items: [
        { id: 5401, name: 'Business 5401', icon: null, displayOrder: 1 },
        { id: 5402, name: 'Business 5402', icon, displayOrder: 2 },
      ],
      pageNumber: 0, pageSize: 9, totalElements: 2, totalPages: 1, lastPage: true,
    })
    useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      catalogSource: 'account',
      business: { ...current.business, businessType: { id: 5402, name: 'Business 5402', icon: null, displayOrder: null } },
    }), 3)
    render(<BusinessStep issues={[]} />)

    const card = await screen.findByRole('button', { name: /Business 5402$/ })
    expect(card.querySelector('img')?.getAttribute('src')).toBe(icon)
  })

  it('gives a saved type on a later page its icon once that page arrives', async () => {
    const icon = 'https://cdn.example.test/business/later.svg'
    vi.spyOn(vendorOnboardingService, 'getBusinessTypes')
      .mockResolvedValueOnce({
        items: [{ id: 5411, name: 'Business 5411', icon: null, displayOrder: 1 }],
        pageNumber: 0, pageSize: 9, totalElements: 2, totalPages: 2, lastPage: false,
      })
      .mockResolvedValueOnce({
        items: [{ id: 5412, name: 'Business 5412', icon, displayOrder: 2 }],
        pageNumber: 1, pageSize: 9, totalElements: 2, totalPages: 2, lastPage: true,
      })
    useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      catalogSource: 'account',
      business: { ...current.business, businessType: { id: 5412, name: 'Business 5412', icon: null, displayOrder: null } },
    }), 3)
    render(<BusinessStep issues={[]} />)

    const saved = await screen.findByRole('button', { name: /Business 5412$/ })
    expect(saved.querySelector('img')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show more business types' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Business 5412$/ })
      .querySelector('img')?.getAttribute('src')).toBe(icon))
  })
})

describe('product step reads a category only once its panel has been opened', () => {
  const product = (id: number, name: string) => ({
    id, name, description: null, icon: null, imageUrl: null, measurementId: null, measurementName: 'COUNT',
  })
  const category = (id: number, name: string) => ({
    id, businessTypeId: 51, name, description: null, imageUrl: null, displayOrder: id,
  })

  function setup() {
    emptyReferenceCache()
    const read = vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockImplementation(async (categoryId) => ({
      items: [product(categoryId * 10 + 1, `Item of ${categoryId}`)],
      pageNumber: 0, pageSize: 12, totalElements: 1, totalPages: 1, lastPage: true,
    }))
    setCatalogDraft(51, [category(510, 'Fruit'), category(511, 'Dairy'), category(512, 'Bakery')])
    return read
  }

  const readIds = (read: ReturnType<typeof setup>) => read.mock.calls.map((call) => call[0])

  function setPanelOpen(categoryId: number, open: boolean) {
    const details = document.getElementById(`category-products-${categoryId}`)
    if (!(details instanceof HTMLDetailsElement)) throw new Error(`Expected a panel for category ${categoryId}`)
    act(() => {
      details.open = open
      fireEvent(details, new Event('toggle'))
    })
  }

  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })

  it('reads only the panel open by default on the first render', async () => {
    const read = setup()
    render(<ProductStep issues={[]} confirm={() => undefined} />)

    expect(await screen.findByRole('button', { name: /Item of 510/ })).toBeTruthy()
    await settle()

    expect(readIds(read)).toEqual([510])
  })

  it('reads another panel exactly once when it is opened, and not again on reopening', async () => {
    const read = setup()
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Item of 510/ })

    setPanelOpen(511, true)
    expect(await screen.findByRole('button', { name: /Item of 511/ })).toBeTruthy()
    expect(readIds(read)).toEqual([510, 511])

    setPanelOpen(510, true)
    setPanelOpen(511, true)
    await settle()

    expect(readIds(read)).toEqual([510, 511])
    expect(readIds(read).filter((id) => id === 510)).toHaveLength(1)
  })

  it('counts a closed panel’s selected products without reading it', async () => {
    const read = setup()
    useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      products: [{ ...product(5121, 'Rye Loaf'), categoryId: 512 }],
    }), 5)
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Item of 510/ })
    await settle()

    const summary = document.getElementById('category-products-512')?.querySelector('summary')
    expect(summary?.textContent).toContain('1 selected')
    expect(readIds(read)).toEqual([510])
  })

  const savedIn = (categoryId: number, id: number, name: string) => useOnboardingStore.getState().updateDraft((current) => ({
    ...current,
    products: [{ ...product(id, name), categoryId }],
  }), 5)
  const panel = (categoryId: number) => document.getElementById(`category-products-${categoryId}`)!

  it('shows a later-opened panel’s spinner alone, then its saved and listed products together', async () => {
    const read = setup()
    savedIn(511, 5119, 'Saved Milk')
    let resolveDairy: (page: Awaited<ReturnType<typeof vendorOnboardingService.getProductsByCategory>>) => void = () => undefined
    read.mockImplementationOnce(async () => ({
      items: [product(5101, 'Item of 510')], pageNumber: 0, pageSize: 12, totalElements: 1, totalPages: 1, lastPage: true,
    })).mockImplementationOnce(() => new Promise((resolve) => { resolveDairy = resolve }))
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Item of 510/ })

    setPanelOpen(511, true)
    await waitFor(() => expect(readIds(read)).toEqual([510, 511]))
    const dairy = within(panel(511))
    expect(dairy.getByRole('status', { name: 'Loading products' })).toBeTruthy()
    expect(dairy.queryByRole('button', { name: /Saved Milk/ })).toBeNull()
    expect(dairy.queryByLabelText('Search in Dairy')).toBeNull()

    await act(async () => resolveDairy({
      items: [product(5111, 'Item of 511')], pageNumber: 0, pageSize: 12, totalElements: 1, totalPages: 1, lastPage: true,
    }))
    expect(dairy.getByRole('button', { name: /Saved Milk/ })).toBeTruthy()
    expect(dairy.getByRole('button', { name: /Item of 511/ })).toBeTruthy()
    expect(dairy.queryByRole('status', { name: 'Loading products' })).toBeNull()
    expect(dairy.getByLabelText('Search in Dairy')).toBeTruthy()
  })

  it('shows only the error when a panel’s first read fails, then every product at once on retry', async () => {
    const read = setup()
    savedIn(510, 5109, 'Saved Mango')
    read.mockRejectedValueOnce(new Error('Products are down'))
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    const fruit = within(panel(510))

    expect(await fruit.findByText('Something went wrong')).toBeTruthy()
    expect(fruit.queryByText('Products are down')).toBeNull()
    expect(fruit.queryByRole('button', { name: /Saved Mango/ })).toBeNull()
    expect(fruit.queryByRole('button', { name: /Item of 510/ })).toBeNull()
    expect(fruit.queryByLabelText('Search in Fruit')).toBeNull()

    fireEvent.click(fruit.getByRole('button', { name: 'Try again' }))
    expect(await fruit.findByRole('button', { name: /Item of 510/ })).toBeTruthy()
    expect(fruit.getByRole('button', { name: /Saved Mango/ })).toBeTruthy()
    expect(fruit.queryByRole('alert')).toBeNull()
    expect(readIds(read)).toEqual([510, 510])
  })

  it('shows no box and reads no products for a category picked but not saved', async () => {
    const read = setup()
    act(() => useOnboardingStore.setState({
      editedSteps: [4],
      savedBaselines: { 4: { categories: [category(511, 'Dairy'), category(512, 'Bakery')] } },
    }))
    render(<ProductStep issues={[]} confirm={() => undefined} />)

    expect(await screen.findByRole('button', { name: /Item of 511/ })).toBeTruthy()
    await settle()
    expect(document.getElementById('category-products-510')).toBeNull()
    expect(readIds(read)).toEqual([511])
  })

  it('shows an empty category issue first in that panel, right under its summary', async () => {
    setup()
    render(<ProductStep issues={[{ step: 5, field: 'category-products-511', message: 'Choose at least one product in Dairy.' }]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Item of 510/ })

    // The wizard scrolls to this id. It sits above the list, which loads only once the panel
    // opens: below it, the arriving list would push the message out of view after the scroll.
    const message = screen.getByText('Choose at least one product in Dairy.')
    expect(message.id).toBe('category-products-511-error')
    const body = panel(511).querySelector(':scope > summary')!.nextElementSibling!
    expect(body.firstElementChild).toBe(message)
    expect(panel(510).querySelector('.text-destructive')).toBeNull()
  })
})

describe('first-page reads in flight are shared', () => {
  const categoryPage = (id: number) => ({
    items: [{ id, businessTypeId: 77, name: `Category ${id}`, description: null, icon: null, imageUrl: null, displayOrder: 1 }],
    pageNumber: 0, pageSize: 9, totalElements: 1, totalPages: 1, lastPage: true,
  })

  it('sends one request for two concurrent prefetches of one category list', async () => {
    let resolve: (page: ReturnType<typeof categoryPage>) => void = () => undefined
    const read = vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockImplementation(() => new Promise((settle) => { resolve = settle }))

    const first = readCategoryReferenceFirstPage('account')
    const second = readCategoryReferenceFirstPage('account')
    expect(read).toHaveBeenCalledTimes(1)
    resolve(categoryPage(7701))
    await expect(Promise.all([first, second])).resolves.toBeDefined()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('sends one request for two concurrent prefetches of one product panel, and reads again after a failure', async () => {
    const read = vi.spyOn(vendorOnboardingService, 'getProductsByCategory')
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue({ items: [], pageNumber: 0, pageSize: 12, totalElements: 0, totalPages: 0, lastPage: true })

    const failed = await Promise.allSettled([readProductReferenceFirstPage('account', 7702), readProductReferenceFirstPage('account', 7702)])
    expect(failed.map((result) => result.status)).toEqual(['rejected', 'rejected'])
    expect(read).toHaveBeenCalledTimes(1)

    await readProductReferenceFirstPage('account', 7702)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('lets a category step that mounts mid-prefetch join the read instead of sending its own', async () => {
    let resolve: (page: ReturnType<typeof categoryPage>) => void = () => undefined
    const read = vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockImplementation(() => new Promise((settle) => { resolve = settle }))
    setCatalogDraft(78, [])
    const prefetch = readCategoryReferenceFirstPage('account')
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await act(async () => { await new Promise((settle) => setTimeout(settle, 10)) })
    expect(read).toHaveBeenCalledTimes(1)

    await act(async () => resolve(categoryPage(7801)))
    await prefetch
    expect(await screen.findByRole('button', { name: /Category 7801/ })).toBeTruthy()
    expect(read).toHaveBeenCalledTimes(1)
  })
})

describe('catalog lists in sets of one page', () => {
  afterEach(() => vi.unstubAllGlobals())

  // Steps 4 and 5 show one server page per set; Step 3's business types keep their own size.
  const categorySet = ONBOARDING_CONFIG.categoryPageSize
  const productSet = ONBOARDING_CONFIG.productPageSize

  const product = (id: number) => ({
    id, name: `Item ${id}`, description: null, icon: null, imageUrl: null, measurementId: null, measurementName: 'COUNT',
  })
  const category = (id: number) => ({ id, businessTypeId: 53, name: `Category ${id}`, description: null, icon: null, imageUrl: null, displayOrder: id })
  const ids = (from: number, count: number) => Array.from({ length: count }, (_, index) => from + index)
  const shownNames = (pattern: RegExp) => screen.getAllByRole('button', { name: pattern }).map((card) => card.textContent?.match(pattern)?.[0])

  it('counts saved products in the first set and leads with them, then shows the rest on request', async () => {
    const total = productSet + 3
    const read = vi.spyOn(vendorOnboardingService, 'getProductsByCategory')
      .mockResolvedValueOnce({ items: ids(5201, productSet).map(product), pageNumber: 0, pageSize: productSet, totalElements: total, totalPages: 2, lastPage: false })
      .mockResolvedValueOnce({ items: ids(5201 + productSet, 3).map(product), pageNumber: 1, pageSize: productSet, totalElements: total, totalPages: 2, lastPage: true })
    setCatalogDraft(52, [{ id: 520, businessTypeId: 52, name: 'Bakery', description: null, imageUrl: null, displayOrder: 1 }])
    useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      products: [{ ...product(5298), categoryId: 520 }, { ...product(5299), categoryId: 520 }],
    }), 5)
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Item 5201/ })

    expect(read.mock.calls[0][1]).toMatchObject({ pageNumber: 0, pageSize: productSet })
    expect(shownNames(/Item \d+/)).toEqual(['Item 5298', 'Item 5299', ...ids(5201, productSet - 2).map((id) => `Item ${id}`)])

    fireEvent.click(screen.getByRole('button', { name: 'Show more products' }))

    expect(await screen.findByRole('button', { name: new RegExp(`Item ${5200 + total}`) })).toBeTruthy()
    expect(read.mock.calls[1][1]).toMatchObject({ pageNumber: 1, pageSize: productSet })
    expect(shownNames(/Item \d+/)).toHaveLength(total + 2)
    expect(screen.queryByRole('button', { name: 'Show more products' })).toBeNull()
  })

  it('swaps the button for scroll loading after the first Show more press, focusing the first new card', async () => {
    const observers: Array<{ callback: IntersectionObserverCallback; disconnected: boolean }> = []
    vi.stubGlobal('IntersectionObserver', class {
      entry: { callback: IntersectionObserverCallback; disconnected: boolean }
      constructor(callback: IntersectionObserverCallback) {
        this.entry = { callback, disconnected: false }
        observers.push(this.entry)
      }
      observe() {}
      disconnect() { this.entry.disconnected = true }
    })
    const read = vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockResolvedValueOnce({ items: ids(5301, categorySet).map(category), pageNumber: 0, pageSize: categorySet, totalElements: 3 * categorySet, totalPages: 3, lastPage: false })
      .mockResolvedValueOnce({ items: ids(5301 + categorySet, categorySet).map(category), pageNumber: 1, pageSize: categorySet, totalElements: 3 * categorySet, totalPages: 3, lastPage: false })
      .mockResolvedValueOnce({ items: ids(5301 + 2 * categorySet, categorySet).map(category), pageNumber: 2, pageSize: categorySet, totalElements: 3 * categorySet, totalPages: 3, lastPage: true })
    setCatalogDraft(53, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 5301/ })

    expect(observers).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Show more categories' }))
    expect(await screen.findByRole('button', { name: new RegExp(`Category ${5300 + 2 * categorySet}`) })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Show more categories' })).toBeNull()
    // Focus and the scroll observer both arrive in passive effects, after the cards render.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: new RegExp(`Category ${5301 + categorySet}`) })))

    await waitFor(() => expect(observers.filter((observer) => !observer.disconnected)).toHaveLength(1))
    const live = observers.filter((observer) => !observer.disconnected)
    act(() => live[0].callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver))

    expect(await screen.findByRole('button', { name: new RegExp(`Category ${5300 + 3 * categorySet}`) })).toBeTruthy()
    expect(read.mock.calls.map((call) => call[0]?.pageNumber)).toEqual([0, 1, 2])
  })

  it('lets a submitted store browse more business types while its saved type stays locked', async () => {
    emptyReferenceCache()
    const type = (id: number) => ({ id, name: `Business ${id}`, icon: null, displayOrder: id })
    vi.spyOn(vendorOnboardingService, 'getBusinessTypes').mockResolvedValueOnce({
      items: ids(5401, 9).map(type), pageNumber: 0, pageSize: 9, totalElements: 18, totalPages: 2, lastPage: false,
    })
    useOnboardingStore.getState().updateDraft((current) => ({ ...current, catalogSource: 'account', business: { ...current.business, businessType: type(5402) } }), 3)
    render(<BusinessStep issues={[]} readOnly />)

    // Locked cards stay pressable, so a press on another type can explain the lock.
    const card = await screen.findByRole('button', { name: /Business 5401/ })
    expect(card.matches(':disabled')).toBe(false)
    expect(card.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(card)
    expect((await screen.findByText('Business type cannot be changed now. Contact support to change it.')).closest('[data-slot="toast"]')).toBeTruthy()
    expect(useOnboardingStore.getState().draft.business.businessType?.id).toBe(5402)
    expect(screen.getByRole('button', { name: 'Show more business types' }).getAttribute('aria-disabled')).toBe('false')
  })

  it('moves focus to the first revealed card when a press reveals locked business types', async () => {
    emptyReferenceCache()
    const type = (id: number) => ({ id, name: `Business ${id}`, icon: null, displayOrder: id })
    vi.spyOn(vendorOnboardingService, 'getBusinessTypes')
      .mockResolvedValueOnce({ items: ids(5501, 9).map(type), pageNumber: 0, pageSize: 9, totalElements: 18, totalPages: 2, lastPage: false })
      .mockResolvedValueOnce({ items: ids(5510, 9).map(type), pageNumber: 1, pageSize: 9, totalElements: 18, totalPages: 2, lastPage: true })
    useOnboardingStore.getState().updateDraft((current) => ({ ...current, catalogSource: 'account' }), 3)
    render(<BusinessStep issues={[]} readOnly />)
    await screen.findByRole('button', { name: /Business 5501/ })

    fireEvent.click(screen.getByRole('button', { name: 'Show more business types' }))

    await screen.findByRole('button', { name: /Business 5518/ })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /Business 5510/ })))
  })

  it('keeps the first set of business types while the next page loads when a saved type off the first page offsets the list', async () => {
    emptyReferenceCache()
    const type = (id: number) => ({ id, name: `Business ${id}`, icon: null, displayOrder: id })
    let resolveMore: (page: Awaited<ReturnType<typeof vendorOnboardingService.getBusinessTypes>>) => void = () => undefined
    vi.spyOn(vendorOnboardingService, 'getBusinessTypes')
      .mockResolvedValueOnce({ items: ids(5701, 9).map(type), pageNumber: 0, pageSize: 9, totalElements: 27, totalPages: 3, lastPage: false })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveMore = resolve }))
    useOnboardingStore.getState().updateDraft((current) => ({ ...current, catalogSource: 'account', business: { ...current.business, businessType: type(5799) } }), 3)
    render(<BusinessStep issues={[]} readOnly />)
    await screen.findByRole('button', { name: /Business 5701/ })
    expect(shownNames(/Business \d+/)).toHaveLength(9)

    fireEvent.click(screen.getByRole('button', { name: 'Show more business types' }))

    expect((await screen.findByRole('status')).textContent).toBe('Loading more business types.')
    expect(shownNames(/Business \d+/)).toHaveLength(9)

    await act(async () => resolveMore({ items: ids(5710, 9).map(type), pageNumber: 1, pageSize: 9, totalElements: 27, totalPages: 3, lastPage: false }))
    expect(shownNames(/Business \d+/)).toHaveLength(18)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /Business 5709/ })))
  })

  it('shows a category the vendor authors at once, even with a full set already shown', async () => {
    emptyReferenceCache()
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValueOnce({
      items: ids(5601, categorySet).map(category), pageNumber: 0, pageSize: categorySet, totalElements: 2 * categorySet, totalPages: 2, lastPage: false,
    })
    setCatalogDraft(53, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: new RegExp(`Category ${5600 + categorySet}`) })

    act(() => useOnboardingStore.getState().updateDraft((current) => ({
      ...current,
      categories: [{ ...category(-1_000_001), name: 'Category authored' }],
    }), 4))

    expect(screen.getByRole('button', { name: /Category authored/ })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Category (\d+|authored)/ })).toHaveLength(categorySet)
  })

  it('leads with a newly authored category when a full set of choices was already saved', async () => {
    emptyReferenceCache()
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValueOnce({
      items: ids(5901, categorySet).map(category), pageNumber: 0, pageSize: categorySet, totalElements: 2 * categorySet, totalPages: 2, lastPage: false,
    })
    setCatalogDraft(53, ids(5990, categorySet).map(category))
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 5990/ })

    act(() => { useOnboardingStore.getState().addPendingCategory({ name: 'Category authored' }) })

    expect(shownNames(/Category (\d+|authored)/)).toEqual(['Category authored', ...ids(5990, categorySet - 1).map((id) => `Category ${id}`)])
  })

  /** The live catalog's shape: more categories than one set, paged as the request asks. */
  function listWholeCatalog(count: number) {
    const all = ids(6001, count).map((id, index) => index === count - 1 ? { ...category(id), name: 'Cakes' } : category(id))
    return vi.spyOn(vendorOnboardingService, 'getCategories').mockImplementation(async (params = {}) => {
      const pageNumber = params.pageNumber ?? 0
      const pageSize = params.pageSize ?? 12
      const items = all.slice(pageNumber * pageSize, (pageNumber + 1) * pageSize)
      const totalPages = Math.ceil(count / pageSize)
      return { items, pageNumber, pageSize, totalElements: count, totalPages, lastPage: pageNumber + 1 >= totalPages }
    })
  }

  it('finds a category far down the catalog by search at once, from one read', async () => {
    emptyReferenceCache()
    const read = listWholeCatalog(118)
    setCatalogDraft(58, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 6001/ })

    fireEvent.change(screen.getByLabelText('Search category'), { target: { value: 'cakes' } })

    expect(screen.getByRole('button', { name: /Cakes/ })).toBeTruthy()
    expect(screen.queryByText('No categories found')).toBeNull()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('still shows one set of the loaded catalog at a time, and Show more reveals the next without a read', async () => {
    emptyReferenceCache()
    const read = listWholeCatalog(118)
    setCatalogDraft(58, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 6001/ })
    expect(shownNames(/Category \d+/)).toHaveLength(categorySet)

    fireEvent.click(screen.getByRole('button', { name: 'Show more categories' }))

    expect(shownNames(/Category \d+/)).toHaveLength(2 * categorySet)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('keeps revealing loaded categories while the end of the list stays in view', async () => {
    emptyReferenceCache()
    // As a browser does: an observer reports once when it starts, then only when visibility changes.
    vi.stubGlobal('IntersectionObserver', class {
      callback: IntersectionObserverCallback
      live = true
      constructor(callback: IntersectionObserverCallback) { this.callback = callback }
      observe() {
        setTimeout(() => {
          if (this.live) act(() => this.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver))
        }, 0)
      }
      disconnect() { this.live = false }
    })
    listWholeCatalog(5 * categorySet)
    setCatalogDraft(58, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 6001/ })

    fireEvent.click(screen.getByRole('button', { name: 'Show more categories' }))

    expect(await screen.findByRole('button', { name: /Cakes/ })).toBeTruthy()
  })

  it('still offers Show more when a search matches nothing loaded, and loads the next page', async () => {
    emptyReferenceCache()
    const read = vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockResolvedValueOnce({ items: ids(5801, 9).map(category), pageNumber: 0, pageSize: 9, totalElements: 18, totalPages: 2, lastPage: false })
      .mockResolvedValueOnce({
        items: [...ids(5810, 8).map(category), { ...category(5818), name: 'Pickles' }],
        pageNumber: 1, pageSize: 9, totalElements: 18, totalPages: 2, lastPage: true,
      })
    setCatalogDraft(58, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 5801/ })

    fireEvent.change(screen.getByLabelText('Search category'), { target: { value: 'pickles' } })

    expect(screen.getByText('No categories found')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show more categories' }))

    const match = await screen.findByRole('button', { name: /Pickles/ })
    expect(read.mock.calls.map((call) => call[0]?.pageNumber)).toEqual([0, 1])
    await waitFor(() => expect(document.activeElement).toBe(match))
    expect(screen.queryByText('No categories found')).toBeNull()
  })

  it('loads only on presses while a search is active, never on scroll', async () => {
    emptyReferenceCache()
    const observers: Array<{ callback: IntersectionObserverCallback; disconnected: boolean }> = []
    vi.stubGlobal('IntersectionObserver', class {
      entry: { callback: IntersectionObserverCallback; disconnected: boolean }
      constructor(callback: IntersectionObserverCallback) {
        this.entry = { callback, disconnected: false }
        observers.push(this.entry)
      }
      observe() {}
      disconnect() { this.entry.disconnected = true }
    })
    const read = vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockResolvedValueOnce({ items: ids(5831, 9).map(category), pageNumber: 0, pageSize: 9, totalElements: 27, totalPages: 3, lastPage: false })
      .mockResolvedValueOnce({ items: ids(5840, 9).map(category), pageNumber: 1, pageSize: 9, totalElements: 27, totalPages: 3, lastPage: false })
      .mockResolvedValueOnce({ items: ids(5849, 9).map(category), pageNumber: 2, pageSize: 9, totalElements: 27, totalPages: 3, lastPage: true })
    setCatalogDraft(58, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 5831/ })

    fireEvent.change(screen.getByLabelText('Search category'), { target: { value: 'pickles' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show more categories' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Show more categories' }).getAttribute('aria-disabled')).toBe('false'))
    expect(read).toHaveBeenCalledTimes(2)

    // Unlike the unfiltered list, the press leaves the button in place and builds no scroll marker.
    expect(observers).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Show more categories' }))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3))
    expect(read.mock.calls.map((call) => call[0]?.pageNumber)).toEqual([0, 1, 2])
  })

  it('keeps focus on Show more when a search press reveals no new match', async () => {
    emptyReferenceCache()
    let resolveMore: (page: Awaited<ReturnType<typeof vendorOnboardingService.getCategories>>) => void = () => undefined
    vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockResolvedValueOnce({ items: ids(5861, 9).map(category), pageNumber: 0, pageSize: 9, totalElements: 27, totalPages: 3, lastPage: false })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveMore = resolve }))
    setCatalogDraft(58, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 5861/ })

    fireEvent.change(screen.getByLabelText('Search category'), { target: { value: 'pickles' } })
    const button = screen.getByRole('button', { name: 'Show more categories' })
    button.focus()
    fireEvent.click(button)

    expect((await screen.findByRole('status')).textContent).toBe('Loading more categories.')
    expect(document.activeElement).toBe(button)
    await act(async () => resolveMore({ items: ids(5870, 9).map(category), pageNumber: 1, pageSize: 9, totalElements: 27, totalPages: 3, lastPage: false }))
    expect(button.getAttribute('aria-disabled')).toBe('false')
    expect(document.activeElement).toBe(button)

    // The spent press must not hand focus to a match that appears later where it pointed.
    const search = screen.getByLabelText('Search category')
    search.focus()
    act(() => { useOnboardingStore.getState().addPendingCategory({ name: 'Pickles' }) })
    expect(screen.getByRole('button', { name: /Pickles/ })).toBeTruthy()
    expect(document.activeElement).toBe(search)
  })

  it('returns focus to the search when a press reveals no match and the list ends', async () => {
    emptyReferenceCache()
    vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockResolvedValueOnce({ items: ids(5881, 9).map(category), pageNumber: 0, pageSize: 9, totalElements: 18, totalPages: 2, lastPage: false })
      .mockResolvedValueOnce({ items: ids(5890, 9).map(category), pageNumber: 1, pageSize: 9, totalElements: 18, totalPages: 2, lastPage: true })
    setCatalogDraft(58, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 5881/ })

    fireEvent.change(screen.getByLabelText('Search category'), { target: { value: 'pickles' } })
    const button = screen.getByRole('button', { name: 'Show more categories' })
    button.focus()
    fireEvent.click(button)

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show more categories' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Search category')))
  })

  it('leaves focus alone when a tap that never focused Show more ends the list without a match', async () => {
    emptyReferenceCache()
    vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockResolvedValueOnce({ items: ids(5901, 9).map(category), pageNumber: 0, pageSize: 9, totalElements: 18, totalPages: 2, lastPage: false })
      .mockResolvedValueOnce({ items: ids(5910, 9).map(category), pageNumber: 1, pageSize: 9, totalElements: 18, totalPages: 2, lastPage: true })
    setCatalogDraft(59, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 5901/ })

    fireEvent.change(screen.getByLabelText('Search category'), { target: { value: 'pickles' } })
    // iOS Safari: a tapped button never takes focus.
    expect(document.activeElement).toBe(document.body)
    fireEvent.click(screen.getByRole('button', { name: 'Show more categories' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show more categories' })).toBeNull())
    expect(document.activeElement).toBe(document.body)
  })

  it('drops a pending press when the search changes, so returning to it focuses no card', async () => {
    emptyReferenceCache()
    let resolveMore: (page: Awaited<ReturnType<typeof vendorOnboardingService.getCategories>>) => void = () => undefined
    vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockResolvedValueOnce({ items: ids(5921, 9).map(category), pageNumber: 0, pageSize: 9, totalElements: 27, totalPages: 3, lastPage: false })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveMore = resolve }))
    setCatalogDraft(59, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 5921/ })

    const search = screen.getByLabelText('Search category')
    fireEvent.change(search, { target: { value: 'category 595' } })
    const button = screen.getByRole('button', { name: 'Show more categories' })
    button.focus()
    fireEvent.click(button)
    expect((await screen.findByRole('status')).textContent).toBe('Loading more categories.')

    search.focus()
    fireEvent.change(search, { target: { value: 'zz' } })
    await act(async () => resolveMore({ items: ids(5950, 9).map(category), pageNumber: 1, pageSize: 9, totalElements: 27, totalPages: 3, lastPage: false }))
    fireEvent.change(search, { target: { value: 'category 595' } })

    expect(await screen.findByRole('button', { name: /Category 5950/ })).toBeTruthy()
    expect(document.activeElement).toBe(search)
  })

  it('does not load again when the step re-renders with the end of the list in view', async () => {
    emptyReferenceCache()
    const observers: Array<{ callback: IntersectionObserverCallback; disconnected: boolean }> = []
    vi.stubGlobal('IntersectionObserver', class {
      entry: { callback: IntersectionObserverCallback; disconnected: boolean }
      constructor(callback: IntersectionObserverCallback) {
        this.entry = { callback, disconnected: false }
        observers.push(this.entry)
      }
      observe() {}
      disconnect() { this.entry.disconnected = true }
    })
    vi.spyOn(vendorOnboardingService, 'getCategories')
      .mockResolvedValueOnce({ items: ids(5701, categorySet).map(category), pageNumber: 0, pageSize: categorySet, totalElements: 3 * categorySet, totalPages: 3, lastPage: false })
      .mockResolvedValueOnce({ items: ids(5701 + categorySet, categorySet).map(category), pageNumber: 1, pageSize: categorySet, totalElements: 3 * categorySet, totalPages: 3, lastPage: false })
    setCatalogDraft(53, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 5701/ })
    fireEvent.click(screen.getByRole('button', { name: 'Show more categories' }))
    await screen.findByRole('button', { name: new RegExp(`Category ${5700 + 2 * categorySet}`) })
    // The observer is built in a passive effect; count it only once it exists.
    await waitFor(() => expect(observers).toHaveLength(1))
    const built = observers.length

    act(() => useOnboardingStore.getState().updateDraft((current) => ({ ...current }), 4))

    expect(observers).toHaveLength(built)
  })
})

describe('a freshly authored entry scrolls into view', () => {
  let scrollIntoView: PropertyDescriptor | undefined
  const scrolls = vi.fn()

  function stubLayout(reduceMotion: boolean) {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: reduceMotion })))
    scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scrolls })
  }

  afterEach(() => {
    scrolls.mockReset()
    vi.unstubAllGlobals()
    if (scrollIntoView) Object.defineProperty(Element.prototype, 'scrollIntoView', scrollIntoView)
    else delete (Element.prototype as Partial<Element>).scrollIntoView
  })

  const category = (id: number) => ({ id, businessTypeId: 61, name: `Category ${id}`, description: null, icon: null, imageUrl: null, displayOrder: id })

  function renderCategories() {
    emptyReferenceCache()
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValueOnce({
      items: [category(6101), category(6102)], pageNumber: 0, pageSize: 9, totalElements: 2, totalPages: 1, lastPage: true,
    })
    setCatalogDraft(61, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
  }

  it('scrolls a category authored under a search to its card, once the cleared search shows it, and announces it', async () => {
    stubLayout(false)
    renderCategories()
    await screen.findByRole('button', { name: /Category 6101/ })
    fireEvent.change(screen.getByLabelText('Search category'), { target: { value: 'nothing matches' } })
    expect(screen.queryByRole('button', { name: /Category 6101/ })).toBeNull()

    fireEvent.change(screen.getByPlaceholderText('Category name'), { target: { value: 'Pickles' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Category' }))

    const card = await screen.findByRole('button', { name: /Pickles/ })
    expect(scrolls).toHaveBeenCalledTimes(1)
    expect(scrolls).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' })
    expect(scrolls.mock.contexts[0]).toBe(card)
    expect((screen.getByLabelText('Search category') as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('status').textContent).toBe('Added Pickles')
  })

  it('neither scrolls nor announces when the vendor ticks a listed category', async () => {
    stubLayout(false)
    renderCategories()
    fireEvent.click(await screen.findByRole('button', { name: /Category 6102/ }))

    expect(screen.getByRole('button', { name: /Category 6102/ }).getAttribute('aria-pressed')).toBe('true')
    expect(scrolls).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('All categories are loaded.')
  })

  it('scrolls an authored product to its pending card, instantly when motion is reduced, and announces it', async () => {
    stubLayout(true)
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue({
      items: [{ id: 6201, name: 'Item 6201', description: null, icon: null, imageUrl: null, measurementId: null, measurementName: 'COUNT' }],
      pageNumber: 0, pageSize: 9, totalElements: 1, totalPages: 1, lastPage: true,
    })
    setCatalogDraft(62, [{ id: 620, businessTypeId: 62, name: 'Produce', description: null, imageUrl: null, displayOrder: 1 }])
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    fireEvent.click(await screen.findByRole('button', { name: /Item 6201/ }))
    expect(scrolls).not.toHaveBeenCalled()
    const status = () => screen.getByText((_, element) => element?.matches('p[role="status"]') ?? false)
    expect(status().textContent).toBe('All products are loaded.')

    fireEvent.change(screen.getByPlaceholderText('Product name'), { target: { value: 'Mango pickle' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Product' }))

    const remove = await screen.findByRole('button', { name: 'Mango pickle' })
    expect(scrolls).toHaveBeenCalledTimes(1)
    expect(scrolls).toHaveBeenCalledWith({ behavior: 'auto', block: 'nearest' })
    expect(scrolls.mock.contexts[0]).toBe(remove.parentElement)
    expect(status().textContent).toBe('Added Mango pickle')
  })
})

describe('only optional extra catalog picks wear a dashed outline', () => {
  const category = (id: number, name: string) => ({ id, businessTypeId: 71, name, description: null, imageUrl: null, displayOrder: id })
  const product = (id: number, name: string) => ({
    id, name, description: null, icon: null, imageUrl: null, measurementId: null, measurementName: 'COUNT',
  })
  const pickles = category(7101, 'Pickles')
  const jams = category(7102, 'Jams')
  const skim = product(7201, 'Skim Milk')
  const dashed = (element: HTMLElement) => element.className.includes('border-dashed')
  // No key line explains the outline: it made the list jump as it came and went.
  const keyLine = () => screen.queryByText(/dashed outline|saved yet/i)

  // An authored entry scrolls into view, which jsdom cannot do.
  function stubScrolling() {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    delete (Element.prototype as Partial<Element>).scrollIntoView
  })

  function renderCategories(saved: Array<typeof pickles>, chosen = [pickles, jams]) {
    emptyReferenceCache()
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue({
      items: [{ ...pickles, icon: null }, { ...jams, icon: null }],
      pageNumber: 0, pageSize: 12, totalElements: 2, totalPages: 1, lastPage: true,
    })
    setCatalogDraft(71, chosen)
    useOnboardingStore.setState({ editedSteps: [4], savedBaselines: { 4: { categories: saved } } })
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
  }

  it('marks no first pick while the account holds no saved category', async () => {
    renderCategories([])

    const jamsCard = await screen.findByRole('button', { name: /Jams/ })
    const picklesCard = screen.getByRole('button', { name: /Pickles/ })
    for (const card of [jamsCard, picklesCard]) {
      expect(dashed(card)).toBe(false)
      expect(card.textContent).not.toContain('not saved')
    }
    expect(keyLine()).toBeNull()
  })

  it('dashes a pick added once a category is saved, telling screen readers it is not saved', async () => {
    renderCategories([pickles])

    const jamsCard = await screen.findByRole('button', { name: /Jams/ })
    const picklesCard = screen.getByRole('button', { name: /Pickles/ })
    expect(dashed(jamsCard)).toBe(true)
    expect(jamsCard.textContent).toContain('not saved')
    expect(dashed(picklesCard)).toBe(false)
    expect(picklesCard.textContent).not.toContain('not saved')
    expect(keyLine()).toBeNull()
    expect(screen.queryByText(/Saved to your store|Not saved yet/)).toBeNull()
  })

  it('shows no dashed outline once every chosen category is saved', async () => {
    renderCategories([pickles, jams])

    expect(dashed(await screen.findByRole('button', { name: /Jams/ }))).toBe(false)
  })

  it('dashes a vendor-authored category only once a category is saved', async () => {
    stubScrolling()
    // One chosen, so the plan's category limit leaves room to author another.
    renderCategories([pickles], [pickles])
    await screen.findByRole('button', { name: /Jams/ })

    fireEvent.change(screen.getByPlaceholderText('Category name'), { target: { value: 'Chutneys' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Category' }))

    const authored = await screen.findByRole('button', { name: /Chutneys/ })
    expect(dashed(authored)).toBe(true)
    expect(authored.textContent).toContain('not saved')
    expect(keyLine()).toBeNull()
  })

  it('leaves a vendor-authored first category unmarked', async () => {
    stubScrolling()
    renderCategories([], [])
    await screen.findByRole('button', { name: /Jams/ })

    fireEvent.change(screen.getByPlaceholderText('Category name'), { target: { value: 'Chutneys' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Category' }))

    const authored = await screen.findByRole('button', { name: /Chutneys/ })
    expect(dashed(authored)).toBe(false)
    expect(authored.textContent).not.toContain('not saved')
  })

  /** Pickles saved, holding `saved` products. */
  function renderProducts(saved: Array<typeof skim>) {
    emptyReferenceCache()
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue({
      items: [skim, product(7202, 'Cow Milk')],
      pageNumber: 0, pageSize: 12, totalElements: 2, totalPages: 1, lastPage: true,
    })
    setCatalogDraft(71, [pickles])
    const products = saved.map((item) => ({ ...item, categoryId: pickles.id }))
    useOnboardingStore.getState().updateDraft((current) => ({ ...current, products }))
    useOnboardingStore.setState({ editedSteps: [], savedBaselines: { 4: { categories: [pickles] }, 5: { products } } })
    render(<ProductStep issues={[]} confirm={() => undefined} />)
  }

  it('marks no pick in a category without a saved product', async () => {
    renderProducts([])
    fireEvent.click(await screen.findByRole('button', { name: /Cow Milk/ }))

    const cow = screen.getByRole('button', { name: /Cow Milk/ })
    expect(cow.getAttribute('aria-pressed')).toBe('true')
    expect(dashed(cow)).toBe(false)
    expect(cow.textContent).not.toContain('not saved')
    expect(keyLine()).toBeNull()
  })

  it('dashes a new pick in a category with a saved product until it is saved', async () => {
    renderProducts([skim])
    expect(dashed(await screen.findByRole('button', { name: /Skim Milk/ }))).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: /Cow Milk/ }))
    const cow = screen.getByRole('button', { name: /Cow Milk/ })
    expect(dashed(cow)).toBe(true)
    expect(cow.textContent).toContain('not saved')
    expect(keyLine()).toBeNull()

    act(() => useOnboardingStore.setState((state) => ({
      editedSteps: [], savedBaselines: { ...state.savedBaselines, 5: { products: state.draft.products } },
    })))
    expect(dashed(screen.getByRole('button', { name: /Cow Milk/ }))).toBe(false)
  })

  it('dashes an authored product only in a category with a saved product', async () => {
    stubScrolling()
    renderProducts([skim])
    await screen.findByRole('button', { name: /Skim Milk/ })

    fireEvent.change(screen.getByPlaceholderText('Product name'), { target: { value: 'Mango pickle' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Product' }))

    const remove = await screen.findByRole('button', { name: 'Mango pickle, not saved' })
    expect(dashed(remove.parentElement!)).toBe(true)
    expect(screen.queryByText(/added by you/)).toBeNull()
    expect(keyLine()).toBeNull()
  })

  it('leaves an authored first product unmarked', async () => {
    stubScrolling()
    renderProducts([])
    await screen.findByRole('button', { name: /Skim Milk/ })

    fireEvent.change(screen.getByPlaceholderText('Product name'), { target: { value: 'Mango pickle' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Product' }))

    const remove = await screen.findByRole('button', { name: 'Mango pickle' })
    expect(dashed(remove.parentElement!)).toBe(false)
  })
})

describe('catalog steps on a provided setup store', () => {
  const page = { pageNumber: 0, pageSize: 12, totalElements: 1, totalPages: 1, lastPage: true }
  const dairy = { id: 4301, businessTypeId: 43, name: 'Dairy', description: null, imageUrl: null, displayOrder: 1 }

  function renderIn(store: ReturnType<typeof createOnboardingStore>, ui: ReactNode) {
    return render(<OnboardingStoreContext value={store}>{ui}</OnboardingStoreContext>)
  }

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue({ ...page, items: [dairy] })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('asks for a business type unless the host opts out', async () => {
    const store = createOnboardingStore('memory')
    renderIn(store, <CategoryStep issues={[]} confirm={vi.fn()} />)
    expect(screen.getByText('Choose a business type first')).toBeTruthy()
    cleanup()

    renderIn(store, <CategoryStep issues={[]} confirm={vi.fn()} requiresBusinessType={false} />)
    expect(await screen.findByRole('button', { name: /Dairy/ })).toBeTruthy()
    expect(screen.queryByText('Choose a business type first')).toBeNull()
  })

  it('chooses and authors categories in that store only', async () => {
    const store = createOnboardingStore('memory')
    renderIn(store, <CategoryStep issues={[]} confirm={vi.fn()} requiresBusinessType={false} />)

    fireEvent.click(await screen.findByRole('button', { name: /Dairy/ }))
    fireEvent.change(screen.getByPlaceholderText('Category name'), { target: { value: 'Jams' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Category' }))

    expect(await screen.findByRole('button', { name: /Jams/ })).toBeTruthy()
    expect(store.getState().draft.categories.map((item) => item.name)).toEqual(['Dairy', 'Jams'])
    expect(useOnboardingStore.getState().draft.categories).toEqual([])
  })

  it('offers and authors products under that store’s saved categories', async () => {
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue({ ...page, totalElements: 0, items: [] })
    const store = createOnboardingStore('memory')
    store.setState((state) => ({ draft: { ...state.draft, categories: [dairy] } }))
    renderIn(store, <ProductStep issues={[]} confirm={vi.fn()} />)

    fireEvent.change(await screen.findByPlaceholderText('Product name'), { target: { value: 'Ghee' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Product' }))

    expect(await screen.findByRole('button', { name: 'Ghee' })).toBeTruthy()
    expect(store.getState().draft.products).toMatchObject([{ name: 'Ghee', categoryId: dairy.id, pending: true }])
    expect(useOnboardingStore.getState().draft.products).toEqual([])
  })
})

describe('authoring refuses a name the catalog already holds', () => {
  const page = { pageNumber: 0, pageSize: 12, totalPages: 1, lastPage: true }
  // An authored card scrolls itself into view, which jsdom cannot do.
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    // Room for a third category, so the form stays open after two.
    useOnboardingStore.getState().setCategoryLimit(3)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    useOnboardingStore.getState().setCategoryLimit(null)
  })
  const category = (id: number, name: string) => ({
    id, businessTypeId: 81, name, description: null, icon: null, imageUrl: null, displayOrder: id,
  })

  function author(placeholder: string, button: string, name: string, scope: HTMLElement = document.body) {
    fireEvent.change(within(scope).getByPlaceholderText(placeholder), { target: { value: name } })
    fireEvent.click(within(scope).getByRole('button', { name: button }))
  }
  const authorCategory = (name: string) => author('Category name', 'Add Category', name)
  const categoryError = () => document.getElementById('authored-category-name-error')?.textContent
  const categoryNames = () => useOnboardingStore.getState().draft.categories.map((item) => item.name)

  async function renderCategories(selected: ReturnType<typeof category>[] = []) {
    const listed = [category(8101, 'Home Pickles'), category(8102, 'Dairy')]
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue({ ...page, items: listed, totalElements: 2 })
    setCatalogDraft(81, selected)
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Home Pickles/ })
  }

  it('refuses a platform category whatever its case or spacing', async () => {
    await renderCategories()

    authorCategory('  home    PICKLES ')

    expect(categoryError()).toBe('“Home Pickles” already exists. Select it from the list above.')
    expect(screen.getByPlaceholderText('Category name').getAttribute('aria-invalid')).toBe('true')
    expect(useOnboardingStore.getState().draft.categories).toEqual([])
  })

  it('refuses a category already selected or authored, and tidies a new name', async () => {
    await renderCategories([category(8102, 'Dairy')])

    authorCategory('dairy')
    expect(categoryError()).toBe('“Dairy” is already selected.')

    authorCategory('  Homemade    Jams ')
    expect(categoryNames()).toEqual(['Dairy', 'Homemade Jams'])

    authorCategory('homemade jams')
    expect(categoryError()).toBe('“Homemade Jams” is already selected.')
    expect(categoryNames()).toEqual(['Dairy', 'Homemade Jams'])
  })

  const productPanel = (categoryId: number) => document.getElementById(`category-products-${categoryId}`) as HTMLElement
  const productError = (categoryId: number) => document.getElementById(`authored-product-name-error-${categoryId}`)?.textContent
  const products = () => useOnboardingStore.getState().draft.products.map((item) => [item.categoryId, item.name])

  async function renderProducts() {
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockImplementation(async (categoryId) => {
      const items = categoryId === 810
        ? [{ id: 8201, name: 'Cow Milk', description: null, icon: null, imageUrl: null, measurementId: null, measurementName: 'COUNT' }]
        : []
      return { ...page, items, totalElements: items.length }
    })
    setCatalogDraft(82, [category(810, 'Milk'), category(811, 'Bakery')])
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Cow Milk/ })
  }

  const authorProduct = (categoryId: number, name: string) =>
    author('Product name', 'Add Product', name, productPanel(categoryId))

  it('refuses a product listed in the same category, even measured differently', async () => {
    await renderProducts()
    fireEvent.change(within(productPanel(810)).getByLabelText('How it is measured'), { target: { value: '2' } })

    authorProduct(810, ' cow   MILK ')

    expect(productError(810)).toBe('“Cow Milk” already exists in this category. Select it from the list above.')
    expect(products()).toEqual([])
  })

  it('refuses a second pending product in one category but allows the name in another', async () => {
    await renderProducts()

    authorProduct(810, 'Fresh  Paneer')
    await within(productPanel(810)).findByRole('button', { name: 'Fresh Paneer' })
    authorProduct(810, 'fresh paneer')
    expect(productError(810)).toBe('“Fresh Paneer” is already added in this category.')

    act(() => {
      const details = productPanel(811) as HTMLDetailsElement
      details.open = true
      fireEvent(details, new Event('toggle'))
    })
    await within(productPanel(811)).findByPlaceholderText('Product name')
    authorProduct(811, 'Fresh Paneer')

    expect(products()).toEqual([[810, 'Fresh Paneer'], [811, 'Fresh Paneer']])
  })

  const ten = Array.from({ length: 10 }, (_, index) => index + 1)
  const searchBox = (label: string) => screen.getByLabelText(label) as HTMLInputElement

  /** Submits as Enter would, from the field that holds focus. */
  function submitByKeyboard(placeholder: string, name: string) {
    const input = screen.getByPlaceholderText(placeholder) as HTMLInputElement
    input.focus()
    fireEvent.change(input, { target: { value: name } })
    fireEvent.submit(input.form as HTMLFormElement)
    return input
  }

  it('searches for a listed category hidden past the first tiles, without picking it', async () => {
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue({
      ...page, items: ten.map((n) => category(8300 + n, `Category ${n}`)), totalElements: 10,
    })
    setCatalogDraft(83, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Category 1$/ })
    fireEvent.change(searchBox('Search category'), { target: { value: 'zzz' } })
    expect(screen.queryByRole('button', { name: /Category 8/ })).toBeNull()

    const input = submitByKeyboard('Category name', ' category   8 ')

    expect(searchBox('Search category').value).toBe('Category 8')
    expect(screen.getByRole('button', { name: /Category 8/ }).getAttribute('aria-pressed')).toBe('false')
    expect(useOnboardingStore.getState().draft.categories).toEqual([])
    expect(input.value).toBe(' category   8 ')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(input)
  })

  it('keeps the category search when the name is already selected', async () => {
    await renderCategories([category(8102, 'Dairy')])
    fireEvent.change(searchBox('Search category'), { target: { value: 'pick' } })

    authorCategory('Dairy')

    expect(categoryError()).toBe('“Dairy” is already selected.')
    expect(searchBox('Search category').value).toBe('pick')
  })

  it('searches the panel for a listed product hidden past the first tiles, without picking it', async () => {
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue({
      ...page,
      items: ten.map((n) => ({
        id: 8400 + n, name: `Item ${n}`, description: null, icon: null, imageUrl: null, measurementId: null, measurementName: 'COUNT',
      })),
      totalElements: 10,
    })
    setCatalogDraft(84, [category(840, 'Milk')])
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Item 2/ })
    expect(screen.queryByRole('button', { name: /Item 8/ })).toBeNull()

    const input = submitByKeyboard('Product name', 'item 8')

    expect(searchBox('Search in Milk').value).toBe('Item 8')
    expect(screen.getByRole('button', { name: /Item 8/ }).getAttribute('aria-pressed')).toBe('false')
    expect(products()).toEqual([])
    expect(input.value).toBe('item 8')
    expect(document.activeElement).toBe(input)
  })

  it('keeps the panel search when the product is already added', async () => {
    await renderProducts()
    fireEvent.click(screen.getByRole('button', { name: /Cow Milk/ }))
    fireEvent.change(searchBox('Search in Milk'), { target: { value: 'zzz' } })

    authorProduct(810, 'cow milk')

    expect(productError(810)).toBe('“Cow Milk” is already added in this category.')
    expect(searchBox('Search in Milk').value).toBe('zzz')
  })

  /** Eight names that hold “milk” ahead of the one that is exactly it: more than one set of tiles. */
  const milks = [...Array.from({ length: 8 }, (_, index) => `Oat Milk ${index + 1}`), 'Milk']
  const firstTile = (within_: string) => document.querySelector(`${within_} button[aria-pressed]`)
  const listedProduct = (id: number, name: string) => ({
    id, name, description: null, icon: null, imageUrl: null, measurementId: null, measurementName: 'COUNT',
  })

  it('lists the exact category first when many names contain it', async () => {
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue({
      ...page, items: milks.map((name, index) => category(8501 + index, name)), totalElements: 9,
    })
    setCatalogDraft(85, [])
    render(<CategoryStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Oat Milk 1/ })

    authorCategory('milk')

    expect(searchBox('Search category').value).toBe('Milk')
    expect(firstTile('#categories')?.textContent).toBe('Milk')
  })

  it('lists the exact product first when many names contain it', async () => {
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue({
      ...page, items: milks.map((name, index) => listedProduct(8601 + index, name)), totalElements: 9,
    })
    setCatalogDraft(86, [category(860, 'Dairy')])
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Oat Milk 1/ })

    fireEvent.change(searchBox('Search in Dairy'), { target: { value: ' MILK ' } })

    expect(firstTile('#category-products-860')?.textContent).toMatch(/^Milk/)
  })

  it('moves focus to an exact match that a Show more press brings from a later page', async () => {
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory')
      .mockResolvedValueOnce({ items: [listedProduct(8701, 'Cow Milk')], pageNumber: 0, pageSize: 6, totalElements: 2, totalPages: 2, lastPage: false })
      .mockResolvedValueOnce({ items: [listedProduct(8702, 'Milk')], pageNumber: 1, pageSize: 6, totalElements: 2, totalPages: 2, lastPage: true })
    setCatalogDraft(87, [category(870, 'Dairy')])
    render(<ProductStep issues={[]} confirm={() => undefined} />)
    await screen.findByRole('button', { name: /Cow Milk/ })
    fireEvent.change(searchBox('Search in Dairy'), { target: { value: 'milk' } })

    const button = screen.getByRole('button', { name: 'Show more products' })
    button.focus()
    fireEvent.click(button)

    const exact = await screen.findByRole('button', { name: /^Milk/ })
    expect(firstTile('#category-products-870')).toBe(exact)
    await waitFor(() => expect(document.activeElement).toBe(exact))
  })
})
