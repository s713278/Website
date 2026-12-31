// @vitest-environment jsdom

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { invalidateVendorContext, loadVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import {
  ApiError,
  authService,
  configureApiClient,
  liveBillingService,
  mapVendorContext,
  platformCategoriesService,
  platformProductsService,
  platformVendorsService,
  vendorOnboardingService,
  vendorOrdersService,
  vendorProductsService,
  vendorService,
  vendorSubscriptionsService,
} from '@/shared/api'
import { clearVendorHeaderHint, readVendorHeaderHint } from '@/modules/vendor/store/vendor-header-hint-store'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { User } from '@/shared/types'
import { AppRouter } from './index'

// A page chunk that never arrives, as on a network too slow for the preload to win.
vi.mock('@/modules/vendor/pages/VendorPlanPage', () => new Promise(() => {}))
// Setup is where a vendor lands in demo mode; its wizard is not under test here.
vi.mock('@/modules/vendor/pages/VendorOnboardingPage', () => ({ VendorOnboardingPage: () => <h1>Setup stub</h1> }))

// Transform the lazy route chunks once, up front: a cold chunk loading inside a test competes with
// the other workers and can push its first query past the timeout under a full run.
beforeAll(async () => {
  await Promise.all([
    import('@/modules/admin/components/AdminShell'),
    import('@/modules/admin/pages/AdminOverviewPage'),
    import('@/modules/admin/pages/AdminVendorsPage'),
    import('@/modules/admin/pages/AdminCatalogImportPage'),
    import('@/modules/admin/pages/AdminVendorCreatePage'),
    import('@/modules/admin/pages/AdminCategoriesPage'),
    import('@/modules/admin/pages/AdminProductsPage'),
    import('@/modules/admin/components/ManagedStoreShell'),
    import('@/modules/admin/pages/ManagedSetupPage'),
    import('@/modules/vendor/components/VendorShell'),
    import('@/modules/vendor/pages/VendorOverviewPage'),
    import('@/modules/vendor/pages/VendorOrdersPage'),
    import('@/modules/vendor/pages/VendorOrderDetailPage'),
    import('@/modules/vendor/pages/VendorSubscriptionsPage'),
    import('@/modules/vendor/pages/VendorProductsPage'),
    import('@/modules/vendor/pages/VendorStorefrontPage'),
    import('@/modules/vendor/pages/VendorSettingsPage'),
  ])
})

beforeEach(async () => {
  // Demo mode throughout: a local .env must not turn these routes live. Billing reads go to the
  // local billing helper even in demo mode, so they are stubbed too; no test reaches the network.
  vi.stubEnv('VITE_USE_API', 'false'); configureApiClient({ useApi: false })
  vi.spyOn(liveBillingService, 'readSubscription').mockResolvedValue({ kind: 'not-live' })
  vi.spyOn(liveBillingService, 'listPaidPlans').mockResolvedValue([])
  vi.spyOn(liveBillingService, 'readHistory').mockResolvedValue([])
  window.history.pushState({}, '', '/vendor/orders/subscriptions')
  invalidateVendorContext()
  useAuthStore.getState().applySession({
    token: 'test-token',
    refreshToken: null,
    user: {
      id: 'test-user',
      name: 'Test Vendor',
      email: 'vendor@example.test',
      role: 'vendor',
      roles: ['vendor'],
      vendors: [{ vendorId: 'vendor-1' }],
      vendorId: 'vendor-1',
    },
  })
  useAuthStore.getState().setHydrated(true)

  await loadVendorContext('vendor-1', async () =>
    mapVendorContext({
      data: {
        vendor_id: 'vendor-1',
        business_name: 'Test Store',
        vendor_status: 'ACTIVE',
        approval_status: 'APPROVED',
        onboarding: { status: 'COMPLETED', next_step: 11 },
      },
    }),
  )
})

afterEach(() => {
  cleanup()
  invalidateVendorContext()
  clearVendorHeaderHint()
  useAuthStore.getState().clearSession()
  useAuthStore.getState().setHydrated(false)
  vi.restoreAllMocks()
  vi.unstubAllEnvs(); configureApiClient({ useApi: undefined })
})

describe('vendor order routes', () => {
  it('routes the static subscriptions path ahead of order detail and keeps Orders active', async () => {
    vi.spyOn(vendorSubscriptionsService, 'list').mockResolvedValue({
      subscriptions: [],
      page: 0,
      totalPages: 1,
      totalElements: 0,
      lastPage: true,
    })
    const getOrder = vi.spyOn(vendorOrdersService, 'get').mockResolvedValue(null)
    const listOrders = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue({
      orders: [],
      page: 0,
      totalPages: 1,
      totalElements: 0,
      lastPage: true,
    })

    render(<AppRouter />)

    expect(await screen.findByRole('heading', { name: 'Subscriptions' })).toBeTruthy()
    expect(getOrder).not.toHaveBeenCalled()
    expect(screen.queryByText('Order not found')).toBeNull()

    const activeOrderLinks = screen
      .getAllByRole('link', { name: 'Orders' })
      .filter((link) => link.getAttribute('aria-current') === 'page')
    expect(activeOrderLinks).toHaveLength(2)

    const tabs = screen.getByRole('navigation', { name: 'Orders sections' })
    expect(within(tabs).getByRole('link', { name: 'Subscriptions' }).getAttribute('aria-current'))
      .toBe('page')

    fireEvent.click(within(tabs).getByRole('link', { name: 'Orders' }))

    expect(await screen.findByRole('heading', { name: 'Orders' })).toBeTruthy()
    // The heading is the shell's; the page's read can land a moment after it under load.
    await waitFor(() =>
      expect(listOrders).toHaveBeenCalledWith(
        'vendor-1',
        {
          page: 0,
          size: 5,
          mobile: null,
          status: null,
          startDate: null,
          endDate: null,
        },
        { signal: expect.any(AbortSignal) },
      ),
    )
  })
})

describe('in-shell page chunks', () => {
  it('loads inside main, with the chrome shown, while the page chunk has not arrived', async () => {
    window.history.pushState({}, '', '/vendor/plan')

    render(<AppRouter />)

    expect(await screen.findByRole('complementary', { name: 'Vendor navigation' })).toBeTruthy()
    expect(within(screen.getByRole('main')).getByRole('status', { name: 'Loading' })).toBeTruthy()
  })
})

describe('session restore', () => {
  it('fills the screen with one loader on a vendor route', () => {
    window.history.pushState({}, '', '/vendor')
    useAuthStore.getState().setHydrated(false)

    render(<AppRouter />)

    expect(screen.getAllByRole('status', { name: 'Loading' })).toHaveLength(1)
    expect(screen.queryByText('Restoring session…')).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'Vendor navigation' })).toBeNull()
  })

  it('keeps the customer header and loads inside the page on a customer route', () => {
    window.history.pushState({}, '', '/orders')
    useAuthStore.getState().setHydrated(false)

    render(<AppRouter />)

    expect(screen.getByRole('banner')).toBeTruthy()
    expect(within(screen.getByRole('main')).getAllByRole('status', { name: 'Loading' })).toHaveLength(1)
    expect(screen.queryByText('Restoring session…')).toBeNull()
  })
})

