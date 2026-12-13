// @vitest-environment jsdom

import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { VendorAccountContext, type VendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import type {
  StoreState,
  VendorOrderPage,
  VendorOrderSummary,
  VendorSize,
} from '@/modules/vendor/types/dashboard'
import { vendorOrdersService, vendorProductsService, vendorService } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { formatCurrency } from '@/shared/lib/utils'
import { VendorOverviewPage } from './VendorOverviewPage'

/**
 * Only `Date` is faked: faking timers as well would stall the microtask / `setTimeout(0)`
 * reads these tests settle by hand.
 */
const TODAY = new Date(2026, 8, 6, 9, 0, 0)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(TODAY)
  vi.spyOn(vendorProductsService, 'listSizes').mockResolvedValue([])
  vi.spyOn(vendorService, 'getInsights').mockResolvedValue({
    totalCustomers: null,
    ordersByStatus: { PENDING: 4 },
  })
  useAuthStore.getState().applySession({
    token: 'test-token',
    refreshToken: null,
    user: {
      id: 'user-1',
      name: 'Test Vendor',
      email: 'vendor@example.test',
      role: 'vendor',
      roles: ['vendor'],
      vendors: [{ vendorId: 'vendor-1' }],
      vendorId: 'vendor-1',
    },
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  useAuthStore.getState().clearSession()
})

type AccountOverrides = {
  vendorId?: string
  mode?: VendorAccount['mode']
  basePath?: string
  storeState?: StoreState
  storeIdentifier?: string | null
}

function accountFor(overrides: AccountOverrides = {}): VendorAccount {
  const vendorId = overrides.vendorId ?? 'vendor-1'
  return {
    vendorId,
    mode: overrides.mode ?? 'vendor',
    basePath: overrides.basePath ?? '/vendor',
    context: {
      vendorId,
      businessName: 'Test Store',
      storeIdentifier: overrides.storeIdentifier ?? null,
      vendorStatus: 'ACTIVE',
      approvalStatus: 'APPROVED',
      membershipRole: 'OWNER',
      onboarding: { status: 'COMPLETED', description: null, nextStep: 11 },
      subscription: {
        tier: 'FREE',
        planName: 'Free',
        status: 'ACTIVE',
        currency: 'INR',
        monthlyPrice: 0,
        yearlyPrice: 0,
        trialEndsAt: null,
        trialDays: 0,
        limits: { maxCategories: 3, maxProducts: 10, maxSkus: 25, maxImages: 10 },
        usage: { categories: 1, products: 1, skus: 1, images: 0 },
      },
      eligibleFeatures: ['DASHBOARD'],
    },
    storeState: overrides.storeState ?? 'OPEN',
    plan: {
      code: 'FREE',
      name: 'Free',
      status: 'ACTIVE',
      currency: 'INR',
      monthlyPrice: 0,
      yearlyPrice: 0,
      trialEndsAt: null,
      trialDays: 0,
      limits: { categories: 3, products: 10, skus: 25, images: 10 },
      usage: { categories: 1, products: 1, skus: 1, images: 0 },
    },
    reload: () => {},
    contextStale: false,
    refreshContext: async () => { throw new Error('Context refresh is outside this test.') },
  }
}

function renderFor(overrides: AccountOverrides = {}, strict = false) {
  const page = (
    <MemoryRouter>
      <VendorAccountContext.Provider value={accountFor(overrides)}>
        <VendorOverviewPage />
      </VendorAccountContext.Provider>
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{page}</StrictMode> : page)
}

async function settle() {
  for (let round = 0; round < 2; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await Promise.resolve()
      await Promise.resolve()
    })
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function order(
  id: string,
  deliveryStatus: VendorOrderSummary['deliveryStatus'],
  deliveryDate: string | null,
): VendorOrderSummary {
  return {
    id,
    customerName: null,
    customerMobile: '9000000001',
    total: 320,
    deliveryStatus,
    paymentStatus: 'DUE',
    deliveryDate,
    itemCount: null,
  }
}

function pageOf(orders: VendorOrderSummary[], lastPage = true): VendorOrderPage {
  return { orders, page: 0, totalPages: lastPage ? 1 : 2, totalElements: orders.length, lastPage }
}

function size(skuId: string, productId: string | null): VendorSize {
  return {
    skuId,
    productId,
    priceId: null,
    name: `Product ${productId ?? skuId}`,
    size: null,
    listPrice: null,
    salePrice: null,
    active: true,
    imagePath: null,
  }
}

function stubOrders(orders: VendorOrderSummary[], lastPage = true) {
  return vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf(orders, lastPage))
}

