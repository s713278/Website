// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authService, configureApiClient, vendorOnboardingService } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { User } from '@/shared/types'
import { LoginPage } from './LoginPage'

const customer: User = {
  id: 'test-user', name: 'Test Customer', email: 'customer@example.test',
  role: 'customer', roles: ['customer'], vendors: [],
}

const admin: User = {
  ...customer, name: 'Test Admin', role: 'admin', roles: ['customer', 'vendor', 'admin'],
  vendors: [{ vendorId: 'test-vendor' }], vendorId: 'test-vendor',
}

function signIn(user: User) {
  act(() => useAuthStore.getState().applySession({ token: 'test-access-token', refreshToken: null, user }))
}

function renderLogin(from?: string) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/login', state: from ? { from } : null }]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/stores" element={<p>Store directory</p>} />
        <Route path="/stores/:storeId" element={<p>Shop</p>} />
        <Route path="/admin" element={<p>Admin dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

async function verifyAs(user: User) {
  vi.spyOn(authService, 'requestOtp').mockResolvedValue({ success: true, status: 200, data: {} } as never)
  vi.spyOn(authService, 'verifyOtp').mockResolvedValue({ token: 'test-access-token', refreshToken: null, user })
  fireEvent.change(screen.getByLabelText(/WhatsApp number/), { target: { value: '9000000000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }))
  fireEvent.change(await screen.findByLabelText('4-digit OTP'), { target: { value: '1234' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify & continue' }))
}

beforeEach(() => {
  vi.stubEnv('VITE_USE_API', 'true')
  configureApiClient({ useApi: true })
})

afterEach(() => {
  configureApiClient({ useApi: undefined })
  cleanup()
  useAuthStore.getState().clearSession()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('LoginPage', () => {
  it('sends an administrator already signed in to the admin dashboard, reading no vendor account', async () => {
    const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext')
      .mockRejectedValue(new Error('No vendor account read expected.'))
    signIn(admin)

    renderLogin()

    expect(await screen.findByText('Admin dashboard')).toBeTruthy()
    expect(getContext).not.toHaveBeenCalled()
  })

  it('lands a verified administrator in the admin dashboard', async () => {
    renderLogin()
    await verifyAs(admin)
    expect(await screen.findByText('Admin dashboard')).toBeTruthy()
  })

  it('returns a customer to the shop they signed in from', async () => {
    renderLogin('/stores/demo')
    await verifyAs(customer)
    expect(await screen.findByText('Shop')).toBeTruthy()
  })

  it('sends a customer already signed in to the store directory', async () => {
    signIn(customer)
    renderLogin()
    expect(await screen.findByText('Store directory')).toBeTruthy()
  })

  it('shows the form to a signed-out visitor', () => {
    renderLogin()
    expect(screen.getByLabelText(/WhatsApp number/)).toBeTruthy()
  })
})
