import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CartLine } from '@/modules/storefront/types'
import { BEARER, installFakeApi, signIn, uninstallFakeApi } from '@/test/fake-api'

vi.mock('../mode', () => ({ isLiveApi: vi.fn(() => true) }))

vi.mock('@/shared/lib/customer-location', () => ({
  reverseGeocode: vi.fn(),
}))

const { isLiveApi } = await import('../mode')
const { ordersService } = await import('./orders.service')

const line: CartLine = {
  itemId: '4153',
  storeId: '273',
  storeName: 'SRK Traditional Foods and Pickles',
  name: 'Amla Pickle',
  price: 245,
  qty: 1,
}

function placedOrder() {
  return {
    success: true,
    data: {
      order_id: 1972,
      vendor_id: 273,
      store_name: 'SRK Traditional Foods and Pickles',
      order_status: 'SCHEDULED',
      order_amount: { amount: 345 },
    },
  }
}

let server: ReturnType<typeof installFakeApi>

beforeEach(() => {
  vi.mocked(isLiveApi).mockReturnValue(true)
  server = installFakeApi()
  signIn()
  server.post.mockResolvedValue(placedOrder())
})

afterEach(() => {
  uninstallFakeApi()
  vi.unstubAllGlobals()
})

describe('placeOrder address', () => {
  it('saves the confirmed pin before from-cart instead of reusing an older address id', async () => {
    server.patch.mockResolvedValue({ success: true, data: { address_id: 2700 } })

    await ordersService.placeOrder({
      storeId: '273',
      storeName: 'SRK Traditional Foods and Pickles',
      address: 'Akota, Vadodara, Gujarat 390001, India',
      phone: '9898989898',
      lines: [line],
      deliveryFee: 100,
      total: 345,
      userId: '14752',
      addressId: 2562,
      lat: 22.3,
      lng: 73.18,
      city: 'Vadodara',
      state: 'Gujarat',
      zipCode: '390001',
      country: 'India',
    })

    expect(server.patch).toHaveBeenCalledWith('/v1/users/14752?setAsDefault=true', {
      address: expect.objectContaining({
        address1: 'Akota, Vadodara, Gujarat 390001, India',
        city: 'Vadodara',
        state: 'Gujarat',
        zipCode: '390001',
        latitude: '22.3',
        longitude: '73.18',
      }),
    })
    expect(server.get).not.toHaveBeenCalled()
    expect(server.post).toHaveBeenCalledWith(
      '/v1/orders/from-cart',
      expect.objectContaining({ address_id: 2700, vendor_id: 273 }),
    )
    expect(server.requests.map((request) => request.headers.Authorization)).toEqual([BEARER, BEARER])
  })

  it('finishes an address edit on the save answer, without waiting for a profile read', async () => {
    server.patch.mockResolvedValue({ success: true })
    server.get.mockReturnValue(new Promise(() => undefined))

    await expect(
      ordersService.updateCustomerDeliveryAddress({
        userId: '14752',
        name: 'Asha',
        location: 'Akota, Vadodara',
        lat: 22.3,
        lng: 73.18,
        city: 'Vadodara',
        state: 'Gujarat',
        zipCode: '390001',
        address1: 'Akota',
      }),
    ).resolves.toBeNull()

    expect(server.patch.mock.calls[0][0]).toBe('/v1/users/14752?setAsDefault=false')
    expect(server.get).not.toHaveBeenCalled()
  })

  it('reads the profile for the order when the save answers without an address id', async () => {
    server.patch.mockResolvedValue({ success: true })
    server.get.mockResolvedValue({ success: true, data: { address_id: 2701 } })

    await ordersService.placeOrder({
      storeId: '273',
      storeName: 'SRK Traditional Foods and Pickles',
      address: 'Akota, Vadodara, Gujarat 390001, India',
      phone: '9898989898',
      lines: [line],
      deliveryFee: 100,
      total: 345,
      userId: '14752',
      lat: 22.3,
      lng: 73.18,
      city: 'Vadodara',
      zipCode: '390001',
    })

    expect(server.get).toHaveBeenCalledWith('/v1/users/14752')
    expect(server.post).toHaveBeenCalledWith(
      '/v1/orders/from-cart',
      expect.objectContaining({ address_id: 2701 }),
    )
  })

  it('returns the bill the backend created, so it can differ from the checkout quote', async () => {
    server.patch.mockResolvedValue({ success: true, data: { address_id: 2700 } })
    server.post.mockResolvedValue({
      success: true,
      data: {
        order_id: 2037,
        order_amount: { items_count: 1, gross_amount: 74, delivery_charges: 0, amount: 74 },
      },
    })

    const order = await ordersService.placeOrder({
      storeId: '273',
      storeName: 'SRK Traditional Foods and Pickles',
      address: 'Akota, Vadodara, Gujarat 390001, India',
      phone: '9898989898',
      lines: [line],
      deliveryFee: 30,
      total: 104,
      userId: '14752',
      lat: 22.3,
      lng: 73.18,
      city: 'Vadodara',
      zipCode: '390001',
    })

    expect(order.total).toBe(74)
    expect(order.bill).toMatchObject({ deliveryCharges: 0, amount: 74 })
  })
})

describe('customer profile read', () => {
  it('reads the signed-in user with the bearer token', async () => {
    await ordersService.getCustomerProfile('14752')

    expect(server.get).toHaveBeenCalledWith('/v1/users/14752')
    expect(server.requests[0].headers.Authorization).toBe(BEARER)
  })

  it('sends nothing in demo mode', async () => {
    vi.mocked(isLiveApi).mockReturnValue(false)

    await expect(ordersService.getCustomerProfile('14752')).resolves.toBeNull()
    expect(server.requests).toHaveLength(0)
  })
})

describe('customer order reads', () => {
  it('pages history with page and size, sharing one in-flight request', async () => {
    server.get.mockResolvedValue({ success: true, data: { result: [] } })

    await Promise.all([
      ordersService.listMyOrdersPage('14752', 2, 10),
      ordersService.listMyOrdersPage('14752', 2, 10),
    ])

    expect(server.get.mock.calls).toEqual([['/v1/users/14752/orders/history/paged?page=2&size=10']])
    expect(server.requests[0].headers.Authorization).toBe(BEARER)
  })

  it('reads one order, sharing one in-flight request', async () => {
    server.get.mockResolvedValue({ success: true, data: { order_id: 1972 } })

    await Promise.all([ordersService.getMyOrder('14752', '1972'), ordersService.getMyOrder('14752', '1972')])

    expect(server.get.mock.calls).toEqual([['/v1/users/14752/orders/1972']])
  })
})