const latestPanel = () =>
  screen.getByRole('heading', { name: 'Latest orders' }).closest('[data-slot="card"]') as HTMLElement

describe('VendorOverviewPage store-scoped reads', () => {
  it('lists latest orders by vendorId and never calls the user-ID-keyed insights endpoint', async () => {
    const list = stubOrders([
      order('4021', 'PENDING', '2026-09-06'),
      order('4010', 'DELIVERED', '2026-09-02'),
    ])

    renderFor({ storeIdentifier: 'green-bowl' })
    await settle()

    expect(list).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledWith('vendor-1', { page: 0 }, { signal: expect.any(AbortSignal) })
    expect(vendorService.getInsights).not.toHaveBeenCalled()
    expect(
      within(latestPanel())
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Order', 'Mobile', 'Delivery', 'Amount', 'Status'])
    expect(within(latestPanel()).getByRole('link', { name: 'Order #4021' }).getAttribute('href')).toBe(
      '/vendor/orders/4021',
    )
    expect(within(latestPanel()).getByRole('link', { name: 'Order #4010' })).toBeTruthy()
    expect(within(latestPanel()).getByText('Today')).toBeTruthy()
    expect(within(latestPanel()).getByText('New')).toBeTruthy()
    expect(within(latestPanel()).getByText('Delivered')).toBeTruthy()
    expect(within(latestPanel()).getAllByText(formatCurrency(320))).toHaveLength(2)
    expect(within(latestPanel()).queryByRole('link', { name: /whatsapp/i })).toBeNull()
    expect(latestPanel().querySelector('a[href*="wa.me"]')).toBeNull()
    expect(within(latestPanel()).getByRole('link', { name: 'See all' }).getAttribute('href')).toBe(
      '/vendor/orders',
    )
    expect(screen.getByRole('link', { name: /Share shop link/ }).getAttribute('href')).toBe(
      '/vendor/storefront',
    )
    expect(screen.getByRole('link', { name: /Manage products/ }).getAttribute('href')).toBe(
      '/vendor/products',
    )
    expect(screen.getByRole('link', { name: /Open storefront/ }).getAttribute('href')).toBe(
      '/stores/green-bowl',
    )
  })

  it('shows the Orders total from the same read, beside Products and no status tiles', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue({
      ...pageOf([order('4021', 'PENDING', '2026-09-06')], false),
      totalElements: 37,
    })

    renderFor()
    await settle()

    expect(list).toHaveBeenCalledTimes(1)
    expect(vendorService.getInsights).not.toHaveBeenCalled()
    const tile = screen.getByRole('link', { name: 'Orders 37' })
    expect(tile.getAttribute('href')).toBe('/vendor/orders')
    const names = Array.from((tile.parentElement as HTMLElement).querySelectorAll('a')).map((a) => a.textContent)
    expect(names).toEqual(['Orders 37', 'Products 0'])
    expect(screen.queryByRole('link', { name: /^New/ })).toBeNull()
  })

  it('holds the Orders tile with a placeholder while the read is pending', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockReturnValue(new Promise(() => {}))

    renderFor()
    await settle()

    const grid = screen.getByRole('link', { name: /^Products/ }).parentElement as HTMLElement
    expect(grid.children).toHaveLength(2)
    expect(grid.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByRole('status', { name: 'Loading latest orders' })).toBeTruthy()
  })

  it('shows a dash on the tile and an error in the panel when the read fails, and retries once', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list')
      .mockRejectedValueOnce(new Error('Orders are down'))
      .mockResolvedValue(pageOf([order('4021', 'PENDING', '2026-09-06')]))

    renderFor()
    await settle()

    expect(screen.getByRole('link', { name: 'Orders —' })).toBeTruthy()
    fireEvent.click(within(latestPanel()).getByRole('button', { name: 'Try again' }))
    await settle()

    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('link', { name: 'Orders 1' })).toBeTruthy()
    expect(within(latestPanel()).getByRole('link', { name: 'Order #4021' })).toBeTruthy()
  })

  it('says there are no orders yet, and keeps the way to Orders', async () => {
    stubOrders([])

    renderFor()
    await settle()

    expect(within(latestPanel()).getByText('No orders yet.')).toBeTruthy()
    expect(within(latestPanel()).getByRole('link', { name: 'See all' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Orders 0' })).toBeTruthy()
  })

  it('resolves all internal links against managed basePath and reads strictly by explicit vendorId for an admin session', async () => {
    useAuthStore.getState().applySession({
      token: 'admin-token',
      refreshToken: null,
      user: {
        id: 'admin-1',
        name: 'Platform Admin',
        email: 'admin@example.test',
        role: 'admin',
        roles: ['admin'],
        vendors: [],
      },
    })
    const list = stubOrders([order('4021', 'PENDING', '2026-09-06')])
    const listSizes = vi.spyOn(vendorProductsService, 'listSizes').mockResolvedValue([
      size('1', 'p1'),
      size('2', 'p2'),
    ])

    renderFor({
      vendorId: '42',
      mode: 'managed',
      basePath: '/admin/stores/42',
      storeIdentifier: 'fresh-mart',
    })
    await settle()

    expect(list).toHaveBeenCalledWith('42', { page: 0 }, { signal: expect.any(AbortSignal) })
    expect(listSizes).toHaveBeenCalledWith('42', expect.any(AbortSignal))
    expect(vendorService.getInsights).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Orders 1' }).getAttribute('href')).toBe('/admin/stores/42/orders')
    expect(screen.getByRole('link', { name: 'Products 2' }).getAttribute('href')).toBe('/admin/stores/42/products')
    expect(within(latestPanel()).getByRole('link', { name: 'See all' }).getAttribute('href')).toBe(
      '/admin/stores/42/orders',
    )
    expect(within(latestPanel()).getByRole('link', { name: 'Order #4021' }).getAttribute('href')).toBe(
      '/admin/stores/42/orders/4021',
    )
    expect(screen.getByRole('link', { name: /Share shop link/ }).getAttribute('href')).toBe(
      '/admin/stores/42/storefront',
    )
    expect(screen.getByRole('link', { name: /Manage products/ }).getAttribute('href')).toBe(
      '/admin/stores/42/products',
    )
    expect(screen.getByRole('link', { name: /Open storefront/ }).getAttribute('href')).toBe(
      '/stores/fresh-mart',
    )
  })

  it('ignores stale orders and product responses when vendorId changes mid-flight', async () => {
    const staleOrders = deferred<VendorOrderPage>()
    const freshOrders = deferred<VendorOrderPage>()
    const staleSizes = deferred<VendorSize[]>()
    const freshSizes = deferred<VendorSize[]>()

    const list = vi.spyOn(vendorOrdersService, 'list')
      .mockReturnValueOnce(staleOrders.promise)
      .mockReturnValueOnce(freshOrders.promise)
    vi.spyOn(vendorProductsService, 'listSizes')
      .mockReturnValueOnce(staleSizes.promise)
      .mockReturnValueOnce(freshSizes.promise)

    const view = renderFor({ vendorId: '42', mode: 'managed', basePath: '/admin/stores/42' })
    await settle()
    const staleSignal = list.mock.calls[0][2]?.signal as AbortSignal
    expect(staleSignal.aborted).toBe(false)

    view.rerender(
      <MemoryRouter>
        <VendorAccountContext.Provider
          value={accountFor({ vendorId: '55', mode: 'managed', basePath: '/admin/stores/55' })}
        >
          <VendorOverviewPage />
        </VendorAccountContext.Provider>
      </MemoryRouter>,
    )
    await settle()
    expect(staleSignal.aborted).toBe(true)

    await act(async () => {
      freshOrders.resolve(pageOf([order('5501', 'PENDING', '2026-09-06')]))
      staleOrders.resolve(pageOf([order('4201', 'PENDING', '2026-09-06')]))
      freshSizes.resolve([size('1', 'p1'), size('2', 'p2')])
      staleSizes.resolve([size('9', 'p9')])
      await Promise.resolve()
    })

    expect(screen.getByRole('link', { name: 'Order #5501' }).getAttribute('href')).toBe(
      '/admin/stores/55/orders/5501',
    )
    expect(screen.queryByRole('link', { name: 'Order #4201' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Products 2' }).getAttribute('href')).toBe('/admin/stores/55/products')
  })
})

describe('VendorOverviewPage product count', () => {
  it('counts products from the catalog, grouping sizes as the Products page does', async () => {
    stubOrders([])
    const listSizes = vi.spyOn(vendorProductsService, 'listSizes').mockResolvedValue([
      size('1', 'p1'), size('2', 'p1'), size('3', 'p2'), size('4', null),
    ])

    renderFor()
    await settle()

    expect(listSizes).toHaveBeenCalledWith('vendor-1', expect.any(AbortSignal))
    expect(screen.getByRole('link', { name: 'Products 3' }).getAttribute('href')).toBe('/vendor/products')
  })

  it('shows a dash rather than zero when the catalog read fails', async () => {
    stubOrders([])
    vi.spyOn(vendorProductsService, 'listSizes').mockRejectedValue(new Error('Could not load all your products.'))

    renderFor()
    await settle()

    expect(screen.getByRole('link', { name: 'Products —' })).toBeTruthy()
  })

  it('holds the Products cell with a placeholder while the catalog loads', async () => {
    stubOrders([])
    vi.spyOn(vendorProductsService, 'listSizes').mockReturnValue(new Promise(() => {}))

    renderFor()
    await settle()

    const grid = screen.getByRole('link', { name: 'Orders 0' }).parentElement as HTMLElement
    expect(screen.queryByRole('link', { name: /^Products/ })).toBeNull()
    expect(grid.children).toHaveLength(2)
    expect(within(grid.lastElementChild as HTMLElement).getByRole('status', { name: 'Loading your product count' })).toBeTruthy()
    expect(grid.textContent).not.toContain('…')
  })
})

describe('VendorOverviewPage store state', () => {
  it('shows the parameterised status screen without fetching when the store is not open', async () => {
    const list = stubOrders([])
    const listSizes = vi.spyOn(vendorProductsService, 'listSizes').mockResolvedValue([])

    renderFor({ storeState: 'UNDER_REVIEW' })
    await settle()

    expect(screen.getByText('Awaiting approval')).toBeTruthy()
    expect(list).not.toHaveBeenCalled()
    expect(listSizes).not.toHaveBeenCalled()
    expect(vendorService.getInsights).not.toHaveBeenCalled()
  })

  it('offers a suspended store no action it cannot perform', async () => {
    stubOrders([])

    renderFor({ storeState: 'SUSPENDED' })
    await settle()

    expect(screen.getByText('Store suspended')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('resolves the rejected store settings link against basePath in vendor mode', async () => {
    stubOrders([])

    renderFor({ storeState: 'REJECTED', vendorId: '42', mode: 'vendor', basePath: '/vendor' })
    await settle()

    expect(screen.getByRole('link', { name: 'Check your store details' }).getAttribute('href')).toBe(
      '/vendor/settings',
    )
  })

  it.each([
    ['SETTING_UP', 'Setting up'],
    ['UNDER_REVIEW', 'Under review'],
    ['REJECTED', 'Rejected'],
    ['SUSPENDED', 'Suspended'],
  ] as const)(
    'shows normal overview content with a non-blocking %s notice in managed mode and never blocks with Continue setup',
    async (storeState, expectedLabel) => {
      const list = stubOrders([order('4021', 'PENDING', '2026-09-06')])
      const listSizes = vi.spyOn(vendorProductsService, 'listSizes').mockResolvedValue([size('1', 'p1')])

      renderFor({
        storeState,
        vendorId: '42',
        mode: 'managed',
        basePath: '/admin/stores/42',
        storeIdentifier: 'sample-store',
      })
      await settle()

      const notice = screen.getByRole('status', { name: 'Store state' })
      expect(notice.textContent).toContain(expectedLabel)
      expect(screen.queryByRole('link', { name: 'Continue setup' })).toBeNull()
      expect(screen.queryByRole('link', { name: /Open storefront/ })).toBeNull()
      expect(list).toHaveBeenCalledWith('42', { page: 0 }, { signal: expect.any(AbortSignal) })
      expect(listSizes).toHaveBeenCalledWith('42', expect.any(AbortSignal))
      expect(screen.getByRole('link', { name: 'Orders 1' }).getAttribute('href')).toBe('/admin/stores/42/orders')
      expect(screen.getByRole('link', { name: 'Products 1' }).getAttribute('href')).toBe('/admin/stores/42/products')
      expect(within(latestPanel()).getByRole('link', { name: 'Order #4021' }).getAttribute('href')).toBe(
        '/admin/stores/42/orders/4021',
      )
    },
  )
})

describe('VendorOverviewPage under StrictMode', () => {
  it('reads orders and catalog once each and never calls insights', async () => {
    const list = stubOrders([])
    const listSizes = vi.spyOn(vendorProductsService, 'listSizes').mockResolvedValue([])

    renderFor({ storeState: 'OPEN' }, true)
    await settle()

    expect(list).toHaveBeenCalledTimes(1)
    expect(listSizes).toHaveBeenCalledTimes(1)
    expect(listSizes.mock.calls[0][1]?.aborted).toBe(false)
    expect(vendorService.getInsights).not.toHaveBeenCalled()
  })
})
