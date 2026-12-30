import { describe, expect, it } from 'vitest'
import type { CheckoutOptionsSnapshot, VendorCategoryRef, VendorProductRef, VendorSkuRef } from '@/shared/api'
import type { OnboardingStep } from '../types/onboarding'
import { correctedStep, correctionReads, holdsStep, isCheckedPosition, ownRead, type SavedSetup } from './onboarding-progress-reset'

const categories: VendorCategoryRef[] = [{ vendorCategoryId: 500, platformCategoryId: 10, name: 'Juices', imageUrl: null }]
const products: VendorProductRef[] = [
  { vendorProductId: 900, platformProductId: 31, platformCategoryId: 10, name: 'Test Juice', measurementId: 2 },
  { vendorProductId: 901, platformProductId: 32, platformCategoryId: 10, name: 'Unpriced Juice', measurementId: 2 },
]
const skus: VendorSkuRef[] = [{
  vendorProductId: 900, skuId: 4001, priceId: 8001, name: 'Test Juice-1 L', size: '1 L', displayName: 'Test Juice',
  description: '', isActive: true, quantity: 1, unit: 'L', listPrice: 100, salePrice: 90,
}]
/** What the account answers for checkout settings nobody saved, when it answers at all. */
const unsavedCheckout: CheckoutOptionsSnapshot = {
  fulfillmentType: 'HOME_DELIVERY', schedulingStrategy: null, schedulingConfig: {},
  shippingStrategyType: null,
  shippingConfig: { deliveryCharge: null, freeDeliveryThreshold: null }, slots: [], consentTitle: '', consentText: '', payments: [],
}
const deliveryOnly: CheckoutOptionsSnapshot = { ...unsavedCheckout, schedulingStrategy: 'FIXED_WINDOW' }
const checkout: CheckoutOptionsSnapshot = { ...deliveryOnly, payments: [{ type: 'CASH_ON_DELIVERY', isDefault: true, details: {} }] }
const everything: SavedSetup = { categories, products, skus, checkout }
const nothing: SavedSetup = { categories: [], products: [], skus: [], checkout: null }

describe('the account position after a business type save', () => {
  it('checks Steps 4-8 only', () => {
    const steps: OnboardingStep[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    expect(steps.filter(isCheckedPosition)).toEqual([4, 5, 6, 7, 8])
  })

  it.each([
    [4, 'categories', ['products', 'skus', 'checkout']],
    [5, 'products', ['skus', 'checkout']],
    [6, 'skus', ['checkout']],
    [7, 'checkout', []],
    [8, 'checkout', []],
  ] as const)('position %i is judged by %s, and corrected with %j', (position, resource, reads) => {
    expect(ownRead(position)).toBe(resource)
    expect(correctionReads(position)).toEqual(reads)
  })

  it.each([4, 5, 6, 7, 8] as const)('position %i moved back only when its own step holds saved data', (position) => {
    expect(holdsStep(position, everything)).toBe(true)
    expect(holdsStep(position, nothing)).toBe(false)
    expect(holdsStep(position, {})).toBe(false)
  })

  it('does not take unsaved checkout settings or saved delivery alone for saved payments', () => {
    expect(holdsStep(7, { checkout: unsavedCheckout })).toBe(false)
    expect(holdsStep(7, { checkout: deliveryOnly })).toBe(true)
    expect(holdsStep(8, { checkout: deliveryOnly })).toBe(false)
    // Every save sends both, so payments without delivery settings were never saved here.
    expect(holdsStep(8, { checkout: { ...checkout, schedulingStrategy: null } })).toBe(false)
  })

  it.each([
    ['everything', everything, 9],
    ['delivery', { ...everything, checkout: deliveryOnly }, 8],
    ['sizes', { ...everything, checkout: null }, 7],
    ['sizes, with unsaved checkout settings', { ...everything, checkout: unsavedCheckout }, 7],
    ['products', { categories, products, skus: [], checkout: null }, 6],
    ['categories', { categories, products: [], skus: [], checkout: null }, 5],
  ] as const)('resumes from position 4 after the last saved step: %s', (_name, saved, step) => {
    expect(correctedStep(4, saved as SavedSetup)).toBe(step)
  })

  it('judges by the last saved step, so a gap before it never pulls back', () => {
    expect(correctedStep(4, { categories, products, skus: [], checkout })).toBe(9)
  })

  it.each([4, 5, 6, 7, 8] as const)('never resumes before the account’s position %i', (position) => {
    expect(correctedStep(position, {})).toBe(position)
  })
})