describe('admin routes', () => {
  function signIn(user: Pick<User, 'role' | 'roles'>) {
    useAuthStore.getState().applySession({
      token: 'test-token',
      refreshToken: null,
      user: {
        id: 'test-user',
        name: 'Test User',
        email: 'user@example.test',
        vendors: [{ vendorId: 'vendor-1' }],
        vendorId: 'vendor-1',
        ...user,
      },
    })
  }

  beforeEach(() => {
    vi.spyOn(platformCategoriesService, 'listAll').mockResolvedValue([
      { id: 12, name: 'Dairy', businessType: null, businessTypeId: null, imageUrl: null, description: null },
    ])
    vi.spyOn(platformProductsService, 'list').mockResolvedValue({ items: [], page: 0, pageSize: 10, totalElements: 0, totalPages: 1 })
    vi.spyOn(platformProductsService, 'getStats').mockResolvedValue({ total: 0, needsPhoto: 0, needsFeatures: 0 })
    vi.spyOn(platformVendorsService, 'getTotal').mockResolvedValue(0)
    vi.spyOn(platformCategoriesService, 'getTotal').mockResolvedValue(0)
    vi.spyOn(platformVendorsService, 'list').mockResolvedValue({ items: [], page: 0, pageSize: 10, totalElements: 0, totalPages: 1 })
  })

  it('opens Overview for an administrator, with the shipped screens in the sidebar', async () => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/admin')

    render(<AppRouter />)

    const rail = await screen.findByRole('complementary', { name: 'Admin navigation' })
    expect(within(rail).getAllByRole('link').filter((link) => link.closest('nav'))
      .map((link) => link.textContent)).toEqual(['Overview', 'Vendors', 'Categories', 'Products'])
    expect(await screen.findByRole('heading', { name: 'Overview', level: 1 })).toBeTruthy()
    expect(await screen.findByText(/^The marketplace at a glance/)).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/overview')
  })

  it('opens Categories for an administrator', async () => {
    vi.spyOn(platformCategoriesService, 'listAll').mockResolvedValue([])
    vi.spyOn(platformCategoriesService, 'listBusinessTypes').mockResolvedValue([])
    signIn({ role: 'admin', roles: ['admin'] })
    window.history.pushState({}, '', '/admin/categories')

    render(<AppRouter />)

    expect(await screen.findByRole('heading', { name: 'Categories', level: 1 })).toBeTruthy()
    expect(await screen.findByText('No categories match')).toBeTruthy()
  })

  it('opens Vendors from the admin sidebar', async () => {
    signIn({ role: 'admin', roles: ['admin'] })
    window.history.pushState({}, '', '/admin/products')

    render(<AppRouter />)

    const rail = await screen.findByRole('complementary', { name: 'Admin navigation' })
    fireEvent.click(within(rail).getByRole('link', { name: 'Vendors' }))

    expect(await screen.findByRole('heading', { name: 'Vendors', level: 1 })).toBeTruthy()
    expect(await screen.findByText('No vendors match')).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/vendors')
  })

  it.each([
    ['a vendor', { role: 'vendor', roles: ['vendor'] }, '/vendor'],
    ['a customer', { role: 'customer', roles: ['customer'] }, '/cart'],
  ] as const)('sends %s without ADMIN away from /admin', async (_who, user, home) => {
    signIn({ role: user.role, roles: [...user.roles] })
    window.history.pushState({}, '', '/admin/products')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe(home))
    expect(screen.queryByRole('complementary', { name: 'Admin navigation' })).toBeNull()
  })

  it('sends a signed-out visitor to sign in', async () => {
    useAuthStore.getState().clearSession()
    window.history.pushState({}, '', '/admin/products')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/vendor/login'))
  })

  it('sends an administrator on a customer-only route to the admin dashboard', async () => {
    signIn({ role: 'admin', roles: ['customer', 'admin'] })
    window.history.pushState({}, '', '/orders')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/admin/overview'))
  })

  it('opens Import catalog inside AdminShell keeping Vendors active and round-trips vendor list state', async () => {
    const listVendors = vi.spyOn(platformVendorsService, 'list').mockResolvedValue({
      items: [
        {
          id: 9001,
          name: 'Sample Pickle House',
          phone: '5550000101',
          ownerName: 'Meera Nair',
          businessType: 'Traditional Foods',
          vendorStatus: 'ACTIVE',
          approvalStatus: 'APPROVED',
          subscriptionStatus: 'ACTIVE',
          createdAt: '05-01-2026',
          liveAt: '08-01-2026',
          areas: ['560038'],
        },
      ],
      page: 0,
      pageSize: 20,
      totalElements: 25,
      totalPages: 2,
    })

    signIn({ role: 'admin', roles: ['admin'] })
    window.history.pushState({}, '', '/admin/vendors')
    render(<AppRouter />)

    await screen.findByRole('link', { name: 'Sample Pickle House' })

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search vendors' }), { target: { value: 'Pickle' } })
    fireEvent.change(screen.getByLabelText('Store status'), { target: { value: 'ACTIVE' } })
    fireEvent.change(screen.getByLabelText('Subscription status'), { target: { value: 'ACTIVE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(listVendors.mock.lastCall?.[0]).toEqual({
      page: 0,
      pageSize: 10,
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    }))

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '20' } })
    await waitFor(() => expect(listVendors.mock.lastCall?.[0]).toMatchObject({ page: 0, pageSize: 20 }))

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(listVendors.mock.lastCall?.[0]).toMatchObject({ page: 1, pageSize: 20 }))

    fireEvent.click(screen.getByRole('link', { name: 'Import catalog' }))

    expect(await screen.findByRole('heading', { level: 2, name: 'Import catalog' })).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/vendors/catalog')
    expect(screen.getByRole('heading', { level: 1, name: 'Vendors' })).toBeTruthy()
    const rail = screen.getByRole('complementary', { name: 'Admin navigation' })
    expect(within(rail).getByRole('link', { name: 'Vendors' }).getAttribute('aria-current')).toBe('page')

    fireEvent.click(screen.getByRole('link', { name: 'All vendors' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Vendors' })).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/vendors')
    await waitFor(() => expect(listVendors.mock.lastCall?.[0]).toEqual({
      page: 1,
      pageSize: 20,
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    }))
    expect((screen.getByRole('searchbox', { name: 'Search vendors' }) as HTMLInputElement).value).toBe('Pickle')
    expect((screen.getByLabelText('Store status') as HTMLSelectElement).value).toBe('ACTIVE')
    expect((screen.getByLabelText('Subscription status') as HTMLSelectElement).value).toBe('ACTIVE')
    expect((screen.getByLabelText('Rows per page') as HTMLSelectElement).value).toBe('20')
  })

  it.each([
    ['a vendor', { role: 'vendor', roles: ['vendor'] }, '/vendor'],
    ['a customer', { role: 'customer', roles: ['customer'] }, '/cart'],
  ] as const)('sends %s without ADMIN away from /admin/vendors/catalog', async (_who, user, home) => {
    signIn({ role: user.role, roles: [...user.roles] })
    window.history.pushState({}, '', '/admin/vendors/catalog')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe(home))
    expect(screen.queryByRole('complementary', { name: 'Admin navigation' })).toBeNull()
  })

  it('sends a signed-out visitor on /admin/vendors/catalog to sign in', async () => {
    useAuthStore.getState().clearSession()
    window.history.pushState({}, '', '/admin/vendors/catalog')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/vendor/login'))
  })

  it('opens /admin/vendors/catalog/:vendorId inside AdminShell keeping Vendors active', async () => {
    signIn({ role: 'admin', roles: ['admin'] })
    window.history.pushState({}, '', '/admin/vendors/catalog/9001')

    render(<AppRouter />)

    expect(await screen.findByRole('heading', { level: 2, name: 'Import catalog' })).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/vendors/catalog/9001')
    expect(screen.getByRole('heading', { level: 1, name: 'Vendors' })).toBeTruthy()
    const rail = screen.getByRole('complementary', { name: 'Admin navigation' })
    expect(within(rail).getByRole('link', { name: 'Vendors' }).getAttribute('aria-current')).toBe('page')
  })

  it.each([
    ['a vendor', { role: 'vendor', roles: ['vendor'] }, '/vendor'],
    ['a customer', { role: 'customer', roles: ['customer'] }, '/cart'],
  ] as const)('sends %s without ADMIN away from /admin/vendors/catalog/:vendorId', async (_who, user, home) => {
    signIn({ role: user.role, roles: [...user.roles] })
    window.history.pushState({}, '', '/admin/vendors/catalog/9001')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe(home))
    expect(screen.queryByRole('complementary', { name: 'Admin navigation' })).toBeNull()
  })

  it('sends a signed-out visitor on /admin/vendors/catalog/:vendorId to sign in', async () => {
    useAuthStore.getState().clearSession()
    window.history.pushState({}, '', '/admin/vendors/catalog/9001')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/vendor/login'))
  })
})

