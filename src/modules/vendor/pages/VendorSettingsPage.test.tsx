// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { VendorAccountContext, type VendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { readLiveBilling, resetLiveBilling, resetLiveBillingPlansForTests } from '@/modules/vendor/store/live-billing'
import type { StoreState, VendorStoreProfile } from '@/modules/vendor/types/dashboard'
import { apiErrorFromResponse, liveBillingService, vendorImagesService, vendorService } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { VendorSettingsPage } from './VendorSettingsPage'

beforeEach(() => {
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
  // The plan name comes from the shared billing read; it never answers here.
  vi.spyOn(liveBillingService, 'readSubscription').mockReturnValue(new Promise(() => {}))
  vi.spyOn(liveBillingService, 'listPaidPlans').mockReturnValue(new Promise(() => {}))
  vi.spyOn(vendorImagesService, 'getImage').mockResolvedValue(null)
  vi.spyOn(vendorImagesService, 'uploadImage').mockRejectedValue(new Error('Unexpected upload'))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useAuthStore.getState().clearSession()
  resetLiveBilling()
  resetLiveBillingPlansForTests()
})

const account = {
  vendorId: 'vendor-1',
  mode: 'vendor',
  basePath: '/vendor',
  storeState: 'OPEN',
  plan: { code: 'FREE', name: 'Free' },
  context: { businessName: null },
} as unknown as VendorAccount

const profile: VendorStoreProfile = {
  vendorId: 'vendor-1',
  businessName: 'Test Store',
  description: null,
  businessType: 'Groceries',
  ownerName: 'Test Vendor',
  contactPerson: null,
  contactNumber: '9000000001',
  email: null,
  address: null,
  bannerImage: null,
  storeIdentifier: null,
}

function renderPage(value: VendorAccount = account) {
  return render(
    <MemoryRouter>
      <VendorAccountContext.Provider value={value}>
        <VendorSettingsPage />
      </VendorAccountContext.Provider>
    </MemoryRouter>,
  )
}

