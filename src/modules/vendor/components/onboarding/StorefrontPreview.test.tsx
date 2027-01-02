// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyOnboardingDraft } from '../../data/onboarding-defaults'
import { ONBOARDING_THEME_PRESETS } from '../../data/onboarding-theme-presets'
import { invalidateReferenceCache, productReferenceCacheKey, writeReferenceCache } from '../../lib/onboarding-catalog-cache'
import { contrastRatio } from '../../lib/onboarding-validation'
import { mixHex } from '../../lib/preview-colors'
import type { DraftSku, VendorOnboardingDraftV1 } from '../../types/onboarding'
import { StorefrontPreview } from './StorefrontPreview'

// jsdom has no `CSS.escape`, which the font loader uses.
beforeEach(() => vi.stubGlobal('CSS', { escape: (value: string) => value }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function draftWith(edit: (draft: VendorOnboardingDraftV1) => void = () => {}) {
  const draft = createEmptyOnboardingDraft()
  edit(draft)
  return draft
}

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

function stocked(draft: VendorOnboardingDraftV1) {
  draft.categories = [{ id: 10, name: 'Fresh produce', businessTypeId: null, description: null, imageUrl: null, displayOrder: null }]
  draft.products = [{ id: 31, categoryId: 10, name: 'Tomatoes', description: null, imageUrl: null, measurementId: null, measurementName: null }]
  draft.skus = [size({}), size({ id: 'draft-sku-31-2', quantity: 2, listPrice: 70, salePrice: 70 })]
}

function renderPreview(draft: VendorOnboardingDraftV1, props: Partial<Parameters<typeof StorefrontPreview>[0]> = {}) {
  return render(<StorefrontPreview draft={draft} logoUrl={null} bannerUrl={null} {...props} />)
}

const screenRoot = () => screen.getByLabelText('Storefront preview')

describe('StorefrontPreview', () => {
  it('reads as a storefront before anything is chosen, without inventing content', () => {
    renderPreview(draftWith())

    expect(screen.getByText('Your local store')).toBeTruthy()
    expect(screen.getByText('Your categories show here')).toBeTruthy()
    expect(screen.getByText('Products and prices appear as you add them')).toBeTruthy()
    expect(screen.getByText('Order on WhatsApp')).toBeTruthy()
    expect(screenRoot().textContent).not.toMatch(/review|rating|★|orders placed|₹/i)
  })

  it('names the business type once it is chosen', () => {
    renderPreview(draftWith((draft) => { draft.business.businessType = { id: 1, name: 'Bakery', icon: null, displayOrder: null } }))

    expect(screen.getByText('Bakery')).toBeTruthy()
  })

  it('shows categories, and each product with its first saleable size and discount', () => {
    renderPreview(draftWith(stocked))

    expect(screen.getByText('Fresh produce')).toBeTruthy()
    const card = screen.getByText('Tomatoes').closest('article')!
    expect(within(card).getByText('₹40')).toBeTruthy()
    expect(within(card).getByText('₹50').tagName).toBe('S')
    expect(within(card).getByText('1 kg · +1 size')).toBeTruthy()
    expect(screen.queryByText('Your categories show here')).toBeNull()
  })

  it('says a product has no price yet and skips a switched-off size', () => {
    renderPreview(draftWith((draft) => {
      stocked(draft)
      draft.skus = [size({ active: false })]
    }))

    expect(screen.getByText('Price coming soon')).toBeTruthy()
    expect(screen.queryByText(/1 kg/)).toBeNull()
  })

  it('shows the account summary in place of the draft catalog', () => {
    renderPreview(draftWith(stocked), {
      accountParts: {
        categories: [{ id: 11, name: 'Fresh Juices' }],
        products: [{ id: 41, categoryId: 11, name: 'Mango Juice', imageUrl: null, price: 60 }],
      },
    })

    expect(screen.getByText('Fresh Juices')).toBeTruthy()
    expect(screen.getByText('Mango Juice')).toBeTruthy()
    expect(screen.getByText('₹60')).toBeTruthy()
    expect(screen.queryByText('Fresh produce')).toBeNull()
    expect(screen.queryByText('Tomatoes')).toBeNull()
  })

  it('leaves delivery and payment rules off the shopfront, and draws no fake phone OS', () => {
    renderPreview(draftWith((draft) => {
      stocked(draft)
      draft.currentStep = 10
      draft.delivery.fulfillmentType = 'BOTH'
      draft.payments = [{ type: 'CASH_ON_DELIVERY', enabled: true, isDefault: true }]
    }), { onboardingBranding: true })

    expect(screenRoot().textContent).not.toMatch(/delivery|pickup|pay by|cash on|9:41/i)
  })

  it('puts categories and products ahead of the welcome note and trust items', () => {
    renderPreview(draftWith((draft) => {
      stocked(draft)
      draft.storefront.welcomeMessage = 'Namaste, welcome in'
      draft.storefront.trustStrip = [{ id: 'a', icon: 'leaf', title: 'Picked today', subtitle: 'Nearby farms', enabled: true }]
    }))
    const text = screenRoot().textContent!

    expect(text.indexOf('Tomatoes')).toBeLessThan(text.indexOf('Namaste, welcome in'))
    expect(text.indexOf('Tomatoes')).toBeLessThan(text.indexOf('Picked today'))
  })

  it('fills the logo box edge to edge with the uploaded image', () => {
    renderPreview(draftWith(), { logoUrl: 'blob:logo', onboardingBranding: true })
    const logo = screen.getByAltText('Store logo preview')

    expect(logo.className.split(' ')).toEqual(expect.arrayContaining(['block', 'size-full', 'object-cover']))
    expect(logo.className).not.toMatch(/object-contain|bg-white|p-0\.5/)
    expect(logo.parentElement!.className.split(' ')).toContain('overflow-hidden')
  })

  it('shows filled hero badges and enabled trust items with their own icons', () => {
    renderPreview(draftWith((draft) => {
      draft.storefront.heroBadges = ['Since 1998', '  ']
      draft.storefront.trustStrip = [
        { id: 'a', icon: 'map-pin', title: 'Made nearby', subtitle: 'In town', enabled: true },
        { id: 'b', icon: 'message-circle', title: 'Chat to order', subtitle: 'WhatsApp', enabled: true },
        { id: 'c', icon: 'leaf', title: 'Hidden item', subtitle: 'Off', enabled: false },
      ]
    }))

    expect(screen.getByText('Since 1998')).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Store badges' })).getAllByRole('listitem')).toHaveLength(1)
    const icon = (title: string) => screen.getByText(title).closest('li')!.querySelector('svg')!.getAttribute('class')
    expect(icon('Made nearby')).toContain('lucide-map-pin')
    expect(icon('Chat to order')).toContain('lucide-message-circle')
    expect(screen.queryByText('Hidden item')).toBeNull()
  })

  it('uses the banner photo, and falls back to the themed hero if it fails', () => {
    renderPreview(draftWith((draft) => { draft.storefront.tagline = 'Fresh every morning' }), { bannerUrl: 'blob:banner' })

    fireEvent.error(screen.getByAltText('Store banner preview'))

    expect(screen.queryByAltText('Store banner preview')).toBeNull()
    expect(screen.getByText('Fresh every morning')).toBeTruthy()
  })

  it('themes only its own screen, keeps ink readable on a dark canvas, and cleans up', () => {
    const view = renderPreview(draftWith((draft) => {
      draft.storefront.backgroundColor = '#0f172a'
      draft.storefront.buttonShape = 'PILL'
      draft.storefront.cardStyle = 'SHADOW'
    }))
    const root = screenRoot()

    expect(root.getAttribute('data-store-mode')).toBe('dark')
    expect(root.style.getPropertyValue('--store-bg')).toBe('#0f172a')
    expect(root.style.getPropertyValue('--store-ink')).toBe('#f9fafb')
    expect(root.style.getPropertyValue('--store-button-radius')).toBe('999px')
    expect(root.getAttribute('data-store-card')).toBe('SHADOW')
    expect(document.documentElement.getAttribute('data-store-mode')).toBeNull()

    view.unmount()

    expect(root.style.length).toBe(0)
    expect([...root.attributes].map((attribute) => attribute.name).filter((name) => name.startsWith('data-store'))).toEqual([])
  })

  it.each([
    ...ONBOARDING_THEME_PRESETS.map((preset) => [preset.label, preset.primaryColor, preset.accentColor, preset.backgroundColor]),
    ['Bold on a dark canvas', '#e11d48', '#7c3aed', '#0f172a'],
  ])('keeps the selected category pill readable on its tint: %s', (_name, primaryColor, accentColor, backgroundColor) => {
    renderPreview(draftWith((draft) => { Object.assign(draft.storefront, { primaryColor, accentColor, backgroundColor }) }))

    const ink = screenRoot().style.getPropertyValue('--preview-pill-ink')
    // The pill is the accent at 16% over the canvas, as `--store-accent-soft` paints it.
    expect(contrastRatio(ink, mixHex(backgroundColor, accentColor, 0.16))).toBeGreaterThanOrEqual(4.5)
    expect(screen.getByRole('button', { name: 'All' }).className).toContain('text-[var(--preview-pill-ink)]')
  })

  it('moves the live screen when the step changes, never while the vendor types', () => {
    const scrollTo = vi.fn()
    Element.prototype.scrollTo = scrollTo
    const draft = draftWith((next) => { stocked(next); next.currentStep = 5 })
    const view = renderPreview(draft, { onboardingBranding: true })
    const preview = (next: VendorOnboardingDraftV1) => <StorefrontPreview onboardingBranding draft={next} logoUrl={null} bannerUrl={null} />
    expect(scrollTo).toHaveBeenCalledTimes(1)

    view.rerender(preview({ ...draft, storefront: { ...draft.storefront, tagline: 'Fresh' } }))
    expect(scrollTo).toHaveBeenCalledTimes(1)

    view.rerender(preview({ ...draft, currentStep: 9 }))
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0 }))
    expect(scrollTo).toHaveBeenCalledTimes(2)

    delete (Element.prototype as Partial<Element>).scrollTo
  })

  it('renders the full page without the phone hardware', () => {
    renderPreview(draftWith((draft) => {
      stocked(draft)
      draft.currentStep = 10
      draft.storefront.welcomeMessage = 'Namaste, welcome in'
    }), { fullPage: true })

    expect(screen.getByText('Namaste, welcome in')).toBeTruthy()
    expect(screen.getByText('Tomatoes')).toBeTruthy()
    expect(screen.getByText('Order on WhatsApp')).toBeTruthy()
  })
})

