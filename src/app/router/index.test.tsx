// @vitest-environment jsdom

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { invalidateVendorContext, loadVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import {
  authService,
  configureApiClient,
  isApiEnabled,
  liveBillingService,
  mapVendorContext,
  platformCategoriesService,
  platformProductsService,
  platformVendorsService,
  vendorOrdersService,
  vendorSubscriptionsService,
} from '@/shared/api'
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
    import('@/modules/admin/pages/AdminCategoriesPage'),
    import('@/modules/admin/pages/AdminProductsPage'),
    import('@/modules/vendor/components/VendorShell'),
    import('@/modules/vendor/pages/VendorOverviewPage'),
    import('@/modules/vendor/pages/VendorOrdersPage'),
    import('@/modules/vendor/pages/VendorSubscriptionsPage'),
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
  useAuthStore.getState().clearSession()
  useAuthStore.getState().setHydrated(false)
  vi.restoreAllMocks()
  vi.unstubAllEnvs(); configureApiClient({ useApi: isApiEnabled() })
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

  it('still asks an administrator for a customer sign-in on customer routes', async () => {
    signIn({ role: 'admin', roles: ['customer', 'admin'] })
    window.history.pushState({}, '', '/orders')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/login'))
  })
})

describe('Vendor | Admin switch', () => {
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

  const sideSwitch = () => screen.findByRole('group', { name: 'Dashboard side' })

  beforeEach(() => {
    vi.spyOn(platformCategoriesService, 'listAll').mockResolvedValue([])
    vi.spyOn(platformProductsService, 'list').mockResolvedValue({ items: [], page: 0, pageSize: 10, totalElements: 0, totalPages: 1 })
    vi.spyOn(platformProductsService, 'getStats').mockResolvedValue({ total: 0, needsPhoto: 0, needsFeatures: 0 })
    vi.spyOn(platformVendorsService, 'getTotal').mockResolvedValue(0)
    vi.spyOn(platformCategoriesService, 'getTotal').mockResolvedValue(0)
  })

  it('moves a vendor and administrator from the admin side to the vendor landing without signing in', async () => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/admin/products')

    render(<AppRouter />)

    const group = await sideSwitch()
    expect(within(group).getByRole('button', { name: 'Admin' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(group).getByRole('button', { name: 'Vendor' }))

    // Demo mode lands every vendor in setup, exactly as a vendor sign-in does.
    expect(await screen.findByRole('heading', { name: 'Setup stub' })).toBeTruthy()
    expect(window.location.pathname).toBe('/onboarding')
    expect(useAuthStore.getState().user?.role).toBe('vendor')
  })

  it('opens the vendor dashboard to an administrator who is also a vendor, and switches back to admin', async () => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/vendor')

    render(<AppRouter />)

    expect(await screen.findByRole('complementary', { name: 'Vendor navigation' })).toBeTruthy()
    const group = await sideSwitch()
    expect(within(group).getByRole('button', { name: 'Vendor' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(group).getByRole('button', { name: 'Admin' }))

    expect(await screen.findByRole('complementary', { name: 'Admin navigation' })).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/overview')
    expect(useAuthStore.getState().user?.role).toBe('admin')

    // Back returns to the vendor side, which makes vendor active again.
    act(() => window.history.back())
    expect(await screen.findByRole('complementary', { name: 'Vendor navigation' })).toBeTruthy()
    await waitFor(() => expect(useAuthStore.getState().user?.role).toBe('vendor'))
  })

  it('makes vendor the active side when an administrator who is also a vendor opens a vendor route', async () => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/vendor/orders')

    render(<AppRouter />)

    expect(await screen.findByRole('complementary', { name: 'Vendor navigation' })).toBeTruthy()
    expect(useAuthStore.getState().user?.role).toBe('vendor')
    expect(window.location.pathname).toBe('/vendor/orders')

    // Reload: the vendor side stays, landing as any vendor's sign-in does.
    cleanup()
    await useAuthStore.persist.rehydrate()
    window.history.pushState({}, '', '/vendor/login')
    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/onboarding'))
  })

  it('keeps the side last chosen through a reload', async () => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/admin/products')
    render(<AppRouter />)
    fireEvent.click(within(await sideSwitch()).getByRole('button', { name: 'Vendor' }))
    await waitFor(() => expect(window.location.pathname).toBe('/onboarding'))

    // Reload: a fresh render from the persisted session, arriving at the sign-in screen.
    cleanup()
    await useAuthStore.persist.rehydrate()
    window.history.pushState({}, '', '/vendor/login')
    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/onboarding'))
  })

  it.each([
    ['a vendor', { role: 'vendor', roles: ['vendor'] }, '/vendor', 'Vendor navigation'],
    ['an administrator who is not a vendor', { role: 'admin', roles: ['admin'] }, '/admin/products', 'Admin navigation'],
  ] as const)('shows %s no switch', async (_who, user, path, rail) => {
    signIn({ role: user.role, roles: [...user.roles] })
    window.history.pushState({}, '', path)

    render(<AppRouter />)

    expect(await screen.findByRole('complementary', { name: rail })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Dashboard side' })).toBeNull()
  })

  it('keeps an administrator who is not a vendor off the vendor side', async () => {
    signIn({ role: 'admin', roles: ['admin'], vendors: [], vendorId: undefined })
    window.history.pushState({}, '', '/vendor/orders')

    render(<AppRouter />)

    await waitFor(() => expect(window.location.pathname).toBe('/admin/overview'))
    expect(screen.queryByRole('complementary', { name: 'Vendor navigation' })).toBeNull()
  })

  it('leaves both sides on sign-out', async () => {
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

  it('leaves both sides when the session is lost', async () => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/vendor')
    render(<AppRouter />)
    expect(await screen.findByRole('complementary', { name: 'Vendor navigation' })).toBeTruthy()

    act(() => useAuthStore.getState().clearSession())

    await waitFor(() => expect(window.location.pathname).toBe('/vendor/login'))
    cleanup()
    window.history.pushState({}, '', '/admin/products')
    render(<AppRouter />)
    await waitFor(() => expect(window.location.pathname).toBe('/vendor/login'))
  })
})
