// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { invalidateMeasurementCatalog } from '@/modules/vendor/lib/measurement-catalog-cache'
import { invalidateOnboardingResources } from '@/modules/vendor/lib/onboarding-resource-cache'
import { loadVendorAccountContext } from '@/modules/vendor/lib/onboarding-server-state'
import { invalidateVendorContext, loadVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import {
  clearVendorHeaderHint,
  rememberVendorHeaderHint,
  useVendorHeaderHintStore,
} from '@/modules/vendor/store/vendor-header-hint-store'
import {
  authService,
  configureApiClient,
  mapVendorContext,
  vendorOnboardingService,
  type VendorContext,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { User } from '@/shared/types'
import { MarketingHeader } from './MarketingHeader'

const VENDOR_ID = 'test-vendor'

function invalidateAll() {
  invalidateOnboardingResources()
  invalidateVendorContext()
  invalidateMeasurementCatalog()
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => { resolve = res })
  return { promise, resolve }
}

/** A read that never answers, which is what a slow backend looks like from the header. */
const neverSettles = () => new Promise<never>(() => {})

function vendorContext(
  vendorStatus: string,
  approvalStatus: string,
  nextStep: number,
  storeIdentifier: string | null = 'sk-organic-store',
): VendorContext {
  return mapVendorContext({
    data: {
      vendor_id: VENDOR_ID,
      vendor_status: vendorStatus,
      approval_status: approvalStatus,
      store_identifier: storeIdentifier,
      onboarding: { status: nextStep === 11 ? 'COMPLETED' : 'IN_PROGRESS', next_step: nextStep },
    },
  })
}

const APPROVED = vendorContext('ACTIVE', 'APPROVED', 11)
const SETTING_UP = vendorContext('SETTING_UP', 'PENDING', 5, null)

/** The wizard's resume reads other than the context, held open. */
function holdSetupReads() {
  vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockReturnValue(neverSettles())
  vi.spyOn(vendorOnboardingService, 'getBusinessTypes').mockReturnValue(neverSettles())
  vi.spyOn(vendorOnboardingService, 'getVendorCategories').mockReturnValue(neverSettles())
  vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockReturnValue(neverSettles())
  vi.spyOn(vendorOnboardingService, 'getVendorSkus').mockReturnValue(neverSettles())
  vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockReturnValue(neverSettles())
  vi.spyOn(vendorOnboardingService, 'getMeasurements').mockReturnValue(neverSettles())
}

/** The same reads, answered with an empty account. */
function answerSetupReads() {
  vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockResolvedValue({
    businessName: 'Green Bowl Grocers', businessType: null, businessTypeId: null, contactNumber: '',
  })
  vi.spyOn(vendorOnboardingService, 'getBusinessTypes').mockResolvedValue({
    items: [], pageNumber: 0, pageSize: 100, totalElements: 0, totalPages: 0, lastPage: true,
  })
  vi.spyOn(vendorOnboardingService, 'getVendorCategories').mockResolvedValue([])
  vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockResolvedValue([])
  vi.spyOn(vendorOnboardingService, 'getVendorSkus').mockResolvedValue([])
  vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockResolvedValue(null)
  vi.spyOn(vendorOnboardingService, 'getMeasurements').mockResolvedValue([])
}

const ACTIONS = ['Sign in', 'Open store', 'Continue setup', 'Check status', 'Store', 'Dashboard', 'Sign out']

/**
 * The header's right-hand actions, in order. Each one is in the DOM twice, once for the bar and
 * once for the mobile menu, and a button inside a link matches both elements; CSS hides the
 * extras in a browser, but jsdom applies none.
 */
function shownActions(): string[] {
  const labels = [...screen.getByRole('banner').querySelectorAll('a, button')]
    .map((element) => element.textContent?.trim() ?? '')
    .filter((label) => ACTIONS.includes(label))
  return [...new Set(labels)]
}

function renderHeader(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MarketingHeader />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.stubEnv('VITE_USE_API', 'true')
  configureApiClient({ useApi: true })
  invalidateAll()
  // Every accepted read writes the remembered hint, which would otherwise carry one test's
  // account into the next test's first paint.
  clearVendorHeaderHint()
  useAuthStore.getState().applySession({
    token: 'test-token',
    refreshToken: null,
    user: {
      id: 'test-user', name: 'Test Vendor', email: 'vendor@example.test',
      role: 'vendor', roles: ['vendor'],
      vendors: [{ vendorId: VENDOR_ID, name: 'Green Bowl Grocers' }], vendorId: VENDOR_ID,
    },
  })
})

