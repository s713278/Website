import { describe, expect, it } from 'vitest'
import type { DraftSku } from '../types/onboarding'
import {
  projectedCategoryTotal,
  projectedProductTotal,
  projectedSkuTotal,
} from './onboarding-catalog-limits'

function sku(id: string, productId: number): DraftSku {
  return {
    id,
    productId,
    name: 'Regular',
    description: '',
    skuType: 'ITEM',
    measurementType: 'VOLUME',
    unit: 'L',
    quantity: 1,
    listPrice: 60,
    salePrice: 55,
    active: true,
    homeDelivery: true,
    storePickup: true,
  }
}

describe('projectedCategoryTotal', () => {
  it('counts account usage plus new draft categories', () => {
    // Two categories already on the account and two more chosen: the account total that
    // matters is all four.
    expect(projectedCategoryTotal([11, 12], [21, 22])).toBe(4)
  })

  it('does not double-count a draft category already on the account', () => {
    // The first-pass draft *is* the account catalog, so the two must not add up to double.
    expect(projectedCategoryTotal([11, 12], [11, 12])).toBe(2)
  })

  it('counts an authored (pending) category that is not yet on the account', () => {
    // A pending category carries a negative id no account read will ever return.
    expect(projectedCategoryTotal([11], [-1001])).toBe(2)
  })

  it('is the reported allowance for a first-time account with zero usage', () => {
    expect(projectedCategoryTotal([], [21, 22, 23])).toBe(3)
  })
})

describe('projectedProductTotal', () => {
  it('counts account usage plus new draft products', () => {
    expect(projectedProductTotal([31, 32], [41, 42])).toBe(4)
  })

  it('does not double-count an already-assigned product', () => {
    expect(projectedProductTotal([31, 32], [31, 42])).toBe(3)
  })

  it('counts an authored (pending) product', () => {
    expect(projectedProductTotal([31], [-2001])).toBe(2)
  })
})

describe('projectedSkuTotal', () => {
  it('counts account sizes plus new local draft sizes', () => {
    // Account holds three sizes; the vendor adds two brand-new local ones under a
    // freshly chosen product.
    const draftSkus = [sku('draft-sku-41-1', 41), sku('draft-sku-41-2', 41)]
    expect(projectedSkuTotal([4021, 4022, 4023], draftSkus)).toBe(5)
  })

  it('treats an edited/replaced account size as net-zero', () => {
    // A resumed account size keeps its `sku-<serverId>` id through an edit, so it is the
    // same slot — counted once via the account set, never as removed-plus-added.
    const draftSkus = [sku('sku-4021', 41), sku('sku-4022', 41)]
    expect(projectedSkuTotal([4021, 4022], draftSkus)).toBe(2)
  })

  it('counts a new local size on top of edited account sizes', () => {
    const draftSkus = [sku('sku-4021', 41), sku('draft-sku-41-1', 41)]
    expect(projectedSkuTotal([4021], draftSkus)).toBe(2)
  })

  it('is the reported allowance for a first-time account with zero usage', () => {
    const draftSkus = [sku('draft-sku-41-1', 41), sku('draft-sku-41-2', 41)]
    expect(projectedSkuTotal([], draftSkus)).toBe(2)
  })
})
