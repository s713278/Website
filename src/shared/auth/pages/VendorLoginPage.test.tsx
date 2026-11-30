// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateMeasurementCatalog } from '@/modules/vendor/lib/measurement-catalog-cache'
import { invalidateOnboardingResources } from '@/modules/vendor/lib/onboarding-resource-cache'
import { invalidateVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import { resetLiveBillingPlansForTests } from '@/modules/vendor/store/live-billing'
import {
  authService,
  configureApiClient,
  liveBillingService,
  mapVendorContext,
  vendorOnboardingService,
  type OtpAuthSession,
  type VendorContext,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { User } from '@/shared/types'
import { VendorLoginPage } from './VendorLoginPage'

vi.mock('@/app/router/vendor-dashboard-chunks', () => ({ preloadVendorDashboard: vi.fn() }))

const VENDOR_ID = 'test-vendor'

const vendor: User = {
  id: 'test-user', name: 'Test Vendor', email: 'vendor@example.test',
  role: 'vendor', roles: ['vendor'],
  vendors: [{ vendorId: VENDOR_ID }], vendorId: VENDOR_ID,
}

const SUBMITTED: VendorContext = mapVendorContext({
  data: {
    vendor_id: VENDOR_ID,
    vendor_status: 'ACTIVE',
    approval_status: 'APPROVED',
    onboarding: { status: 'COMPLETED', next_step: 11 },
  },
})

const session: OtpAuthSession = {
  token: 'test-access-token',
  refreshToken: null,
  user: vendor,
  signInVendors: [{
    vendorId: VENDOR_ID,
    status: 'ACTIVE',
    onboarding: { status: 'COMPLETED', description: null, nextStep: 11 },
  }],
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => { resolve = res })
  return { promise, resolve }
}

const neverSettles = () => new Promise<never>(() => {})

function invalidateAll() {
  invalidateOnboardingResources()
  invalidateVendorContext()
  invalidateMeasurementCatalog()
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/vendor/login" element={<VendorLoginPage />} />
        <Route path="/vendor" element={<p>Dashboard</p>} />
        <Route path="/onboarding" element={<p>Setup</p>} />
        <Route path="/admin" element={<p>Admin dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.stubEnv('VITE_USE_API', 'true')
  configureApiClient({ useApi: true })
  invalidateAll()
  resetLiveBillingPlansForTests()
  vi.spyOn(liveBillingService, 'readSubscription').mockReturnValue(neverSettles())
  vi.spyOn(liveBillingService, 'listPaidPlans').mockReturnValue(neverSettles())
})

afterEach(() => {
  cleanup()
  useAuthStore.getState().clearSession()
  invalidateAll()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('VendorLoginPage', () => {
  it('marks Send OTP and Verify busy while their requests run, keeping their labels', async () => {
    const sent = deferred<never>()
    vi.spyOn(authService, 'requestOtp').mockReturnValue(sent.promise)
    vi.spyOn(authService, 'verifyOtp').mockReturnValue(neverSettles())

    renderAt('/vendor/login')
    fireEvent.change(screen.getByLabelText(/WhatsApp number/), { target: { value: '9000000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }))
    expect(screen.getByRole('button', { name: 'Sending OTP…' }).getAttribute('aria-busy')).toBe('true')

    await act(async () => sent.resolve({ success: true, status: 200, data: {} } as never))
    fireEvent.change(await screen.findByLabelText('4-digit OTP'), { target: { value: '1234' } })
    expect(screen.getByRole('button', { name: /Resend OTP/ }).hasAttribute('aria-busy')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Verify & continue' }))
    expect(screen.getByRole('button', { name: 'Verifying…' }).getAttribute('aria-busy')).toBe('true')
  })

  it('starts only the landing step’s reads for a sign-in headed into setup, without awaiting them', async () => {
    const context = deferred<VendorContext>()
    const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(context.promise)
    const getProfile = vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockReturnValue(neverSettles())
    const getCheckout = vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockReturnValue(neverSettles())
    const others = (['getBusinessTypes', 'getVendorCategories', 'getVendorProducts', 'getVendorSkus', 'getMeasurements'] as const)
      .map((name) => vi.spyOn(vendorOnboardingService, name).mockReturnValue(neverSettles()))
    vi.spyOn(authService, 'requestOtp').mockResolvedValue({ success: true, status: 200, data: {} } as never)
    vi.spyOn(authService, 'verifyOtp').mockResolvedValue({
      ...session,
      signInVendors: [{
        vendorId: VENDOR_ID,
        status: 'SETTING_UP',
        onboarding: { status: 'IN_PROGRESS', description: null, nextStep: 7 },
      }],
    })

    renderAt('/vendor/login')
    fireEvent.change(screen.getByLabelText(/WhatsApp number/), { target: { value: '9000000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }))
    fireEvent.change(await screen.findByLabelText('4-digit OTP'), { target: { value: '1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify & continue' }))

    expect(await screen.findByText('Setup')).toBeTruthy()
    await vi.waitFor(() => expect(getCheckout).toHaveBeenCalledTimes(1))
    expect(getContext).toHaveBeenCalledTimes(1)
    expect(getProfile).toHaveBeenCalledTimes(1)
    for (const read of others) expect(read).not.toHaveBeenCalled()
  })

  it('lands an in-page sign-in from the verify-otp snapshot while the context is still in flight', async () => {
    const context = deferred<VendorContext>()
    const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(context.promise)
    vi.spyOn(authService, 'requestOtp').mockResolvedValue({ success: true, status: 200, data: {} } as never)
    vi.spyOn(authService, 'verifyOtp').mockResolvedValue(session)

    renderAt('/vendor/login')
    fireEvent.change(screen.getByLabelText(/WhatsApp number/), { target: { value: '9000000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }))
    fireEvent.change(await screen.findByLabelText('4-digit OTP'), { target: { value: '1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify & continue' }))

    // Navigated before the context answered; that read starts in the background and is not awaited.
    expect(await screen.findByText('Dashboard')).toBeTruthy()
    await vi.waitFor(() => expect(getContext).toHaveBeenCalledTimes(1))
    await act(async () => context.resolve(SUBMITTED))
    expect(getContext).toHaveBeenCalledTimes(1)
  })

  it('still redirects a vendor already signed in on arrival from the context', async () => {
    const context = deferred<VendorContext>()
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(context.promise)
    act(() => useAuthStore.getState().applySession({ token: 'test-access-token', refreshToken: null, user: vendor }))

    renderAt('/vendor/login')
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy()
    expect(screen.queryByLabelText(/WhatsApp number/)).toBeNull()
    expect(screen.queryByText('Dashboard')).toBeNull()

    await act(async () => context.resolve(SUBMITTED))
    expect(await screen.findByText('Dashboard')).toBeTruthy()
  })

  it('lands a verified administrator in the admin dashboard, reading no vendor account', async () => {
    const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext')
    vi.spyOn(authService, 'requestOtp').mockResolvedValue({ success: true, status: 200, data: {} } as never)
    vi.spyOn(authService, 'verifyOtp').mockResolvedValue({
      ...session,
      user: { ...vendor, role: 'admin', roles: ['vendor', 'admin'] },
    })

    renderAt('/vendor/login')
    fireEvent.change(screen.getByLabelText(/WhatsApp number/), { target: { value: '9000000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }))
    fireEvent.change(await screen.findByLabelText('4-digit OTP'), { target: { value: '1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify & continue' }))

    expect(await screen.findByText('Admin dashboard')).toBeTruthy()
    expect(getContext).not.toHaveBeenCalled()
  })

  it('sends an administrator already signed in on arrival to the admin dashboard', async () => {
    act(() => useAuthStore.getState().applySession({
      token: 'test-access-token',
      refreshToken: null,
      user: { ...vendor, role: 'admin', roles: ['admin'] },
    }))

    renderAt('/vendor/login')

    expect(await screen.findByText('Admin dashboard')).toBeTruthy()
  })
})