describe('an administrator has no vendor side', () => {
  function signIn(user: Pick<User, 'role' | 'roles'> & Partial<User>) {
    useAuthStore.getState().applySession({
      token: 'test-token',
      refreshToken: null,
      user: {
        id: 'test-user',
        name: 'Test User',
        email: 'user@example.test',
        vendors: [{ vendorId: 'vendor-1' }],
        vendorId: 'vendor-1',
        ...user,
      },
    })
  }

  beforeEach(() => {
    vi.spyOn(platformCategoriesService, 'listAll').mockResolvedValue([])
    vi.spyOn(platformProductsService, 'list').mockResolvedValue({ items: [], page: 0, pageSize: 10, totalElements: 0, totalPages: 1 })
    vi.spyOn(platformProductsService, 'getStats').mockResolvedValue({ total: 0, needsPhoto: 0, needsFeatures: 0 })
    vi.spyOn(platformVendorsService, 'getTotal').mockResolvedValue(0)
    vi.spyOn(platformCategoriesService, 'getTotal').mockResolvedValue(0)
  })

  it.each([
    ['/vendor', ['vendor', 'admin']],
    ['/vendor/orders', ['vendor', 'admin']],
    ['/vendor/orders', ['admin']],
  ] satisfies [string, User['roles']][])('sends %s straight to the admin dashboard for roles %j', async (path, roles) => {
    signIn({ role: 'admin', roles })
    window.history.pushState({}, '', path)
    const replace = vi.spyOn(window.history, 'replaceState')

    render(<AppRouter />)

    expect(await screen.findByRole('complementary', { name: 'Admin navigation' })).toBeTruthy()
    await waitFor(() => expect(window.location.pathname).toBe('/admin/overview'))
    expect(replace.mock.calls.map(([, , url]) => String(url))).not.toContain('/vendor/login')
    expect(screen.queryByRole('complementary', { name: 'Vendor navigation' })).toBeNull()
    expect(useAuthStore.getState().user?.role).toBe('admin')
  })

  it('restores an administrator saved on the vendor side to the admin dashboard on reload', async () => {
    signIn({ role: 'vendor', roles: ['vendor', 'admin'] })
    await useAuthStore.persist.rehydrate()
    window.history.pushState({}, '', '/vendor/products')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/admin/overview'))
    expect(useAuthStore.getState().user?.role).toBe('admin')
  })

  it.each(['/login', '/vendor/login', '/register'])('sends an administrator who opens %s to the admin dashboard', async (path) => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', path)

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/admin/overview'))
  })

  it.each([
    ['a vendor', { role: 'vendor', roles: ['vendor'] }, '/vendor', 'Vendor navigation'],
    ['an administrator', { role: 'admin', roles: ['admin'] }, '/admin/products', 'Admin navigation'],
    ['an administrator who also holds a store', { role: 'admin', roles: ['vendor', 'admin'] }, '/admin/products', 'Admin navigation'],
  ] as const)('shows %s no Vendor | Admin switch', async (_who, user, path, rail) => {
    signIn({ role: user.role, roles: [...user.roles] })
    window.history.pushState({}, '', path)

    render(<AppRouter />)

    expect(await screen.findByRole('complementary', { name: rail })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Dashboard side' })).toBeNull()
  })

  it('closes the whole session on sign-out', async () => {
    const signOut = vi.spyOn(authService, 'signOut').mockResolvedValue()
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/admin/products')
    render(<AppRouter />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))

    await waitFor(() => expect(window.location.pathname).toBe('/vendor/login'))
    expect(signOut).toHaveBeenCalledTimes(1)
    cleanup()
    window.history.pushState({}, '', '/vendor')
    render(<AppRouter />)
    await waitFor(() => expect(window.location.pathname).toBe('/vendor/login'))
  })

  it('asks for sign-in again when the session is lost', async () => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/admin/products')
    render(<AppRouter />)
    expect(await screen.findByRole('complementary', { name: 'Admin navigation' })).toBeTruthy()

    act(() => useAuthStore.getState().clearSession())

    await waitFor(() => expect(window.location.pathname).toBe('/vendor/login'))
  })
})

