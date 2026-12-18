// @vitest-environment jsdom

import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type { UserRole } from '@/shared/types'
import { AccountMenu } from './AccountMenu'

/** The open menu's items as `[label, href]`, in order. */
function menuItems(role: UserRole, props: ComponentProps<typeof AccountMenu>) {
  useAuthStore.getState().applySession({
    token: 'test-token',
    refreshToken: null,
    user: { id: 'test-user', name: 'Test Person', email: 'person@example.test', role, roles: [role], vendors: [] },
  })
  render(
    <MemoryRouter>
      <AccountMenu {...props} />
    </MemoryRouter>,
  )
  // Radix opens the menu on a key press; jsdom has no pointer events for its trigger.
  fireEvent.keyDown(screen.getByRole('button', { name: 'Account' }), { key: 'Enter' })
  return screen.getAllByRole('menuitem').map((item) => [item.textContent, item.getAttribute('href')])
}

const SIGN_OUT = ['Sign out', null]
const STORE_ORDERS = '/stores/test-store/orders'

afterEach(() => {
  cleanup()
  useAuthStore.getState().clearSession()
})

describe('AccountMenu', () => {
  it('renders nothing signed out', () => {
    render(
      <MemoryRouter>
        <AccountMenu onStorefront={false} />
      </MemoryRouter>,
    )

    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull()
  })

  it.each<[string, UserRole, ComponentProps<typeof AccountMenu>, [string, string] | null]>([
    ['an administrator Dashboard', 'admin', { onStorefront: false }, ['Dashboard', '/admin']],
    ['an administrator no destination once Dashboard is in the bar', 'admin', { onStorefront: false, dashboardInBar: true }, null],
    ['an administrator My orders on a storefront', 'admin', { onStorefront: true, ordersHref: STORE_ORDERS }, ['My orders', STORE_ORDERS]],
    ['a vendor Dashboard', 'vendor', { onStorefront: false }, ['Dashboard', '/vendor']],
    ['a vendor Dashboard on a storefront', 'vendor', { onStorefront: true, ordersHref: STORE_ORDERS }, ['Dashboard', '/vendor']],
    ['a vendor their Store once Dashboard is in the bar', 'vendor', { onStorefront: false, storeHref: '/stores/test-store', dashboardInBar: true }, ['Store', '/stores/test-store']],
    ['a customer My orders', 'customer', { onStorefront: false }, ['My orders', '/orders']],
    ['a customer the store’s My orders on a storefront', 'customer', { onStorefront: true, ordersHref: STORE_ORDERS }, ['My orders', STORE_ORDERS]],
  ])('offers %s', (_name, role, props, destination) => {
    expect(menuItems(role, props)).toEqual(destination ? [destination, SIGN_OUT] : [SIGN_OUT])
    // Sign out is set apart from what is above it by exactly one line, whatever that is.
    expect(screen.getByRole('menuitem', { name: 'Sign out' }).previousElementSibling?.getAttribute('role')).toBe('separator')
  })
})
