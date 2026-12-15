import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearStoreCartBarDismiss,
  dismissStoreCartBar,
  getStoreCartBarVisibilitySnapshot,
  isStoreCartBarDismissed,
  subscribeStoreCartBarVisibility,
} from './store-cart-bar-visibility'

afterEach(() => {
  clearStoreCartBarDismiss()
})

describe('store-cart-bar-visibility', () => {
  it('hides only for the dismissed store + count, and notifies subscribers', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeStoreCartBarVisibility(listener)

    expect(isStoreCartBarDismissed('273', 1)).toBe(false)
    dismissStoreCartBar('273', 1)
    expect(isStoreCartBarDismissed('273', 1)).toBe(true)
    expect(isStoreCartBarDismissed('273', 2)).toBe(false)
    expect(isStoreCartBarDismissed('99', 1)).toBe(false)
    expect(getStoreCartBarVisibilitySnapshot()).toEqual({ storeId: '273', count: 1 })
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    dismissStoreCartBar('273', 2)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