describe('managed store routes (/admin/stores/:vendorId/*)', () => {
  function signIn(user: Pick<User, 'role' | 'roles'> & Partial<User>) {
    useAuthStore.getState().applySession({
      token: 'test-token',
      refreshToken: null,
      user: {
        id: 'test-user',
        name: 'Test Admin',
        email: 'admin@example.test',
        vendors: [{ vendorId: 'vendor-1', name: 'Own Shop' }],
        vendorId: 'vendor-1',
        ...user,
      },
    })
  }

  beforeEach(() => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue({
      orders: [],
      page: 0,
      totalPages: 1,
      totalElements: 0,
      lastPage: true,
    })
    vi.spyOn(vendorOrdersService, 'get').mockResolvedValue(null)
    vi.spyOn(vendorSubscriptionsService, 'list').mockResolvedValue({
      subscriptions: [],
      page: 0,
      totalPages: 1,
      totalElements: 0,
      lastPage: true,
    })
    vi.spyOn(vendorProductsService, 'listSizes').mockResolvedValue([])
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue({
      vendorId: '9001',
      businessName: 'Sample Pickle House',
      description: null,
      businessType: 'Traditional Foods',
      ownerName: 'Meera Nair',
      contactPerson: 'Meera Nair',
      contactNumber: '5550000101',
      email: 'sample-pickle-house@example.com',
      address: '12 Market Road',
      bannerImage: null,
      storeIdentifier: 'sample-pickle-house',
    })
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockImplementation(async (vendorId) => {
      if (String(vendorId) === '9004') {
        return mapVendorContext({
          data: {
            vendor_id: '9004',
            business_name: 'Sample Millet Kitchen',
            store_identifier: null,
            vendor_status: 'INACTIVE',
            approval_status: 'PENDING',
            onboarding: { status: 'IN_PROGRESS', next_step: 4 },
          },
        })
      }
      if (String(vendorId) === '999999') {
        throw new ApiError('Store not found.', 404, null, '/v1/vendors/999999/context', 'not_found')
      }
      return mapVendorContext({
        data: {
          vendor_id: String(vendorId),
          business_name: 'Sample Pickle House',
          store_identifier: 'sample-pickle-house',
          vendor_status: 'ACTIVE',
          approval_status: 'APPROVED',
          onboarding: { status: 'COMPLETED', next_step: 11 },
        },
      })
    })
  })

  it('opens a store from Admin Vendors, keeps filters across navigation, and restores them on Back to all stores', async () => {
    const listVendors = vi.spyOn(platformVendorsService, 'list').mockResolvedValue({
      items: [
        {
          id: 9001,
          name: 'Sample Pickle House',
          phone: '5550000101',
          ownerName: 'Meera Nair',
          businessType: 'Traditional Foods',
          vendorStatus: 'ACTIVE',
          approvalStatus: 'APPROVED',
          subscriptionStatus: 'ACTIVE',
          createdAt: '05-01-2026',
          liveAt: '08-01-2026',
          areas: ['560038'],
        },
      ],
      page: 0,
      pageSize: 20,
      totalElements: 25,
      totalPages: 2,
    })

    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/admin/vendors')
    render(<AppRouter />)

    await screen.findByRole('link', { name: 'Sample Pickle House' })

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search vendors' }), { target: { value: 'Pickle' } })
    fireEvent.change(screen.getByLabelText('Store status'), { target: { value: 'ACTIVE' } })
    fireEvent.change(screen.getByLabelText('Subscription status'), { target: { value: 'ACTIVE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(listVendors.mock.lastCall?.[0]).toEqual({
      page: 0,
      pageSize: 10,
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    }))

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '20' } })
    await waitFor(() => expect(listVendors.mock.lastCall?.[0]).toMatchObject({ page: 0, pageSize: 20 }))

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(listVendors.mock.lastCall?.[0]).toMatchObject({ page: 1, pageSize: 20 }))

    // Open the store from the table.
    fireEvent.click(screen.getByRole('link', { name: 'Sample Pickle House' }))

    expect(await screen.findByRole('status', { name: 'Managed store' })).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/stores/9001/overview')
    expect(useAuthStore.getState().user).toMatchObject({ role: 'admin', vendorId: 'vendor-1' })

    // Move to another tab inside the managed store, then return.
    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    fireEvent.click(rail.getByRole('link', { name: 'Orders' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Orders' })).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/stores/9001/orders')

    fireEvent.click(screen.getByRole('link', { name: 'Back to all stores' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Vendors' })).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/vendors')
    await waitFor(() => expect(listVendors.mock.lastCall?.[0]).toEqual({
      page: 1,
      pageSize: 20,
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    }))
    expect((screen.getByRole('searchbox', { name: 'Search vendors' }) as HTMLInputElement).value).toBe('Pickle')
    expect((screen.getByLabelText('Store status') as HTMLSelectElement).value).toBe('ACTIVE')
    expect((screen.getByLabelText('Subscription status') as HTMLSelectElement).value).toBe('ACTIVE')
    expect((screen.getByLabelText('Rows per page') as HTMLSelectElement).value).toBe('20')
  })

  it.each([
    ['/admin/stores/9001', '/admin/stores/9001/overview', 'Overview'],
    ['/admin/stores/9001/plan', '/admin/stores/9001/overview', 'Overview'],
    ['/admin/stores/9001/unknown-tab', '/admin/stores/9001/overview', 'Overview'],
    ['/admin/stores/9001/unknown/deep/path', '/admin/stores/9001/overview', 'Overview'],
    ['/admin/stores/9001/orders', '/admin/stores/9001/orders', 'Orders'],
    ['/admin/stores/9001/orders/subscriptions', '/admin/stores/9001/orders/subscriptions', 'Subscriptions'],
    ['/admin/stores/9001/orders/4021', '/admin/stores/9001/orders/4021', 'Order #4021'],
    ['/admin/stores/9001/products', '/admin/stores/9001/products', 'Products'],
    ['/admin/stores/9001/storefront', '/admin/stores/9001/storefront', 'Store & Share'],
    ['/admin/stores/9001/customers', '/admin/stores/9001/customers', 'Customers'],
    ['/admin/stores/9001/settings', '/admin/stores/9001/settings', 'Settings'],
    ['/admin/stores/9001/setup', '/admin/stores/9001/setup', 'Store setup'],
  ])('deep-links %s directly to %s (%s) without visiting Vendors first', async (entry, expectedPath, heading) => {
    signIn({ role: 'admin', roles: ['admin'], vendors: [], vendorId: undefined })
    window.history.pushState({}, '', entry)

    render(<AppRouter />)

    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy()
    await waitFor(() => expect(window.location.pathname).toBe(expectedPath))
    expect(screen.getByRole('status', { name: 'Managed store' }).textContent).toContain(
      'Sample Pickle House · Editing this store',
    )
    expect(useAuthStore.getState().user?.role).toBe('admin')
  })

  it('keeps a non-open store inspectable on Overview with exactly one non-blocking notice and no Continue setup', async () => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/admin/stores/9004/overview')

    render(<AppRouter />)

    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Latest orders' })).toBeTruthy()
    const notices = screen.getAllByRole('status', { name: 'Store state' })
    expect(notices).toHaveLength(1)
    expect(notices[0].textContent).toContain('Setting up')
    expect(screen.queryByRole('link', { name: 'Continue setup' })).toBeNull()
    expect(readVendorHeaderHint('9004')).toBeNull()
  })

  it('shows an inline 404 error inside admin chrome without clearing the administrator session', async () => {
    signIn({ role: 'admin', roles: ['admin'], vendors: [], vendorId: undefined })
    window.history.pushState({}, '', '/admin/stores/999999/overview')

    render(<AppRouter />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/not find|not found/i)
    expect(within(alert).getByRole('link', { name: 'Back to all stores' }).getAttribute('href')).toBe('/admin/vendors')
    expect(screen.getByRole('complementary', { name: 'Admin navigation' })).toBeTruthy()
    expect(useAuthStore.getState().user?.role).toBe('admin')
  })

  it.each([
    ['a vendor', { role: 'vendor', roles: ['vendor'] }, '/vendor'],
    ['a customer', { role: 'customer', roles: ['customer'] }, '/cart'],
  ] as const)('refuses %s without ADMIN access to /admin/stores/:vendorId/*', async (_who, user, home) => {
    signIn({ role: user.role, roles: [...user.roles] })
    for (const view of ['overview', 'setup']) {
      window.history.pushState({}, '', `/admin/stores/9001/${view}`)

      render(<AppRouter />)

      await waitFor(() => expect(window.location.pathname).toBe(home))
      expect(screen.queryByRole('status', { name: 'Managed store' })).toBeNull()
      cleanup()
    }
  })

  it('sends a signed-out visitor on /admin/stores/:vendorId/* to sign in', async () => {
    useAuthStore.getState().clearSession()
    window.history.pushState({}, '', '/admin/stores/9001/overview')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/vendor/login'))
  })
})