afterEach(() => {
  cleanup()
  invalidateAll()
  clearVendorHeaderHint()
  useAuthStore.getState().clearSession()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('MarketingHeader for a signed-in vendor', () => {
  it('opens landing sections from the market page instead of staying on /stores', () => {
    renderHeader('/stores')

    for (const [name, href] of [
      ['About Us', '/#about'],
      ['Features', '/#features'],
      ['Pricing', '/#pricing'],
    ] as const) {
      const links = screen.getAllByRole('link', { name })
      expect(links.length).toBeGreaterThan(0)
      for (const link of links) expect(link.getAttribute('href')).toBe(href)
    }
  })

  it('keeps landing sections on the home page', () => {
    renderHeader('/')

    expect(screen.getAllByRole('link', { name: 'Pricing' })[0].getAttribute('href')).toBe('#pricing')
  })

  it('keeps Neighbourhood Market highlighted on the market page', () => {
    renderHeader('/stores')

    const links = screen.getAllByRole('link', { name: 'Neighbourhood Market' })
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      expect(link.getAttribute('aria-current')).toBe('page')
      expect(link.className).toContain('text-emerald-700')
    }
  })

  // The account menu offers Dashboard meanwhile, so the vendor still has a way in.
  it('offers no action before the account has loaded', () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(neverSettles())
    holdSetupReads()

    renderHeader()

    expect(shownActions()).toEqual([])
  })

  // The setup reads are held open for good. A header that waited for them, as the wizard does,
  // would never get past its first paint.
  it.each([
    ['an approved store', APPROVED, ['Dashboard']],
    ['a submitted store awaiting approval', vendorContext('ACTIVE', 'PENDING', 11), ['Check status']],
    ['unfinished setup', SETTING_UP, ['Continue setup']],
  ] as const)('settles on %s once the vendor context lands, without the setup reads', async (_name, context, expected) => {
    const read = deferred<VendorContext>()
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(read.promise)
    holdSetupReads()
    renderHeader()

    read.resolve(context)

    await waitFor(() => expect(shownActions()).toEqual(expected))
  })

  it('opens an action in a new tab, leaving the landing page in place', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(APPROVED)
    holdSetupReads()
    renderHeader()

    await waitFor(() => expect(shownActions()).toEqual(['Dashboard']))
    const dashboard = screen.getAllByRole('link', { name: 'Dashboard' })[0]
    expect(dashboard.getAttribute('href')).toBe('/vendor')
    expect(dashboard.getAttribute('target')).toBe('_blank')
  })

  it('starts no read once the header is gone', async () => {
    const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(neverSettles())
    holdSetupReads()
    const { unmount } = renderHeader()

    unmount()
    // The header requested this module first, so its continuation has run by the time this resolves.
    await import('@/modules/vendor/lib/onboarding-server-state')

    expect(getContext).not.toHaveBeenCalled()
  })

  describe('when an earlier read already holds the account', () => {
    it.each([
      ['sign-in', () => loadVendorAccountContext(VENDOR_ID)],
      ['the dashboard', () => loadVendorContext(VENDOR_ID, (id) => vendorOnboardingService.getVendorContext(id))],
    ] as const)('paints the answer on the first frame, with nothing to correct, after %s', async (_name, read) => {
      vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(SETTING_UP)
      answerSetupReads()
      await read()

      renderHeader()

      expect(shownActions()).toEqual(['Continue setup'])
    })
  })

  describe('on /onboarding', () => {
    it('reads the vendor context alone, never the wizard’s setup reads', async () => {
      const read = deferred<VendorContext>()
      const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(read.promise)
      holdSetupReads()
      renderHeader('/onboarding')

      // The header requested this module first, so its read has been issued by the time this resolves.
      await import('@/modules/vendor/lib/onboarding-server-state')
      read.resolve(APPROVED)

      await waitFor(() => expect(shownActions()).toEqual(['Dashboard']))
      expect(getContext).toHaveBeenCalledTimes(1)
      for (const setupRead of [
        'getVendorProfile', 'getVendorCategories', 'getVendorProducts', 'getVendorSkus',
        'getCheckoutOptions', 'getBusinessTypes', 'getMeasurements',
      ] as const) {
        expect(vendorOnboardingService[setupRead]).not.toHaveBeenCalled()
      }
    })

    it('joins the wizard’s context request rather than asking for the context a second time', async () => {
      const read = deferred<VendorContext>()
      const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(read.promise)
      answerSetupReads()
      // The wizard starts its own read as it mounts, so it is already in flight.
      void loadVendorContext(VENDOR_ID, (id) => vendorOnboardingService.getVendorContext(id))
      renderHeader('/onboarding')

      // The header requested this module first, so its read has been issued by the time this
      // resolves. Checked while the wizard's read is still in flight: once it has settled, a
      // second reader would be served from the cache and the duplicate would go unseen.
      await import('@/modules/vendor/lib/onboarding-server-state')
      expect(getContext).toHaveBeenCalledTimes(1)

      read.resolve(APPROVED)

      await waitFor(() => expect(shownActions()).toEqual(['Dashboard']))
      expect(getContext).toHaveBeenCalledTimes(1)
    })

    it('stays empty while the read is in flight, as the wizard owns the page', () => {
      vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(neverSettles())
      holdSetupReads()

      renderHeader('/onboarding')

      expect(shownActions()).toEqual([])
    })
  })

  // TEMP(vendor-header-hint): the remembered account state paints the first frame until the
  // live read lands, and the live read still wins once it does.
  describe('with a remembered account state', () => {
    it.each([
      ['an approved store', APPROVED, ['Dashboard']],
      ['a submitted store awaiting approval', vendorContext('ACTIVE', 'PENDING', 11), ['Check status']],
      ['unfinished setup', SETTING_UP, ['Continue setup']],
    ] as const)('paints %s on the first frame while the read is pending', (_name, context, expected) => {
      rememberVendorHeaderHint(context)
      vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(neverSettles())
      holdSetupReads()

      renderHeader()

      expect(shownActions()).toEqual(expected)
    })

    it('corrects itself when the live read disagrees', async () => {
      rememberVendorHeaderHint(APPROVED)
      const read = deferred<VendorContext>()
      vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(read.promise)
      holdSetupReads()
      renderHeader()
      expect(shownActions()).toEqual(['Dashboard'])

      read.resolve(SETTING_UP)

      await waitFor(() => expect(shownActions()).toEqual(['Continue setup']))
    })

    it('keeps the remembered actions when the live read fails', async () => {
      rememberVendorHeaderHint(APPROVED)
      const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockRejectedValue(new Error('offline'))
      holdSetupReads()

      renderHeader()

      await waitFor(() => expect(getContext).toHaveBeenCalled())
      // Lets the rejection reach the header and its state update render.
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
      expect(shownActions()).toEqual(['Dashboard'])
    })

    it('ignores a state remembered for another vendor', () => {
      rememberVendorHeaderHint({ ...APPROVED, vendorId: 'another-vendor' })
      vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(neverSettles())
      holdSetupReads()

      renderHeader()

      expect(shownActions()).toEqual([])
    })

    it('paints the remembered actions on /onboarding and stays there', () => {
      rememberVendorHeaderHint(APPROVED)
      vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(neverSettles())
      holdSetupReads()
      const seen: string[] = []
      function LocationProbe() {
        seen.push(useLocation().pathname)
        return null
      }

      render(
        <MemoryRouter initialEntries={['/onboarding']}>
          <MarketingHeader />
          <LocationProbe />
        </MemoryRouter>,
      )

      expect(shownActions()).toEqual(['Dashboard'])
      expect(new Set(seen)).toEqual(new Set(['/onboarding']))
    })
  })

  it('falls back to Continue setup when the read fails and nothing is remembered', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockRejectedValue(new Error('offline'))
    holdSetupReads()

    renderHeader()

    await waitFor(() => expect(shownActions()).toEqual(['Continue setup']))
  })
})

