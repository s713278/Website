import { cartService as apiCartService } from '@mithra/api-client'
import { unwrapData } from '../client'
import { emptyCartSnapshot, mapCartPayload, type CartSnapshot } from '../mappers/cart'
import { isLiveApi } from '../mode'

function asSkuId(skuId: string | number): number {
  const n = typeof skuId === 'number' ? skuId : Number(skuId)
  if (!Number.isFinite(n)) throw new Error(`Invalid sku_id: ${skuId}`)
  return n
}

/** Vendor-scoped cart HTTP. Demo → empty snapshots; Zustand owns demo cart. */
export const cartService = {
  async get(vendorId: string | number, storeName = ''): Promise<CartSnapshot> {
    if (!isLiveApi()) return emptyCartSnapshot(String(vendorId), storeName)

    const res = await apiCartService.get(vendorId)
    return mapCartPayload(unwrapData(res), storeName)
  },

  async addItem(
    vendorId: string | number,
    input: { skuId: string | number; quantity: number },
    storeName = '',
  ): Promise<CartSnapshot> {
    if (!isLiveApi()) return emptyCartSnapshot(String(vendorId), storeName)

    const res = await apiCartService.addItem(vendorId, {
      sku_id: asSkuId(input.skuId),
      quantity: Math.max(1, Math.floor(input.quantity)),
    })
    return mapCartPayload(unwrapData(res), storeName)
  },

  async setItemQty(
    vendorId: string | number,
    cartItemId: string | number,
    quantity: number,
    storeName = '',
  ): Promise<CartSnapshot> {
    if (!isLiveApi()) return emptyCartSnapshot(String(vendorId), storeName)

    const res = await apiCartService.updateItemQty(vendorId, cartItemId, {
      quantity: Math.max(1, Math.floor(quantity)),
    })
    return mapCartPayload(unwrapData(res), storeName)
  },

  async removeItem(vendorId: string | number, cartItemId: string | number): Promise<void> {
    if (!isLiveApi()) return

    await apiCartService.removeItem(vendorId, cartItemId)
  },

  /** Clears this vendor's cart only. */
  async clear(vendorId: string | number): Promise<void> {
    if (!isLiveApi()) return

    await apiCartService.clear(vendorId)
  },
}
