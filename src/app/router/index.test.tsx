// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { invalidateVendorContext, loadVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import {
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

beforeEach(async () => {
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
    expect(listOrders).toHaveBeenCalledWith('vendor-1', {
      page: 0,
      status: null,
      startDate: null,
      endDate: null,
    })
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
    vi.spyOn(platformVendorsService, 'list').mockResolvedValue({ items: [], page: 0, pageSize: 10, totalElements: 0, totalPages: 1 })
  })

  it('opens Products for an administrator, with the shipped screens in the sidebar', async () => {
    signIn({ role: 'admin', roles: ['vendor', 'admin'] })
    window.history.pushState({}, '', '/admin')

    render(<AppRouter />)

    const rail = await screen.findByRole('complementary', { name: 'Admin navigation' })
    expect(within(rail).getAllByRole('link').filter((link) => link.closest('nav'))
      .map((link) => link.textContent)).toEqual(['Vendors', 'Categories', 'Products'])
    expect(await screen.findByRole('heading', { name: 'Products', level: 1 })).toBeTruthy()
    expect(window.location.pathname).toBe('/admin/products')
  })

  it('opens Categories for an administrator', async () => {
    vi.spyOn(platformCategoriesService, 'list').mockResolvedValue({ items: [], page: 0, pageSize: 10, totalElements: 0, totalPages: 1 })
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
