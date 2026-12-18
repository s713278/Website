// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authService, configureApiClient, isApiEnabled } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { User } from '@/shared/types'
import { ONBOARDING_DRAFT_STORAGE_KEY } from '../lib/onboarding-persistence'
import { useOnboardingStore } from '../store/onboarding-store'
import { VendorOnboardingPage } from './VendorOnboardingPage'
import { VendorOnboardingPreviewPage } from './VendorOnboardingPreviewPage'

const admin: User = {
  id: 'test-user', name: 'Test Admin', email: 'admin@example.test',
  role: 'admin', roles: ['vendor', 'admin'], vendors: [{ vendorId: '91' }], vendorId: '91',
}
const vendor: User = { ...admin, name: 'Test Vendor', role: 'vendor', roles: ['vendor'] }

function signIn(user: User) {
  useAuthStore.getState().applySession({ token: 'test-token', refreshToken: null, user })
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/onboarding" element={<VendorOnboardingPage />} />
        <Route path="/onboarding/preview/:draftSlug" element={<VendorOnboardingPreviewPage />} />
        <Route path="/admin" element={<p>Admin dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  // Demo mode: no account reads, so only the browser draft is in play.
  vi.stubEnv('VITE_USE_API', 'false')
  configureApiClient({ useApi: false })
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  localStorage.clear()
  useOnboardingStore.getState().abandonDraft()
  useOnboardingStore.setState({ persistenceInitialized: false })
  useAuthStore.getState().setHydrated(true)
})

afterEach(() => {
  cleanup()
  useOnboardingStore.getState().abandonDraft()
  useAuthStore.getState().clearSession()
  useAuthStore.getState().setHydrated(false)
  localStorage.clear()
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  configureApiClient({ useApi: isApiEnabled() })
})

describe('vendor setup for an administrator', () => {
  it.each(['/onboarding', '/onboarding/preview/test-store'])('sends %s to the admin dashboard without touching the browser draft', async (path) => {
    localStorage.setItem(ONBOARDING_DRAFT_STORAGE_KEY, 'someone else’s draft')
    signIn(admin)

    renderAt(path)

    expect(await screen.findByText('Admin dashboard')).toBeTruthy()
    expect(useOnboardingStore.getState().persistenceInitialized).toBe(false)
    expect(localStorage.getItem(ONBOARDING_DRAFT_STORAGE_KEY)).toBe('someone else’s draft')
  })

  it('waits for session restoration before redirecting', async () => {
    useAuthStore.getState().setHydrated(false)
    signIn(admin)

    renderAt('/onboarding')

    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy()
    expect(useOnboardingStore.getState().persistenceInitialized).toBe(false)
    act(() => useAuthStore.getState().setHydrated(true))
    expect(await screen.findByText('Admin dashboard')).toBeTruthy()
  })

  async function verifyInSetup(user: User) {
    vi.spyOn(authService, 'requestOtp').mockResolvedValue({ success: true, status: 200, data: {} } as never)
    vi.spyOn(authService, 'verifyOtp').mockResolvedValue({ token: 'test-token', refreshToken: null, user })
    renderAt('/onboarding')
    act(() => useOnboardingStore.getState().updateRuntime({ phone: '9000000000' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Send OTP' }))
    await vi.waitFor(() => expect(useOnboardingStore.getState().draft.currentStep).toBe(2))
    act(() => useOnboardingStore.getState().updateRuntime({ otpDigits: ['1', '2', '3', '4'] }))
    fireEvent.click(await screen.findByRole('button', { name: 'Verify & continue' }))
  }

  it('sends an OTP verified inside setup to the admin dashboard, leaving no draft behind', async () => {
    await verifyInSetup(admin)

    expect(await screen.findByText('Admin dashboard')).toBeTruthy()
    expect(localStorage.getItem(ONBOARDING_DRAFT_STORAGE_KEY)).toBeNull()
    expect(useAuthStore.getState().user?.role).toBe('admin')
  })

  it('still carries a vendor verified inside setup on to Step 3', async () => {
    await verifyInSetup(vendor)

    await vi.waitFor(() => expect(useOnboardingStore.getState().draft.currentStep).toBe(3))
    expect(useOnboardingStore.getState().draftOwnerId).toBe('91')
    expect(screen.queryByText('Admin dashboard')).toBeNull()
  })
})