function fileOfSize(name: string, type: string, size: number) {
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function settle() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('VendorSettingsPage', () => {
  it('shows the vendor fallback copy when the failure carries no message', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockRejectedValueOnce('boom')

    renderPage()
    await settle()

    expect(screen.getByRole('alert').textContent).toContain('Could not load your store details')
  })

  it('shows a loading status for the details and keeps sign-out available', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockReturnValue(new Promise(() => {}))

    renderPage()
    await settle()

    expect(screen.getByRole('status', { name: 'Loading your details' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()
  })

  it('shows a failed read with Try again, which reads the details again', async () => {
    const getStoreProfile = vi.spyOn(vendorService, 'getStoreProfile')
      .mockRejectedValueOnce(new Error('Store read failed'))
      .mockResolvedValue(profile)

    renderPage()
    await settle()

    expect(screen.getByRole('alert').textContent).toContain('Store read failed')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await settle()

    expect(getStoreProfile).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Test Store')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()
  })

  it('shows an inline status, not text, while the plan name is read', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(profile)

    renderPage()
    await settle()

    expect(screen.getByText('Test Store')).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Loading plan name' })).toBeTruthy()
    expect(screen.queryByText('Loading…')).toBeNull()
  })

  it('offers Edit setup, never Edit store setup, to a vendor', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(profile)
    renderPage()
    await settle()
    expect(screen.getByRole('link', { name: 'Edit setup' }).getAttribute('href')).toBe('/onboarding')
    expect(screen.queryByRole('link', { name: 'Edit store setup' })).toBeNull()
  })

  it('shows the store name from the vendor record', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue({ ...profile, businessName: 'Saved Store' })

    renderPage({ ...account, context: { businessName: 'Context Store' } } as unknown as VendorAccount)
    await settle()

    expect(screen.getByText('Saved Store')).toBeTruthy()
    expect(screen.queryByText('Context Store')).toBeNull()
  })

  it('loads store logo and home banner, supports upload and replace, and omits remove controls', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(profile)
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) =>
      kind === 'banner' ? 'https://images.example.test/old-banner.jpg' : null,
    )
    const upload = vi.mocked(vendorImagesService.uploadImage)
      .mockResolvedValueOnce('https://images.example.test/new-logo.png')
      .mockResolvedValueOnce('https://images.example.test/new-banner.webp')

    renderPage()
    await settle()

    const logoCard = screen.getByRole('region', { name: 'Store logo' })
    const bannerCard = screen.getByRole('region', { name: 'Home banner' })

    // Logo starts empty; banner shows existing preview.
    expect(within(logoCard).getByRole('button', { name: 'Upload logo' })).toBeTruthy()
    expect(within(logoCard).queryByRole('img')).toBeNull()
    expect(within(bannerCard).getByRole('button', { name: 'Replace banner' })).toBeTruthy()
    expect(within(bannerCard).getByRole('img', { name: 'Home banner' }).getAttribute('src'))
      .toBe('https://images.example.test/old-banner.jpg')

    // No remove/clear actions and store profile fields remain read-only.
    expect(screen.queryByRole('button', { name: /remove|delete|clear/i })).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()

    // Upload logo
    const logoFile = new File(['logo'], 'logo.png', { type: 'image/png' })
    fireEvent.change(within(logoCard).getByLabelText('Choose store logo image'), {
      target: { files: [logoFile] },
    })
    await waitFor(() => {
      expect(within(logoCard).getByRole('img', { name: 'Store logo' }).getAttribute('src'))
        .toBe('https://images.example.test/new-logo.png')
    })
    expect(upload).toHaveBeenCalledWith('vendor-1', 'logo', logoFile, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(within(logoCard).getByRole('status').textContent).toContain('Store logo updated')
    expect(within(logoCard).getByRole('button', { name: 'Replace logo' })).toBeTruthy()

    // Replace banner
    const bannerFile = new File(['banner'], 'banner.webp', { type: 'image/webp' })
    fireEvent.change(within(bannerCard).getByLabelText('Choose home banner image'), {
      target: { files: [bannerFile] },
    })
    await waitFor(() => {
      expect(within(bannerCard).getByRole('img', { name: 'Home banner' }).getAttribute('src'))
        .toBe('https://images.example.test/new-banner.webp')
    })
    expect(upload).toHaveBeenCalledWith('vendor-1', 'banner', bannerFile, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(within(bannerCard).getByRole('status').textContent).toContain('Home banner updated')
    expect(screen.queryByRole('button', { name: /remove|delete|clear/i })).toBeNull()
  })

  it('rejects unsupported formats and oversized files before uploading and keeps existing previews', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(profile)
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) =>
      kind === 'logo'
        ? 'https://images.example.test/saved-logo.png'
        : 'https://images.example.test/saved-banner.jpg',
    )

    renderPage()
    await settle()

    const logoCard = screen.getByRole('region', { name: 'Store logo' })
    const bannerCard = screen.getByRole('region', { name: 'Home banner' })

    // Unsupported format on logo
    fireEvent.change(within(logoCard).getByLabelText('Choose store logo image'), {
      target: { files: [new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })] },
    })
    expect(within(logoCard).getByRole('alert').textContent).toContain('JPEG, PNG, WebP or GIF')
    expect(within(logoCard).getByRole('img', { name: 'Store logo' }).getAttribute('src'))
      .toBe('https://images.example.test/saved-logo.png')

    // Oversized logo (> 1 MB)
    fireEvent.change(within(logoCard).getByLabelText('Choose store logo image'), {
      target: { files: [fileOfSize('big-logo.png', 'image/png', 1024 * 1024 + 1)] },
    })
    expect(within(logoCard).getByRole('alert').textContent).toContain('1 MB or smaller')
    expect(within(logoCard).getByRole('img', { name: 'Store logo' }).getAttribute('src'))
      .toBe('https://images.example.test/saved-logo.png')

    // Oversized banner (> 5 MB)
    fireEvent.change(within(bannerCard).getByLabelText('Choose home banner image'), {
      target: { files: [fileOfSize('big-banner.jpg', 'image/jpeg', 5 * 1024 * 1024 + 1)] },
    })
    expect(within(bannerCard).getByRole('alert').textContent).toContain('5 MB or smaller')
    expect(within(bannerCard).getByRole('img', { name: 'Home banner' }).getAttribute('src'))
      .toBe('https://images.example.test/saved-banner.jpg')

    expect(vendorImagesService.uploadImage).not.toHaveBeenCalled()
  })

  it('preserves the previous image and shows the error message when upload fails', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(profile)
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) =>
      kind === 'logo' ? 'https://images.example.test/saved-logo.png' : null,
    )
    vi.mocked(vendorImagesService.uploadImage).mockRejectedValueOnce(
      apiErrorFromResponse(500, { success: false, user_message: 'Storage temporarily unavailable' }),
    )

    renderPage()
    await settle()

    const logoCard = screen.getByRole('region', { name: 'Store logo' })
    fireEvent.change(within(logoCard).getByLabelText('Choose store logo image'), {
      target: { files: [new File(['png'], 'replacement.png', { type: 'image/png' })] },
    })

    await waitFor(() => {
      expect(within(logoCard).getByRole('alert').textContent).toContain('Storage temporarily unavailable')
    })
    expect(within(logoCard).getByRole('img', { name: 'Store logo' }).getAttribute('src'))
      .toBe('https://images.example.test/saved-logo.png')
  })

  it('keeps logo and banner reads independent and retries a failed slot', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(profile)
    let logoAttempts = 0
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) => {
      if (kind === 'logo') {
        logoAttempts += 1
        if (logoAttempts === 1) throw new Error('Logo read failed')
        return 'https://images.example.test/recovered-logo.png'
      }
      return 'https://images.example.test/banner.png'
    })

    renderPage()
    await settle()

    const logoCard = screen.getByRole('region', { name: 'Store logo' })
    const bannerCard = screen.getByRole('region', { name: 'Home banner' })

    expect(within(logoCard).getByRole('alert').textContent).toContain('Could not load store logo')
    expect(within(bannerCard).getByRole('img', { name: 'Home banner' }).getAttribute('src'))
      .toBe('https://images.example.test/banner.png')

    fireEvent.click(within(logoCard).getByRole('button', { name: 'Retry logo' }))
    await waitFor(() => {
      expect(within(logoCard).getByRole('img', { name: 'Store logo' }).getAttribute('src'))
        .toBe('https://images.example.test/recovered-logo.png')
    })
    expect(within(logoCard).queryByRole('alert')).toBeNull()
  })

  it.each<StoreState>(['SETTING_UP', 'UNDER_REVIEW', 'OPEN', 'REJECTED', 'SUSPENDED'])(
    'shows logo and banner upload cards when storeState is %s',
    async (storeState) => {
      vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(profile)

      renderPage({ ...account, storeState } as unknown as VendorAccount)
      await settle()

      const logoCard = screen.getByRole('region', { name: 'Store logo' })
      const bannerCard = screen.getByRole('region', { name: 'Home banner' })
      expect(within(logoCard).getByRole('button', { name: 'Upload logo' })).toBeTruthy()
      expect(within(bannerCard).getByRole('button', { name: 'Upload banner' })).toBeTruthy()
    },
  )

  it('reads and uploads branding for the managed store vendorId in managed mode', async () => {
    useAuthStore.getState().applySession({
      token: 'admin-token',
      refreshToken: null,
      user: {
        id: 'admin-1',
        name: 'Platform Admin',
        email: 'admin@example.test',
        role: 'admin',
        roles: ['admin', 'vendor'],
        vendors: [{ vendorId: 'vendor-1' }],
        vendorId: 'vendor-1',
      },
    })
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue({ ...profile, vendorId: 'managed-42', businessName: 'Managed Shop' })
    vi.mocked(vendorImagesService.getImage).mockResolvedValue(null)
    const upload = vi.mocked(vendorImagesService.uploadImage).mockResolvedValueOnce('https://images.example.test/managed-logo.png')

    renderPage({
      ...account,
      vendorId: 'managed-42',
      mode: 'managed',
      basePath: '/admin/stores/managed-42',
      storeState: 'UNDER_REVIEW',
    } as unknown as VendorAccount)
    await settle()

    expect(vendorImagesService.getImage).toHaveBeenCalledWith('managed-42', 'logo', expect.any(Object))
    expect(vendorImagesService.getImage).toHaveBeenCalledWith('managed-42', 'banner', expect.any(Object))

    const logoCard = screen.getByRole('region', { name: 'Store logo' })
    const file = new File(['logo'], 'managed.png', { type: 'image/png' })
    fireEvent.change(within(logoCard).getByLabelText('Choose store logo image'), { target: { files: [file] } })

    await waitFor(() => {
      expect(within(logoCard).getByRole('img', { name: 'Store logo' }).getAttribute('src'))
        .toBe('https://images.example.test/managed-logo.png')
    })
    expect(upload).toHaveBeenCalledWith('managed-42', 'logo', file, expect.any(Object))
  })

  it('ignores stale image read and upload responses after switching stores', async () => {
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(profile)
    const firstLogoRead = deferred<string | null>()
    const firstBannerUpload = deferred<string>()
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (vendorId, kind) => {
      if (vendorId === 'vendor-1' && kind === 'logo') return firstLogoRead.promise
      if (vendorId === 'vendor-2' && kind === 'logo') return 'https://images.example.test/v2-logo.png'
      if (vendorId === 'vendor-2' && kind === 'banner') return 'https://images.example.test/v2-banner.png'
      return null
    })
    vi.mocked(vendorImagesService.uploadImage).mockReturnValueOnce(firstBannerUpload.promise)

    const { rerender } = renderPage(account)
    await settle()

    const bannerCard = screen.getByRole('region', { name: 'Home banner' })
    fireEvent.change(within(bannerCard).getByLabelText('Choose home banner image'), {
      target: { files: [new File(['b'], 'b.png', { type: 'image/png' })] },
    })

    // Switch to vendor-2 before vendor-1's read or upload finishes.
    rerender(
      <MemoryRouter>
        <VendorAccountContext.Provider value={{ ...account, vendorId: 'vendor-2' } as unknown as VendorAccount}>
          <VendorSettingsPage />
        </VendorAccountContext.Provider>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Store logo' }).getAttribute('src'))
        .toBe('https://images.example.test/v2-logo.png')
      expect(screen.getByRole('img', { name: 'Home banner' }).getAttribute('src'))
        .toBe('https://images.example.test/v2-banner.png')
    })

    await act(async () => {
      firstLogoRead.resolve('https://images.example.test/stale-v1-logo.png')
      firstBannerUpload.resolve('https://images.example.test/stale-v1-banner.png')
      await Promise.resolve()
    })

    expect(screen.getByRole('img', { name: 'Store logo' }).getAttribute('src'))
      .toBe('https://images.example.test/v2-logo.png')
    expect(screen.getByRole('img', { name: 'Home banner' }).getAttribute('src'))
      .toBe('https://images.example.test/v2-banner.png')
  })
})

