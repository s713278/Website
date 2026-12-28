import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canShopAsCustomer } from '@/app/router/role-home'
import { configureApiClient } from '@/shared/api'
import type { User } from '@/shared/types'
import { canHoldCart, customerLoginLink, visibleCartCount } from './cart-nav'

describe('customerLoginLink', () => {
  it('sends the shop name and logo so login is not the platform mark', () => {
    expect(
      customerLoginLink('/stores/273/cart', {
        name: 'SRK Traditional Foods',
        logoUrl: 'https://cdn.example.com/logo.png',
      }),
    ).toEqual({
      to: '/login',
      state: {
        from: '/stores/273/cart',
        shopName: 'SRK Traditional Foods',
        shopLogoUrl: 'https://cdn.example.com/logo.png',
      },
    })
  })

  it('omits empty shop fields', () => {
    expect(customerLoginLink('/stores/273', { name: '  ', logoUrl: '' })).toEqual({
      to: '/login',
      state: { from: '/stores/273' },
    })
  })
})

const signedInVendor = {
  id: 'u-1',
  role: 'vendor',
  roles: ['vendor'],
} as User

describe('canShopAsCustomer', () => {
  it('lets a signed-in vendor or admin shop without changing that role', () => {
    const vendor = { role: 'vendor', roles: ['vendor', 'customer'] } as User
    expect(canShopAsCustomer(vendor)).toBe(true)
    expect(canShopAsCustomer({ role: 'admin', roles: ['admin', 'customer'] } as User)).toBe(true)
    expect(canShopAsCustomer({ role: 'customer', roles: ['customer', 'vendor'] } as User)).toBe(true)
    expect(canShopAsCustomer(null)).toBe(false)
  })
})

describe('canHoldCart in live mode', () => {
  beforeEach(() => {
    configureApiClient({ useApi: true })
  })
  afterEach(() => {
    configureApiClient({ useApi: undefined })
  })

  it('lets a customer, vendor, or admin session hold a cart', () => {
    expect(canHoldCart({ role: 'customer', roles: ['customer'] } as User)).toBe(true)
    expect(canHoldCart(signedInVendor)).toBe(true)
    expect(canHoldCart({ role: 'admin', roles: ['admin'] } as User)).toBe(true)
    expect(visibleCartCount(signedInVendor, 2)).toBe(2)
  })

  it('hides the cart and its badge from a signed-out visitor', () => {
    expect(canHoldCart(null)).toBe(false)
    expect(visibleCartCount(null, 2)).toBe(0)
  })
})
