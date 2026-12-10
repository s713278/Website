// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { VendorAccountContext, type VendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { resetLiveBilling, resetLiveBillingPlansForTests } from '@/modules/vendor/store/live-billing'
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

    expect(screen.getByRole('alert').textContent).toContain('Something went wrong')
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
