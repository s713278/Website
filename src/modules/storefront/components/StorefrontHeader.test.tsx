// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom'
import { configureApiClient } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { User } from '@/shared/types'
import { StorefrontHeader } from './StorefrontHeader'

const CUSTOMER: User = {
  id: 'test-user', name: 'Test Customer', email: 'customer@example.test',
  role: 'customer', roles: ['customer'], vendors: [],
}

function setMode(live: boolean) {
  vi.stubEnv('VITE_USE_API', String(live))
  configureApiClient({ useApi: live })
}

function renderHeader() {
  return render(
    <MemoryRouter initialEntries={['/stores/test-store']}>
      <StorefrontHeader storeId="test-store" storeName="Green Bowl Grocers" cartCount={2} />
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  useAuthStore.getState().clearSession()
  vi.unstubAllEnvs()
})

describe('StorefrontHeader cart', () => {
  it('is hidden from a live guest, who cannot hold a cart, leaving Sign in as the way in', () => {
    setMode(true)
    renderHeader()

    expect(screen.queryByRole('link', { name: /^Cart/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login')
  })

  it('opens the shop cart for a live customer', () => {
    setMode(true)
    useAuthStore.getState().applySession({ token: 'test-token', refreshToken: null, user: CUSTOMER })
    renderHeader()

    expect(screen.getByRole('link', { name: 'Cart, 2 items' }).getAttribute('href')).toBe('/stores/test-store/cart')
  })

  it('opens the shop cart for a demo guest', () => {
    setMode(false)
    renderHeader()

    expect(screen.getByRole('link', { name: 'Cart, 2 items' }).getAttribute('href')).toBe('/stores/test-store/cart')
  })
})

/** The header's controls after the shop logo, left to right. */
function actionOrder() {
  return [...document.querySelectorAll('header a, header button')]
    .map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim())
    .filter((name) => name !== 'Go back' && name !== 'Green Bowl Grocers')
}

describe('StorefrontHeader actions', () => {
  it('runs Search, Sign in, Contact us for a live guest', () => {
    setMode(true)
    renderHeader()

    expect(actionOrder()).toEqual(['Search products', 'Sign in', 'Contact us'])
  })

  it('runs Search, Contact us, account, cart for a live customer', () => {
    setMode(true)
    useAuthStore.getState().applySession({ token: 'test-token', refreshToken: null, user: CUSTOMER })
    renderHeader()

    expect(actionOrder()).toEqual(['Search products', 'Contact us', 'Account', 'Cart, 2 items'])
  })

  it('keeps the cart last for a demo guest', () => {
    setMode(false)
    renderHeader()

    expect(actionOrder().at(-1)).toBe('Cart, 2 items')
  })

  it('leads from the shop home back to the store directory',async () => {
    setMode(false)
    const router = createMemoryRouter(
      [{ path: '*', element: <StorefrontHeader storeId="test-store" storeName="Green Bowl Grocers" /> }],
      { initialEntries: ['/stores/test-store'] },
    )
    render(<RouterProvider router={router} />)

    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/stores')
    })
    expect(router.state.historyAction).toBe('REPLACE')
    expect(screen.queryByRole('link', { name: 'Neighbourhood Market' })).toBeNull()
  })

  it('returns to the list already behind the shop, so the next back does not reopen it', async () => {
    setMode(false)
    const router = createMemoryRouter(
      [{ path: '*', element: <StorefrontHeader storeId="273" storeName="DXN" /> }],
      { initialEntries: ['/stores', '/stores/273'], initialIndex: 1 },
    )
    render(<RouterProvider router={router} />)

   fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/stores')
    })
    expect(router.state.historyAction).toBe('POP')
  })
})
