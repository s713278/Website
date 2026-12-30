import type { DraftCategory, SelectedProduct, VendorOnboardingDraftV1 } from '../types/onboarding'
import type { AccountCatalog, OnboardingStore } from './onboarding-store-types'

/**
 * The account catalog and the questions asked of it, built together.
 *
 * The predicates close over the catalog instead of reading it back through `get()`
 * because a step subscribes to one *by identity*. A `get()` closure would read fresh
 * state but be the same reference for the store's lifetime, so a step already on screen
 * would never re-render and would keep painting the catalog it first saw — which is what
 * happens when the account read lands after the step mounts.
 *
 * The invariant that buys: every write of `accountCatalog` must go through here, so the
 * predicates are rebuilt with it. A bare `set({ accountCatalog })` elsewhere leaves them
 * answering for the previous catalog, and nothing would fail to compile.
 */
export function accountCatalogSlice(catalog: AccountCatalog) {
  return {
    accountCatalog: catalog,
    isCategoryAssigned: (categoryId: number) => catalog.categoryIds.includes(categoryId),
    isProductAssigned: (productId: number) => catalog.productIds.includes(productId),
  }
}

export const EMPTY_ACCOUNT_CATALOG: AccountCatalog = { categoryIds: [], productIds: [], skuIds: [] }

/** Adds what is new, and returns `current` untouched when nothing is. */
export function mergeIds(current: number[], added: number[] | undefined): number[] {
  const missing = added?.filter((id) => !current.includes(id)) ?? []
  return missing.length ? [...current, ...missing] : current
}

export function withPendingCategory(
  current: VendorOnboardingDraftV1,
  id: number,
  input: Parameters<OnboardingStore['addPendingCategory']>[0],
): VendorOnboardingDraftV1 {
  const category: DraftCategory = {
    id,
    name: input.name,
    businessTypeId: null,
    description: input.description ?? null,
    imageUrl: null,
    displayOrder: null,
    pending: true,
  }
  return { ...current, categories: [...current.categories, category] }
}

export function withPendingProduct(
  current: VendorOnboardingDraftV1,
  id: number,
  input: Parameters<OnboardingStore['addPendingProduct']>[0],
): VendorOnboardingDraftV1 {
  const product: SelectedProduct = {
    id,
    name: input.name,
    description: input.description ?? null,
    imageUrl: null,
    measurementId: input.measurementId,
    measurementName: input.measurementName ?? null,
    categoryId: input.categoryId,
    pending: true,
  }
  return { ...current, products: [...current.products, product] }
}

/** Removes a pending category or product by id, along with its dependents. */
export function withoutPendingEntry(
  current: VendorOnboardingDraftV1,
  id: number,
  isPendingCategory: boolean,
): VendorOnboardingDraftV1 {
  if (isPendingCategory) {
    const categories = current.categories.filter((c) => c.id !== id)
    const products = current.products.filter((p) => p.categoryId !== id)
    const productIds = new Set(products.map((p) => p.id))
    return {
      ...current,
      categories,
      products,
      skus: current.skus.filter((sku) => productIds.has(sku.productId)),
    }
  }
  return {
    ...current,
    products: current.products.filter((p) => p.id !== id),
    skus: current.skus.filter((sku) => sku.productId !== id),
  }
}