describe('StorefrontPreview categories', () => {
  const category = (id: number, name: string) => ({ id, name, businessTypeId: null, description: null, imageUrl: null, displayOrder: null })
  const produce = category(10, 'Fresh produce')
  const dairy = category(20, 'Dairy')
  const product = (id: number, categoryId: number, name: string) => ({ id, categoryId, name, description: null, imageUrl: null, measurementId: null, measurementName: null })

  function twoShelves(draft: VendorOnboardingDraftV1) {
    draft.categories = [produce, dairy]
    draft.products = [product(31, 10, 'Tomatoes'), product(32, 20, 'Curd')]
  }

  const pill = (name: string) => screen.getByRole('button', { name })
  const shown = () => screen.queryAllByRole('heading', { level: 4 }).map((heading) => heading.textContent)

  it.each([{ fullPage: false }, { fullPage: true }])('filters products by the clicked category (fullPage: $fullPage)', (props) => {
    renderPreview(draftWith(twoShelves), props)
    expect(pill('All').getAttribute('aria-pressed')).toBe('true')
    expect(shown()).toEqual(['Tomatoes', 'Curd'])

    fireEvent.click(pill('Dairy'))

    expect(pill('Dairy').getAttribute('aria-pressed')).toBe('true')
    expect(pill('All').getAttribute('aria-pressed')).toBe('false')
    expect(shown()).toEqual(['Curd'])

    fireEvent.click(pill('All'))

    expect(shown()).toEqual(['Tomatoes', 'Curd'])
  })

  it('filters the account summary products by their category', () => {
    renderPreview(draftWith(), {
      accountParts: {
        categories: [{ id: 11, name: 'Juices' }, { id: 12, name: 'Sodas' }],
        products: [
          { id: 41, categoryId: 11, name: 'Mango Juice', imageUrl: null },
          { id: 42, categoryId: 12, name: 'Lime Soda', imageUrl: null },
        ],
      },
    })

    fireEvent.click(pill('Sodas'))

    expect(shown()).toEqual(['Lime Soda'])
  })

  it('says so when a category has no products yet', () => {
    renderPreview(draftWith((draft) => { draft.categories = [produce] }))

    fireEvent.click(pill('Fresh produce'))

    expect(screen.getByText('No products in Fresh produce yet')).toBeTruthy()
    expect(screen.queryByText('Products and prices appear as you add them')).toBeNull()
  })

  it('returns to All when the picked category is removed, and stays there if it comes back', () => {
    const draft = draftWith(twoShelves)
    const view = renderPreview(draft)
    const preview = (next: VendorOnboardingDraftV1) => <StorefrontPreview draft={next} logoUrl={null} bannerUrl={null} />
    fireEvent.click(pill('Dairy'))

    view.rerender(preview({ ...draft, categories: [produce] }))

    expect(pill('All').getAttribute('aria-pressed')).toBe('true')
    expect(shown()).toEqual(['Tomatoes', 'Curd'])

    view.rerender(preview(draft))

    expect(pill('All').getAttribute('aria-pressed')).toBe('true')
  })

  it('returns to All when a new product would be hidden by the picked category', () => {
    const draft = draftWith(twoShelves)
    const view = renderPreview(draft)
    const withProducts = (...added: VendorOnboardingDraftV1['products']) =>
      view.rerender(<StorefrontPreview draft={{ ...draft, products: [...draft.products, ...added] }} logoUrl={null} bannerUrl={null} />)
    fireEvent.click(pill('Dairy'))

    withProducts(product(33, 20, 'Paneer'))

    expect(pill('Dairy').getAttribute('aria-pressed')).toBe('true')
    expect(shown()).toEqual(['Curd', 'Paneer'])

    withProducts(product(33, 20, 'Paneer'), product(34, 10, 'Okra'))

    expect(pill('All').getAttribute('aria-pressed')).toBe('true')
    expect(shown()).toEqual(['Tomatoes', 'Curd', 'Paneer', 'Okra'])
  })
})

