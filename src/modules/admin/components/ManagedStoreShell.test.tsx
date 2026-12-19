// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { useUnsavedChangesGuard } from '@/modules/admin/hooks/use-unsaved-changes-guard'
import { invalidateVendorContext, loadVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import { clearVendorHeaderHint, readVendorHeaderHint } from '@/modules/vendor/store/vendor-header-hint-store'
import {
  ApiError,
  configureApiClient,
  isApiEnabled,
  liveBillingService,
  mapVendorContext,
  vendorOnboardingService,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { User } from '@/shared/types'
import { ManagedStoreShell } from './ManagedStoreShell'

function signIn(overrides: Partial<User> = {}) {
  useAuthStore.getState().applySession({
    token: 'admin-token',
    refreshToken: null,
    user: {
      id: 'admin-1',
      name: 'Platform Admin',
      email: 'admin@example.test',
      role: 'admin',
      roles: ['vendor', 'admin'],
      vendors: [{ vendorId: 'own-store', name: 'My Own Shop' }],
      vendorId: 'own-store',
      ...overrides,
    },
  })
}

function storeContext(overrides: {
  vendorId?: string
  businessName?: string
  storeIdentifier?: string | null
  vendorStatus?: string
  approvalStatus?: string
  nextStep?: number
} = {}) {
  const nextStep = overrides.nextStep ?? 11
  return mapVendorContext({
    data: {
      vendor_id: overrides.vendorId ?? '9001',
      business_name: overrides.businessName ?? 'Sample Pickle House',
      store_identifier: overrides.storeIdentifier === undefined ? 'sample-pickle-house' : overrides.storeIdentifier,
      vendor_status: overrides.vendorStatus ?? 'ACTIVE',
      approval_status: overrides.approvalStatus ?? 'APPROVED',
      onboarding: { status: nextStep === 11 ? 'COMPLETED' : 'IN_PROGRESS', next_step: nextStep },
      subscription: { tier: 'FREE', plan_name: 'Free', status: 'ACTIVE' },
    },
  })
}

function VendorsStub() {
  const location = useLocation()
  return (
    <div>
      <h1>Vendors list</h1>
      <output aria-label="Returned state">{JSON.stringify(location.state)}</output>
    </div>
  )
}

const discard = vi.fn()
/** A managed page with unsaved work for as long as it is open. */
function UnsavedSurface() {
  const { hold } = useUnsavedChangesGuard()
  useEffect(() => {
    hold({ saving: false, discard })
    return () => hold(null)
  }, [hold])
  return <p>Unsaved surface</p>
}

function renderManagedShell(initialEntry: string | { pathname: string; state?: unknown }) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/admin/vendors" element={<VendorsStub />} />
        <Route path="/admin/stores/:vendorId" element={<ManagedStoreShell />}>
          <Route path="overview" element={<p>Overview surface</p>} />
          <Route path="orders" element={<p>Orders surface</p>} />
          <Route path="orders/subscriptions" element={<p>Subscriptions surface</p>} />
          <Route path="orders/:orderId" element={<p>Order detail surface</p>} />
          <Route path="customers" element={<p>Customers surface</p>} />
          <Route path="products" element={<p>Products surface</p>} />
          <Route path="storefront" element={<p>Storefront surface</p>} />
          <Route path="settings" element={<p>Settings surface</p>} />
          <Route path="setup" element={<p>Setup surface</p>} />
          <Route path="unsaved" element={<UnsavedSurface />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.stubEnv('VITE_USE_API', 'false')
  configureApiClient({ useApi: false })
  invalidateVendorContext()
  clearVendorHeaderHint()
  signIn()
})

afterEach(() => {
  cleanup()
  invalidateVendorContext()
  clearVendorHeaderHint()
  useAuthStore.getState().clearSession()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  configureApiClient({ useApi: isApiEnabled() })
})

describe('ManagedStoreShell chrome and isolation', () => {
  it('shows amber editing bar, Back to all stores, Admin side switch, footer note with View storefront, and omits Plan/Setup/billing', async () => {
    vi.stubEnv('VITE_USE_API', 'true')
    configureApiClient({ useApi: true })
    const billingRead = vi.spyOn(liveBillingService, 'readSubscription')
      .mockRejectedValue(new Error('No billing read expected.'))
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(storeContext())

    renderManagedShell('/admin/stores/9001/overview')

    expect(await screen.findByText('Overview surface')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Overview')

    // Amber managed-store bar
    const banner = screen.getByRole('status', { name: 'Managed store' })
    expect(banner.textContent).toContain('Sample Pickle House · Editing this store')
    expect(banner.className).toContain('amber')
    const backLink = within(banner).getByRole('link', { name: 'Back to all stores' })
    expect(backLink.getAttribute('href')).toBe('/admin/vendors')

    // Sidebar nav: 7 items with Customers in slot 3 and Store setup after Products (no Plan), pinned to Admin side switch
    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    const navLinks = rail.getAllByRole('link').filter((link) => link.closest('nav'))
    expect(navLinks.map((link) => link.textContent)).toEqual([
      'Overview',
      'Orders',
      'Customers',
      'Products',
      'Store setup',
      'Store & Share',
      'Settings',
    ])
    expect(rail.queryByRole('link', { name: 'Plan' })).toBeNull()

    // Mobile bottom bar: 4 tabs with Customers in slot 3
    const mobileBar = within(screen.getByRole('navigation', { name: 'Admin sections' }))
    expect(mobileBar.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Overview',
      'Orders',
      'Customers',
      'Products',
    ])

    expect(screen.queryByRole('group', { name: 'Dashboard side' })).toBeNull()

    // Footer note + View storefront when open; no plan chip or Finish setup
    expect(rail.getByText("Editing Sample Pickle House. Plan stays on the vendor's own sign-in.")).toBeTruthy()
    expect(rail.getByRole('link', { name: 'View storefront' }).getAttribute('href')).toBe('/stores/sample-pickle-house')
    expect(rail.queryByRole('link', { name: 'Finish setup' })).toBeNull()
    expect(rail.queryByText(/ plan$/)).toBeNull()

    // Header omits Setup and Plan buttons; no billing banners or live billing reads
    const header = within(screen.getByRole('banner'))
    expect(header.queryByRole('link', { name: 'Setup' })).toBeNull()
    expect(header.queryByRole('link', { name: /plan|Pay/i })).toBeNull()
    expect(screen.queryByRole('status', { name: 'Shop plan status' })).toBeNull()
    expect(screen.queryByText(/Share your shop link/)).toBeNull()
    expect(billingRead).not.toHaveBeenCalled()
  })

  it.each([
    ['/admin/stores/9001/overview', 'Overview'],
    ['/admin/stores/9001/orders', 'Orders'],
    ['/admin/stores/9001/orders/subscriptions', 'Subscriptions'],
    ['/admin/stores/9001/orders/4021', 'Order #4021'],
    ['/admin/stores/9001/customers', 'Customers'],
    ['/admin/stores/9001/products', 'Products'],
    ['/admin/stores/9001/storefront', 'Store & Share'],
    ['/admin/stores/9001/settings', 'Settings'],
    ['/admin/stores/9001/setup', 'Store setup'],
  ])('announces the right top-bar title on %s', async (path, title) => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(storeContext())

    renderManagedShell(path)

    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy()
  })

  it('opens Store setup from the phone menu, which closes, while the bottom bar marks nothing', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(storeContext())
    renderManagedShell('/admin/stores/9001/products')
    expect(await screen.findByText('Products surface')).toBeTruthy()

    const menu = screen.getByRole('button', { name: 'Open menu' })
    fireEvent.click(menu)
    const link = within(screen.getByRole('complementary', { name: 'Admin navigation' })).getByRole('link', { name: 'Store setup' })
    expect(link.getAttribute('href')).toBe('/admin/stores/9001/setup')
    fireEvent.click(link)

    expect(await screen.findByText('Setup surface')).toBeTruthy()
    expect(link.getAttribute('aria-current')).toBe('page')
    expect(menu.getAttribute('aria-expanded')).toBe('false')
    const bottomBar = within(screen.getByRole('navigation', { name: 'Admin sections' }))
    expect(bottomBar.queryByRole('link', { current: 'page' })).toBeNull()
  })

  it('preserves Admin Vendors list state across tab switches and restores it on Back to all stores', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(storeContext())
    const savedState = {
      vendorsList: {
        searchKey: 'Pickle',
        status: 'ACTIVE',
        subscriptionStatus: 'ACTIVE',
        page: 1,
        pageSize: 20,
      },
    }

    renderManagedShell({ pathname: '/admin/stores/9001/overview', state: savedState })

    expect(await screen.findByText('Overview surface')).toBeTruthy()

    // Navigate to another tab inside the managed store before returning.
    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    fireEvent.click(rail.getByRole('link', { name: 'Products' }))
    expect(await screen.findByText('Products surface')).toBeTruthy()

    fireEvent.click(screen.getByRole('link', { name: 'Back to all stores' }))
    expect(await screen.findByRole('heading', { name: 'Vendors list' })).toBeTruthy()
    expect(JSON.parse(screen.getByLabelText('Returned state').textContent ?? 'null')).toEqual(savedState)
  })

  it('returns cleanly to /admin/vendors with no state after a direct link or cold reload', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(storeContext())

    renderManagedShell('/admin/stores/9001/settings')

    expect(await screen.findByText('Settings surface')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Back to all stores' }))
    expect(await screen.findByRole('heading', { name: 'Vendors list' })).toBeTruthy()
    expect(JSON.parse(screen.getByLabelText('Returned state').textContent ?? 'null')).toBeNull()
  })

  it.each([
    ['SETTING_UP', { vendorStatus: 'INACTIVE', approvalStatus: 'PENDING', nextStep: 4 }, 'Setting up'],
    ['UNDER_REVIEW', { vendorStatus: 'ACTIVE', approvalStatus: 'PENDING', nextStep: 11 }, 'Under review'],
    ['REJECTED', { vendorStatus: 'ACTIVE', approvalStatus: 'REJECTED', nextStep: 11 }, 'Rejected'],
    ['SUSPENDED', { vendorStatus: 'SUSPENDED', approvalStatus: 'APPROVED', nextStep: 11 }, 'Suspended'],
  ] as const)(
    'keeps %s stores inspectable with a non-blocking store state notice and omits View storefront and Finish setup',
    async (_state, overrides, expectedLabel) => {
      vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(
        storeContext({ vendorId: '9004', ...overrides, storeIdentifier: null }),
      )

      renderManagedShell('/admin/stores/9004/products')

      expect(await screen.findByText('Products surface')).toBeTruthy()
      const notice = screen.getByRole('status', { name: 'Store state' })
      expect(notice.textContent).toContain(expectedLabel)

      const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
      expect(rail.queryByRole('link', { name: 'View storefront' })).toBeNull()
      expect(rail.queryByRole('link', { name: 'Finish setup' })).toBeNull()
      expect(screen.queryByRole('link', { name: 'Continue setup' })).toBeNull()
    },
  )

  it('keeps a pending-approval store under review in the Live API instead of reading it as open', async () => {
    vi.stubEnv('VITE_USE_API', 'true')
    configureApiClient({ useApi: true })
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(
      storeContext({ vendorId: '9004', vendorStatus: 'ACTIVE', approvalStatus: 'PENDING', nextStep: 11 }),
    )

    renderManagedShell('/admin/stores/9004/products')

    expect(await screen.findByText('Products surface')).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Store state' }).textContent).toContain('Under review')
    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    expect(rail.queryByRole('link', { name: 'View storefront' })).toBeNull()
  })

  it('never mutates auth-store or a dual-role admin header hint when opening or leaving a managed store', async () => {
    await loadVendorContext('own-store', async () =>
      storeContext({ vendorId: 'own-store', businessName: 'My Own Shop' }),
    )
    expect(readVendorHeaderHint('own-store')).toMatchObject({ vendorId: 'own-store' })

    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(
      storeContext({ vendorId: '9001', businessName: 'Sample Pickle House' }),
    )

    renderManagedShell('/admin/stores/9001/overview')

    expect(await screen.findByText('Overview surface')).toBeTruthy()
    expect(useAuthStore.getState().user).toMatchObject({
      role: 'admin',
      roles: ['vendor', 'admin'],
      vendorId: 'own-store',
      vendors: [{ vendorId: 'own-store', name: 'My Own Shop' }],
    })
    expect(readVendorHeaderHint('own-store')).toMatchObject({ vendorId: 'own-store' })
    expect(readVendorHeaderHint('9001')).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: 'Back to all stores' }))
    expect(await screen.findByRole('heading', { name: 'Vendors list' })).toBeTruthy()
    expect(useAuthStore.getState().user).toMatchObject({
      role: 'admin',
      vendorId: 'own-store',
    })
  })
})

