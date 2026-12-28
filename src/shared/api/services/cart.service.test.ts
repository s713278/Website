import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BEARER, installFakeApi, signIn, uninstallFakeApi } from '@/test/fake-api'

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))

const { cartService } = await import('./cart.service')

let server: ReturnType<typeof installFakeApi>

beforeEach(() => {
  live = true
  server = installFakeApi()
  signIn()
})

afterEach(() => {
  uninstallFakeApi()
  vi.unstubAllGlobals()
})

describe('cartService in live mode', () => {
  it('reads one vendor cart with the bearer token', async () => {
    await cartService.get(273)

    expect(server.get).toHaveBeenCalledWith('/v1/vendors/273/cart')
    expect(server.requests[0].headers.Authorization).toBe(BEARER)
  })

  it('adds an item with a numeric SKU and a whole quantity', async () => {
    await cartService.addItem(273, { skuId: '41', quantity: 2.7 })

    expect(server.post).toHaveBeenCalledWith('/v1/vendors/273/cart/items', { sku_id: 41, quantity: 2 })
  })

  it('sets a quantity of at least one on the cart line', async () => {
    await cartService.setItemQty(273, 9, 0)

    expect(server.put).toHaveBeenCalledWith('/v1/vendors/273/cart/items/9', { quantity: 1 })
  })

  it('removes one line, and clears only this vendor cart', async () => {
    await cartService.removeItem(273, 9)
    await cartService.clear(273)

    expect(server.delete.mock.calls).toEqual([['/v1/vendors/273/cart/items/9'], ['/v1/vendors/273/cart']])
  })

  it('rejects an HTTP 200 that reports failure', async () => {
    server.delete.mockResolvedValue({ success: false, message: 'Not yours' })

    await expect(cartService.clear(273)).rejects.toThrow()
  })
})

describe('cartService in demo mode', () => {
  it('sends nothing', async () => {
    live = false

    await cartService.get(273)
    await cartService.addItem(273, { skuId: 41, quantity: 1 })
    await cartService.setItemQty(273, 9, 2)
    await cartService.removeItem(273, 9)
    await cartService.clear(273)

    expect(server.requests).toHaveLength(0)
  })
})