describe('VendorSettingsPage in managed mode', () => {
  const managedAccount = {
    ...account,
    vendorId: 'managed-42',
    mode: 'managed',
    basePath: '/admin/stores/managed-42',
    storeState: 'OPEN',
  } as unknown as VendorAccount

  const managedProfile: VendorStoreProfile = {
    ...profile,
    vendorId: 'managed-42',
    businessName: 'Managed Spice House',
  }

  function signInAdminOnly() {
    useAuthStore.getState().applySession({
      token: 'admin-token',
      refreshToken: null,
      user: {
        id: 'admin-only-1',
        name: 'Platform Admin',
        email: 'admin@example.test',
        role: 'admin',
        roles: ['admin'],
        vendors: [],
        vendorId: undefined,
      },
    })
  }

  function signInDualRole() {
    useAuthStore.getState().applySession({
      token: 'dual-token',
      refreshToken: null,
      user: {
        id: 'dual-1',
        name: 'Dual Role User',
        email: 'dual@example.test',
        role: 'admin',
        roles: ['admin', 'vendor'],
        vendors: [{ vendorId: 'vendor-1' }],
        vendorId: 'vendor-1',
      },
    })
  }

  it('hides Edit setup, setup footnote, and Account/Sign out while keeping profile read-only', async () => {
    signInAdminOnly()
    const profileRead = deferred<VendorStoreProfile>()
    vi.spyOn(vendorService, 'getStoreProfile').mockReturnValueOnce(profileRead.promise)
    vi.mocked(liveBillingService.readSubscription).mockResolvedValueOnce({ kind: 'not-live' })

    renderPage(managedAccount)

    // Loading state: no Edit setup and no Account / Sign out
    expect(screen.queryByRole('button', { name: 'Edit setup' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Edit setup' })).toBeNull()
    expect(document.querySelector('a[href="/onboarding"]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    expect(screen.queryByText('Account')).toBeNull()

    await act(async () => {
      profileRead.resolve(managedProfile)
      await Promise.resolve()
      await Promise.resolve()
    })

    // Loaded state: read-only profile shown, branding shown, vendor-only chrome hidden
    expect(screen.getByText('Managed Spice House')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit setup' })).toBeNull()
    expect(document.querySelector('a[href="/onboarding"]')).toBeNull()
    expect(screen.queryByText(/Changes made in setup/i)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    expect(screen.queryByText('Account')).toBeNull()
    expect(screen.getByRole('region', { name: 'Store logo' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Home banner' })).toBeTruthy()
  })

  it.each<[StoreState, string]>([
    ['OPEN', 'store-details'],
    ['SETTING_UP', 'delivery'],
    ['UNDER_REVIEW', 'delivery'],
    ['REJECTED', 'delivery'],
    ['SUSPENDED', 'delivery'],
  ])('offers Edit store setup on a store that is %s, opening %s, while loading and once loaded', async (storeState, section) => {
    signInAdminOnly()
    const profileRead = deferred<VendorStoreProfile>()
    vi.spyOn(vendorService, 'getStoreProfile').mockReturnValueOnce(profileRead.promise)
    renderPage({ ...managedAccount, storeState })

    const target = () => screen.getByRole('link', { name: 'Edit store setup' }).getAttribute('href')
    expect(target()).toBe(`/admin/stores/managed-42/setup?section=${section}`)
    await act(async () => profileRead.resolve(managedProfile))
    expect(screen.getByText('Managed Spice House')).toBeTruthy()
    expect(target()).toBe(`/admin/stores/managed-42/setup?section=${section}`)
  })

  it('shows the managed fallback copy when loading the managed store profile fails without a message', async () => {
    signInAdminOnly()
    vi.spyOn(vendorService, 'getStoreProfile').mockRejectedValueOnce('boom')

    renderPage(managedAccount)
    await settle()

    expect(screen.getByRole('alert').textContent).toContain('Could not load store details')
  })

  it('keeps Account/Sign out hidden even when loading the managed store profile fails', async () => {
    signInAdminOnly()
    vi.spyOn(vendorService, 'getStoreProfile').mockRejectedValueOnce(new Error('Store read failed'))

    renderPage(managedAccount)
    await settle()

    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    expect(screen.queryByText('Account')).toBeNull()
  })

  it('reads and displays the managed store plan without requiring user.vendorId or listPaidPlans', async () => {
    signInAdminOnly()
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(managedProfile)
    const readSub = vi.mocked(liveBillingService.readSubscription).mockResolvedValueOnce({
      kind: 'subscription',
      subscription: { status: 'ACTIVE', plan_name: 'Shop Plan' },
    })
    const listPlans = vi.mocked(liveBillingService.listPaidPlans)

    renderPage(managedAccount)
    await settle()

    expect(readSub).toHaveBeenCalledWith('managed-42', expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(listPlans).not.toHaveBeenCalled()
    expect(screen.getByText('Shop Plan')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('degrades the read-only Plan row quietly to Not set on 403 with no error banner', async () => {
    signInAdminOnly()
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(managedProfile)
    vi.mocked(liveBillingService.readSubscription).mockRejectedValueOnce(
      apiErrorFromResponse(403, { success: false, message: 'Forbidden' }),
    )

    renderPage(managedAccount)
    await settle()

    const planTerm = screen.getByText('Plan')
    expect(planTerm.nextElementSibling?.textContent).toBe('Not set')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('degrades the read-only Plan row quietly to Not set when subscription is not-live or unavailable', async () => {
    signInAdminOnly()
    vi.spyOn(vendorService, 'getStoreProfile').mockResolvedValue(managedProfile)
    vi.mocked(liveBillingService.readSubscription).mockResolvedValueOnce({ kind: 'not-live' })

    renderPage(managedAccount)
    await settle()

    expect(screen.getByText('Plan').nextElementSibling?.textContent).toBe('Not set')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not clobber a dual-role admin+vendor own cached billing state when viewing a managed store', async () => {
    signInDualRole()
    const readSub = vi.mocked(liveBillingService.readSubscription)
    const listPlans = vi.mocked(liveBillingService.listPaidPlans)

    // Populate the dual-role user's own vendor billing cache for vendor-1.
    readSub.mockResolvedValueOnce({
      kind: 'subscription',
      subscription: {
        status: 'ACTIVE',
        plan_name: 'Owner Growth Plan',
        cancel_at_period_end: false,
        current_period_end: '2099-01-01T00:00:00Z',
      },
    })
    listPlans.mockResolvedValueOnce([
      { billing_cycle: 'MONTHLY', plan_code: 'SHOP_MONTHLY', plan_name: 'Owner Growth Plan', sale_price: 399 },
    ])
    await readLiveBilling('vendor-1')
    expect(readSub).toHaveBeenCalledTimes(1)
    expect(listPlans).toHaveBeenCalledTimes(1)

    // Open managed store Settings where subscription returns 403.
    vi.spyOn(vendorService, 'getStoreProfile').mockImplementation(async (vendorId) =>
      vendorId === 'managed-42' ? managedProfile : profile,
    )
    readSub.mockRejectedValueOnce(apiErrorFromResponse(403, { success: false, message: 'Forbidden' }))

    const { rerender } = renderPage(managedAccount)
    await settle()

    expect(screen.getByText('Managed Spice House')).toBeTruthy()
    expect(screen.getByText('Plan').nextElementSibling?.textContent).toBe('Not set')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(readSub).toHaveBeenCalledTimes(2)
    expect(readSub).toHaveBeenLastCalledWith('managed-42', expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(listPlans).toHaveBeenCalledTimes(1)

    // Returning to the dual-role user's own vendor Settings still reads their untouched cache with no extra fetch.
    readSub.mockRejectedValueOnce(new Error('Should not refetch untouched vendor cache'))
    rerender(
      <MemoryRouter>
        <VendorAccountContext.Provider value={account}>
          <VendorSettingsPage />
        </VendorAccountContext.Provider>
      </MemoryRouter>,
    )
    await settle()

    expect(screen.getByText('Test Store')).toBeTruthy()
    expect(screen.getByText('Plan').nextElementSibling?.textContent).toBe('Owner Growth Plan')
    expect(readSub).toHaveBeenCalledTimes(2)
  })

  it('aborts and ignores a stale managed plan response when switching managed stores', async () => {
    signInAdminOnly()
    vi.spyOn(vendorService, 'getStoreProfile').mockImplementation(async (vendorId) => ({
      ...managedProfile,
      vendorId: String(vendorId),
      businessName: String(vendorId) === 'managed-42' ? 'First Store' : 'Second Store',
    }))

    const firstSub = deferred<{ kind: 'subscription'; subscription: { plan_name: string } }>()
    const signals: AbortSignal[] = []
    vi.mocked(liveBillingService.readSubscription).mockImplementation((vendorId, config) => {
      if (config?.signal) signals.push(config.signal)
      if (vendorId === 'managed-42') return firstSub.promise
      return Promise.resolve({
        kind: 'subscription',
        subscription: { status: 'ACTIVE', plan_name: 'Second Plan' },
      })
    })

    const { rerender } = renderPage(managedAccount)
    await settle()
    expect(signals).toHaveLength(1)
    expect(signals[0].aborted).toBe(false)

    rerender(
      <MemoryRouter>
        <VendorAccountContext.Provider
          value={{
            ...managedAccount,
            vendorId: 'managed-99',
            basePath: '/admin/stores/managed-99',
          } as unknown as VendorAccount}
        >
          <VendorSettingsPage />
        </VendorAccountContext.Provider>
      </MemoryRouter>,
    )
    await settle()

    expect(signals[0].aborted).toBe(true)
    expect(screen.getByText('Second Plan')).toBeTruthy()

    await act(async () => {
      firstSub.resolve({ kind: 'subscription', subscription: { plan_name: 'Stale First Plan' } })
      await Promise.resolve()
    })

    expect(screen.getByText('Second Plan')).toBeTruthy()
    expect(screen.queryByText('Stale First Plan')).toBeNull()
  })
})
