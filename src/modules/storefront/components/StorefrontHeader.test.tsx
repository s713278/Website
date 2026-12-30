// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom'
import { configureApiClient } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { User } from '@/shared/types'
import type { Store } from '@/modules/storefront/types'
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

/** Shows the navigation MemoryRouter applied. It does not build a Node request, which CI's Node rejects. */
function BackResult() {
  const location = useLocation()
  const action = useNavigationType()
  return <p data-testid="back-result">{`${action} ${location.pathname}`}</p>
}

function renderBack(entries: string[], index: number | undefined, storeId: string, storeName: string) {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={index} useTransitions={false}>
      <StorefrontHeader storeId={storeId} storeName={storeName} />
      <BackResult />
    </MemoryRouter>,
  )
}

afterEach(() => {
  configureApiClient({ useApi: undefined })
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

  it.each([
    ['vendor', { id: 'vendor-user', name: 'Test Vendor', email: 'vendor@example.test', role: 'vendor' as const, roles: ['vendor' as const], vendors: [] }],
    ['admin', { id: 'admin-user', name: 'Test Admin', email: 'admin@example.test', role: 'admin' as const, roles: ['admin' as const], vendors: [] }],
  ])('opens the shop cart for a live %s without sending them to customer login', (_label, user) => {
    setMode(true)
    useAuthStore.getState().applySession({ token: 'test-token', refreshToken: null, user })
    renderHeader()

    expect(screen.getByRole('link', { name: 'Cart, 2 items' }).getAttribute('href')).toBe('/stores/test-store/cart')
    expect(screen.getByRole('button', { name: 'Account' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull()
  })
})

describe('StorefrontHeader account menu', () => {
  it.each([
    ['customer', 'My orders', '/stores/test-store/orders'],
    ['admin', 'My orders', '/stores/test-store/orders'],
    ['vendor', 'Dashboard', '/vendor'],
  ] as const)('offers a %s %s', (role, label, href) => {
    setMode(true)
    useAuthStore.getState().applySession({
      token: 'test-token', refreshToken: null, user: { ...CUSTOMER, role, roles: [role] },
    })
    renderHeader()

    // Radix opens the menu on a key press; jsdom has no pointer events for its trigger.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Account' }), { key: 'Enter' })

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([label, 'Sign out'])
    expect(screen.getByRole('menuitem', { name: label }).getAttribute('href')).toBe(href)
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

  it('leads from the shop home back to the store directory', () => {
    setMode(false)
    renderBack(['/stores/test-store'], undefined, 'test-store', 'Green Bowl Grocers')

    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    expect(screen.getByTestId('back-result').textContent).toBe('REPLACE /stores')
    expect(screen.queryByRole('link', { name: 'Neighbourhood Market' })).toBeNull()
  })

  it('returns to the list already behind the shop, so the next back does not reopen it', () => {
    setMode(false)
    renderBack(['/stores', '/stores/273'], 1, '273', 'DXN')

    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    expect(screen.getByTestId('back-result').textContent).toBe('POP /stores')
    expect(screen.queryByRole('button', { name: 'Go back' })).toBeNull()
  })

  it('shows the shop location under the store name', () => {
    setMode(false)
    const store: Store = {
      id: '273',
      name: 'SRK Organics',
      location: 'Siddipet, Telangana',
      category: '',
      rating: 0,
      etaMins: 0,
      distanceKm: 0,
      image: '',
      products: [],
    }
    render(
      <MemoryRouter initialEntries={['/stores/273']}>
        <StorefrontHeader store={store} />
      </MemoryRouter>,
    )

    const name = screen.getByText('SRK Organics')
    const place = screen.getByText('Siddipet, Telangana')
    expect(place.closest('p')?.previousElementSibling).toBe(name)
    expect(name.className).toContain('truncate')
    expect(name.className).toContain('text-sm')
    expect(place.className).toContain('truncate')
  })

  it('shows the WhatsApp owner chat only when a WhatsApp number is configured', () => {
    const withoutPhone: Store = {
      id: '273',
      name: 'SRK Organics',
      category: '',
      rating: 0,
      etaMins: 0,
      distanceKm: 0,
      image: '',
      products: [],
    }
    const { rerender } = render(
      <MemoryRouter initialEntries={['/stores/273']}>
        <StorefrontHeader store={withoutPhone} />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button', { name: /Chat with .* on WhatsApp/ })).toBeNull()

    rerender(
      <MemoryRouter initialEntries={['/stores/273']}>
        <StorefrontHeader store={{ ...withoutPhone, phone: '+919111111111' }} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: /Chat with SRK Organics on WhatsApp/ })).toBeTruthy()
  })
})