describe('MarketingHeader account menu', () => {
  /** Radix opens the menu on a key press; jsdom has no pointer events for its trigger. */
  function openAccountMenu() {
    fireEvent.keyDown(screen.getByRole('button', { name: 'Account' }), { key: 'Enter' })
    return screen.getByRole('menu')
  }

  it('is labelled with the vendor’s store name and offers Dashboard and Sign out', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(neverSettles())
    holdSetupReads()
    const signOut = vi.spyOn(authService, 'signOut').mockResolvedValue()
    renderHeader()

    const menu = openAccountMenu()

    expect(menu.textContent).toContain('Green Bowl Grocers')
    expect(screen.queryAllByText(/Welcome/)).toHaveLength(0)
    expect(screen.getByRole('menuitem', { name: 'Dashboard' }).getAttribute('href')).toBe('/vendor')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    await waitFor(() => expect(useAuthStore.getState().user).toBeNull())
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('offers Sign out to a vendor whose store is submitted, which the actions do not', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(APPROVED)
    holdSetupReads()
    renderHeader()
    await waitFor(() => expect(shownActions()).toEqual(['Dashboard']))

    openAccountMenu()

    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeTruthy()
  })

  // Dashboard has taken the bar, so the menu offers the storefront instead of repeating it.
  it('offers a live store’s vendor their Store, in a new tab, in place of Dashboard', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(APPROVED)
    holdSetupReads()
    renderHeader()
    await waitFor(() => expect(shownActions()).toEqual(['Dashboard']))

    openAccountMenu()

    const store = screen.getByRole('menuitem', { name: 'Store' })
    expect(store.getAttribute('href')).toBe('/stores/sk-organic-store')
    expect(store.getAttribute('target')).toBe('_blank')
    expect(screen.queryByRole('menuitem', { name: 'Dashboard' })).toBeNull()
  })

  it('is absent when signed out', () => {
    useAuthStore.getState().clearSession()

    renderHeader()

    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull()
    expect(shownActions()).toEqual(['Sign in', 'Open store'])
  })

  it('sits beside Open store alone for a signed-in customer, with no vendor Sign in', () => {
    useAuthStore.getState().applySession({
      token: 'test-token',
      refreshToken: null,
      user: {
        id: 'test-customer', name: 'Test Customer', email: 'customer@example.test',
        role: 'customer', roles: ['customer'], vendors: [],
      },
    })

    renderHeader()

    expect(screen.getByRole('button', { name: 'Account' })).toBeTruthy()
    expect(shownActions()).toEqual(['Open store'])
  })

  it.each([
    ['an administrator', { roles: ['admin'], vendors: [] }],
    [
      'an administrator whose phone also owns a store',
      { roles: ['vendor', 'admin'], vendors: [{ vendorId: VENDOR_ID, name: 'Green Bowl Grocers' }], vendorId: VENDOR_ID },
    ],
  ] satisfies [string, Partial<User>][])('gives %s the admin dashboard once, with no vendor read', async (_name, account) => {
    const read = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(APPROVED)
    // A hint left by an earlier vendor session on this browser.
    rememberVendorHeaderHint(APPROVED)
    const hint = useVendorHeaderHintStore.getState().hint
    useAuthStore.getState().applySession({
      token: 'test-token',
      refreshToken: null,
      user: {
        id: 'test-admin', name: 'Test Admin', email: 'admin@example.test', role: 'admin', ...account,
      },
    })

    renderHeader()
    await import('@/modules/vendor/lib/onboarding-server-state')

    expect(shownActions()).toEqual(['Dashboard'])
    // One link in the desktop bar, one in the mobile menu.
    const links = screen.getAllByRole('link', { name: 'Dashboard' })
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/admin', '/admin'])
    expect(document.querySelector('#marketing-header-menu')?.contains(links[1])).toBe(true)

    const menu = openAccountMenu()
    expect(menu.textContent).toContain('Test Admin')
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Sign out'])
    expect(read).not.toHaveBeenCalled()
    expect(useVendorHeaderHintStore.getState().hint).toBe(hint)
  })

  // The other role on the same phone is not entered until its login screen is used.
  it('treats a customer session on a vendor’s phone as a customer, without reading the account', async () => {
    const read = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(APPROVED)
    useAuthStore.getState().applySession({
      token: 'test-token',
      refreshToken: null,
      user: {
        id: 'test-user', name: 'Test Vendor', email: 'vendor@example.test',
        role: 'customer', roles: ['customer', 'vendor'],
        vendors: [{ vendorId: VENDOR_ID, name: 'Green Bowl Grocers' }], vendorId: VENDOR_ID,
      },
    })

    renderHeader()
    await import('@/modules/vendor/lib/onboarding-server-state')

    expect(shownActions()).toEqual(['Open store'])
    expect(read).not.toHaveBeenCalled()
  })
})