describe('product photos in the preview', () => {
  afterEach(() => invalidateReferenceCache())

  const photo = 'https://cdn.example.test/preview/photo.jpg'
  const icon = 'https://cdn.example.test/preview/icon.svg'
  const picture = () => screen.queryByRole('img', { name: 'Tomatoes' })
  const initial = () => screen.queryByRole('img', { name: 'Tomatoes image unavailable' })

  function withArtwork(artwork: { icon?: string | null; imageUrl?: string | null }) {
    return draftWith((draft) => {
      stocked(draft)
      draft.products = [{ ...draft.products[0], ...artwork }]
    })
  }

  /** The platform catalog page Step 5 loads for the product's category. */
  function loadPlatformPage(draft: VendorOnboardingDraftV1, artwork: { icon?: string | null; imageUrl?: string | null }) {
    writeReferenceCache(productReferenceCacheKey(draft.catalogSource, 10), {
      items: [{ ...draft.products[0], icon: null, imageUrl: null, ...artwork }],
      pageNumber: 0, pageSize: 6, totalElements: 1, totalPages: 1, lastPage: true,
    }, false)
  }

  // The customer storefront shows photos only, so the preview must not show an icon.
  it('shows the initial, not the icon, for a product without a photo', () => {
    const draft = withArtwork({ icon })
    loadPlatformPage(draft, { icon })
    renderPreview(draft)

    expect(picture()).toBeNull()
    expect(initial()?.textContent).toBe('T')
  })

  it('falls back from a broken photo to the initial, not the icon', () => {
    renderPreview(withArtwork({ imageUrl: photo, icon }))

    expect(picture()?.getAttribute('src')).toBe(photo)
    fireEvent.error(picture()!)
    expect(picture()).toBeNull()
    expect(initial()).toBeTruthy()
  })

  it('takes a saved product’s missing photo from the catalog once that loads', () => {
    const draft = withArtwork({})
    renderPreview(draft)
    expect(initial()).toBeTruthy()

    act(() => loadPlatformPage(draft, { imageUrl: photo }))

    expect(picture()?.getAttribute('src')).toBe(photo)
  })

  it('keeps the draft’s own photo over the catalog’s', () => {
    const draft = withArtwork({ imageUrl: photo })
    loadPlatformPage(draft, { imageUrl: 'https://cdn.example.test/preview/platform.jpg' })
    renderPreview(draft)

    expect(picture()?.getAttribute('src')).toBe(photo)
  })
})
