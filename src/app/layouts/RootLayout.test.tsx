// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { invalidateVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import { clearVendorHeaderHint } from '@/modules/vendor/store/vendor-header-hint-store'
import {
  authService,
  configureApiClient,
  mapVendorContext,
  vendorOnboardingService,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { User } from '@/shared/types'
import { RootLayout } from './index'

const CUSTOMER: User = {
  id: 'test-user', name: 'Test Customer', email: 'customer@example.test',
  role: 'customer', roles: ['customer'], vendors: [],
}

const VENDOR: User = {
  id: 'test-vendor-user', name: 'Vendor', email: 'vendor@example.test',
  role: 'vendor', roles: ['vendor'],
  vendors: [{ vendorId: 'test-vendor', name: 'Green Bowl Grocers' }], vendorId: 'test-vendor',
}

const APPROVED = mapVendorContext({
  data: {
    vendor_id: 'test-vendor',
    vendor_status: 'ACTIVE',
    approval_status: 'APPROVED',
    store_identifier: 'green-bowl',
    onboarding: { status: 'COMPLETED', next_step: 11 },
  },
})

function goLive() {
  vi.stubEnv('VITE_USE_API', 'true')
  configureApiClient({ useApi: true })
}

function signIn(user: User) {
  useAuthStore.getState().applySession({ token: 'test-token', refreshToken: null, user })
}

function renderLayout(path = '/stores') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<RootLayout />}>
          <Route path="/stores" element={<h1>Stores page</h1>} />
          <Route path="/orders" element={<h1>Orders page</h1>} />
          <Route path="/onboarding" element={<h1>Onboarding page</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

/** Radix opens the menu on a key press; jsdom has no pointer events for its trigger. */
function openAccountMenu() {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Account' }), { key: 'Enter' })
  return screen.getByRole('menu')
}

beforeEach(() => {
  vi.stubEnv('VITE_USE_API', 'false')
  configureApiClient({ useApi: false })
  vi.spyOn(authService, 'signOut').mockResolvedValue()
})

afterEach(() => {
  configureApiClient({ useApi: undefined })
  cleanup()
  invalidateVendorContext()
  clearVendorHeaderHint()
  useAuthStore.getState().clearSession()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('RootLayout mobile menu', () => {
  it('opens and closes from the menu button', () => {
    renderLayout()

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(screen.getByRole('button', { name: 'Close menu' }).getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }))
    expect(screen.getByRole('button', { name: 'Open menu' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('closes once a link in it takes the shopper to another page', () => {
    renderLayout()

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    // The bar and the menu each render the actions; the menu's copy is the last one.
    fireEvent.click(screen.getAllByRole('link', { name: 'Open store' }).at(-1)!)

    expect(screen.getByRole('heading', { name: 'Onboarding page' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open menu' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('lists the constructive action first', () => {
    renderLayout()

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const menuLinks = [...document.querySelectorAll('#general-header-menu a')].map((a) => a.textContent?.trim())

    expect(menuLinks).toEqual(['Open store', 'Sign in'])
  })

  it('is not offered to a signed-in customer, who has no action to put in it', () => {
    signIn(CUSTOMER)
    renderLayout()

    expect(screen.queryByRole('button', { name: 'Open menu' })).toBeNull()
  })
})

/** Each destination's links, by href, so a duplicate in the bar shows up as a second entry. */
function hrefsOf(name: string | RegExp) {
  return screen.queryAllByRole('link', { name }).map((link) => link.getAttribute('href'))
}

describe('RootLayout destinations', () => {
  it('leaves Neighbourhood Market to the marketing header', () => {
    renderLayout('/stores')

    expect(screen.queryByRole('link', { name: 'Neighbourhood Market' })).toBeNull()
  })

  it('offers a signed-out shopper customer Sign in and Open store, in place', () => {
    renderLayout()

    expect(new Set(hrefsOf('Sign in'))).toEqual(new Set(['/login']))
    expect(new Set(hrefsOf('Open store'))).toEqual(new Set(['/onboarding']))
    expect(screen.getAllByRole('link', { name: 'Open store' })[0].getAttribute('target')).toBeNull()
  })

  it('hides the cart from a live guest, who cannot hold one', () => {
    goLive()
    renderLayout()

    expect(screen.queryByRole('link', { name: /^Cart/ })).toBeNull()
    expect(new Set(hrefsOf('Sign in'))).toEqual(new Set(['/login']))
  })

  it('gives a customer Stores and the cart, and leaves My orders to the account menu', () => {
    signIn(CUSTOMER)
    renderLayout()

    expect(hrefsOf(/^Cart/)).toEqual(['/cart'])
    for (const gone of ['Home', 'Orders', 'Open store', 'Sign in']) expect(hrefsOf(gone)).toEqual([])
  })

  it('does not read the vendor account for a customer session on a vendor’s phone', async () => {
    goLive()
    const read = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(APPROVED)
    signIn({ ...VENDOR, role: 'customer', roles: ['customer', 'vendor'] })
    renderLayout()
    await import('@/modules/vendor/lib/onboarding-server-state')

    expect(hrefsOf(/^Cart/)).toEqual(['/cart'])
    expect(hrefsOf('Store')).toEqual([])
    expect(read).not.toHaveBeenCalled()
  })

  it('offers an unfinished vendor Continue setup, with Dashboard only in the account menu', () => {
    signIn(VENDOR)
    renderLayout()

    expect(new Set(hrefsOf('Continue setup'))).toEqual(new Set(['/onboarding']))
    for (const gone of ['Store setup', 'Dashboard', 'Home']) expect(hrefsOf(gone)).toEqual([])
    expect(hrefsOf(/^Cart/)).toEqual(['/cart'])
  })

  it('offers an approved vendor Dashboard in place, and their Store in a new tab from the account menu', async () => {
    goLive()
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(APPROVED)
    signIn(VENDOR)
    renderLayout()
    // The header requested this module first, so its read has been issued by the time this resolves.
    await import('@/modules/vendor/lib/onboarding-server-state')

    await waitFor(() => expect(new Set(hrefsOf('Dashboard'))).toEqual(new Set(['/vendor'])))
    expect(screen.getAllByRole('link', { name: 'Dashboard' })[0].getAttribute('target')).toBeNull()
    for (const gone of ['Store setup', 'Store', 'Continue setup']) expect(hrefsOf(gone)).toEqual([])
    expect(hrefsOf(/^Cart/)).toEqual(['/cart'])

    openAccountMenu()

    const store = screen.getByRole('menuitem', { name: 'Store' })
    expect(store.getAttribute('href')).toBe('/stores/green-bowl')
    expect(store.getAttribute('target')).toBe('_blank')
    expect(screen.queryByRole('menuitem', { name: 'Dashboard' })).toBeNull()
  })
})

describe('RootLayout header controls', () => {
  it('shows the cart as one icon with its count, and no account menu, when signed out', () => {
    renderLayout()

    const cart = screen.getByRole('link', { name: /^Cart/ })
    expect(cart.getAttribute('href')).toBe('/cart')
    // An icon, not the old text link.
    expect(cart.textContent).toBe('')
    expect(screen.getAllByRole('link', { name: /^Cart/ })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull()
  })

  it('gives a customer an account menu with their name, My orders and Sign out', async () => {
    signIn(CUSTOMER)
    renderLayout()
    expect(screen.queryAllByText(/Welcome/)).toHaveLength(0)

    const menu = openAccountMenu()

    expect(menu.textContent).toContain('Test Customer')
    expect(screen.getByRole('menuitem', { name: 'My orders' }).getAttribute('href')).toBe('/orders')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    await waitFor(() => expect(useAuthStore.getState().user).toBeNull())
  })

  it.each([
    ['an administrator', { roles: ['admin'], vendors: [] }],
    ['an administrator whose phone also owns a store', { roles: ['vendor', 'admin'], vendors: VENDOR.vendors, vendorId: VENDOR.vendorId }],
  ] satisfies [string, Partial<User>][])('leaves the bar empty for %s and offers Dashboard in the account menu', async (_name, account) => {
    goLive()
    const read = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(APPROVED)
    signIn({ id: 'test-admin', name: 'Test Admin', email: 'admin@example.test', role: 'admin', ...account })
    renderLayout()
    await import('@/modules/vendor/lib/onboarding-server-state')

    for (const gone of ['Dashboard', 'Open store', 'Sign in', 'Continue setup', 'Store']) expect(hrefsOf(gone)).toEqual([])
    expect(screen.queryByRole('button', { name: 'Open menu' })).toBeNull()

    const menu = openAccountMenu()

    expect(menu.textContent).toContain('Test Admin')
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Dashboard', 'Sign out'])
    expect(screen.getByRole('menuitem', { name: 'Dashboard' }).getAttribute('href')).toBe('/admin')
    expect(read).not.toHaveBeenCalled()
  })

  it('closes the open mobile menu when the account menu signs out', async () => {
    signIn(VENDOR)
    renderLayout()
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))

    openAccountMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))

    await waitFor(() => expect(useAuthStore.getState().user).toBeNull())
    expect(screen.getByRole('button', { name: 'Open menu' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('labels a vendor’s menu with the store name and offers Dashboard', () => {
    signIn(VENDOR)
    renderLayout()
    expect(screen.queryAllByText(/Welcome/)).toHaveLength(0)

    const menu = openAccountMenu()

    expect(menu.textContent).toContain('Green Bowl Grocers')
    expect(menu.textContent).not.toMatch(/\bVendor\b/)
    expect(screen.getByRole('menuitem', { name: 'Dashboard' }).getAttribute('href')).toBe('/vendor')
    expect(screen.queryByRole('menuitem', { name: 'My orders' })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeTruthy()
  })
})