describe('ManagedStoreShell unsaved-changes guard', () => {
  it('asks once for a page holding unsaved work, then guards no other page', async () => {
    discard.mockClear()
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(storeContext())
    renderManagedShell('/admin/stores/9001/unsaved')
    expect(await screen.findByText('Unsaved surface')).toBeTruthy()

    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    const orders = rail.getByRole('link', { name: 'Orders' })
    fireEvent.click(orders)
    expect(screen.getByRole('alertdialog', { name: 'Leave without saving?' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByText('Unsaved surface')).toBeTruthy()
    expect(discard).not.toHaveBeenCalled()

    fireEvent.click(orders)
    fireEvent.click(screen.getByRole('button', { name: 'Discard and leave' }))
    expect(await screen.findByText('Orders surface')).toBeTruthy()
    expect(discard).toHaveBeenCalledTimes(1)

    fireEvent.click(rail.getByRole('link', { name: 'Settings' }))
    expect(screen.getByText('Settings surface')).toBeTruthy()
    expect(screen.queryByText('Leave without saving?')).toBeNull()
  })
})

describe('ManagedStoreShell error handling', () => {
  it.each(['abc', '0', '-5'])(
    'shows an inline error inside admin chrome for invalid store id "%s" without fetching or clearing session',
    async (badId) => {
      const readContext = vi.spyOn(vendorOnboardingService, 'getVendorContext')

      renderManagedShell(`/admin/stores/${badId}/overview`)

      expect(screen.getByRole('complementary', { name: 'Admin navigation' })).toBeTruthy()
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toMatch(/valid store/i)
      expect(within(alert).getByRole('link', { name: 'Back to all stores' }).getAttribute('href')).toBe(
        '/admin/vendors',
      )
      expect(readContext).not.toHaveBeenCalled()
      expect(useAuthStore.getState().user?.role).toBe('admin')
      expect(useAuthStore.getState().token).toBe('admin-token')
    },
  )

  it.each([
    [403, 'forbidden', /permission/i],
    [404, 'not_found', /not find|not found/i],
  ] as const)(
    'shows an inline %i error with Back to all stores inside admin chrome without clearing session',
    async (status, kind, messagePattern) => {
      vi.spyOn(vendorOnboardingService, 'getVendorContext').mockRejectedValue(
        new ApiError('Rejected', status, null, '/v1/vendors/999999/context', kind),
      )

      renderManagedShell('/admin/stores/999999/overview')

      const alert = await screen.findByRole('alert')
      expect(screen.getByRole('complementary', { name: 'Admin navigation' })).toBeTruthy()
      expect(alert.textContent).toMatch(messagePattern)
      expect(within(alert).getByRole('link', { name: 'Back to all stores' }).getAttribute('href')).toBe(
        '/admin/vendors',
      )
      // Final answers are not retryable: no Try again, only the way back.
      expect(within(alert).queryByRole('button', { name: 'Try again' })).toBeNull()
      expect(useAuthStore.getState().user?.role).toBe('admin')
      expect(useAuthStore.getState().token).toBe('admin-token')
    },
  )

  it('offers Try again on a transient load failure and recovers inside the managed store', async () => {
    const readContext = vi.spyOn(vendorOnboardingService, 'getVendorContext')
      .mockRejectedValueOnce(new ApiError('Server unavailable', 500, null, '/v1/vendors/9001/context', 'server'))
      .mockResolvedValueOnce(storeContext())

    renderManagedShell('/admin/stores/9001/overview')

    const alert = await screen.findByRole('alert')
    // A retryable failure is the shared LoadError carrying the way back as its extra action.
    expect(alert.textContent).toContain('Server unavailable')
    expect(within(alert).getByRole('link', { name: 'Back to all stores' })).toBeTruthy()
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))

    expect(await screen.findByText('Overview surface')).toBeTruthy()
    await waitFor(() => expect(readContext).toHaveBeenCalledTimes(2))
  })
})
