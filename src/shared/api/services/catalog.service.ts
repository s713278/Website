import { isApiError, storefrontService, unwrapData, vendorsService } from '@mithra/api-client'
import { getStoreById, STORES } from '@/modules/storefront/data/catalog'
import type { Product, ProductPage, Store } from '@/modules/storefront/types'
import {
  FALLBACK_LOCATION,
  getSavedLocation,
  homeQuery,
  type CustomerLocation,
} from '@/shared/lib/customer-location'
import { mapLandingStore, type LandingStore } from '../mappers/landing-store'
import { liveVendorId, mapAreaCategories, mapShopDiscoveryStore, mapVendorToStore, vendorCollectionRows } from '../mappers/vendor'
import {
  mapStorefrontCheckoutOptions,
  type StorefrontCheckoutOptions,
} from '../mappers/storefront-checkout'
import {
  mapPdpSkuDetail,
  mapStorefrontProductDetail,
  mapStorefrontProductPage,
} from '../mappers/storefront-products'
import { mapStorefrontContact, type StoreContact } from '../mappers/storefront-contact'
import { isLiveApi } from '../mode'
import { ALL_CATEGORY, parseCategoryFilter, productMatchesCategory, type CategoryFilter } from '@/modules/storefront/lib/catalog-filters'
import { neighbourhoodShopParams, type ShopDiscoveryInput } from '@/shared/lib/shop-discovery'
import { isSearchApiReady, matchesSearchQuery } from '@/shared/lib/search-query'

function delay(ms = 250) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asObjectList(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
  }
  const rec = asRecord(value)
  if (!rec) return []
  return asObjectList(rec.result ?? rec.content ?? rec.new_vendors ?? rec.vendors ?? rec.items)
}

function isNumericVendorId(id: string) {
  return /^\d+$/.test(id)
}

function isActiveVendor(raw: Record<string, unknown>) {
  const status = String(raw.status ?? 'ACTIVE').toUpperCase()
  return status === 'ACTIVE'
}

/** GET /v1/home — public vendor cards with numeric vendor_id */
export async function listStores(query?: string, location?: CustomerLocation): Promise<Store[]> {
  if (!isLiveApi()) {
    await delay()
    const q = query?.trim().toLowerCase()
    if (!q) return STORES
    return STORES.filter(
      (s) => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q),
    )
  }

  const area = location ?? getSavedLocation() ?? FALLBACK_LOCATION
  const res = await vendorsService.home(homeQuery(area))
  const data = unwrapData(res)
  const rec = asRecord(data)
  const list = asObjectList(rec?.new_vendors ?? rec?.carousal ?? data)

  let stores = list.filter(isActiveVendor).map(mapVendorToStore).filter((store) => store.id)

  const q = query?.trim().toLowerCase()
  if (q) {
    stores = stores.filter(
      (s) => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q),
    )
  }
  return stores
}

function mapKeywordVendor(raw: Record<string, unknown>): Store | null {
  const category = Array.isArray(raw.category)
    ? raw.category.filter((item): item is string => typeof item === 'string' && item.trim() !== '').join(', ')
    : raw.category
  const store = mapVendorToStore({ ...raw, category })
  return store.id ? store : null
}

/**
 * Neighbourhood Market listing. calls public `GET /v1/vendors/shops`.
 * Demo returns the local shops; the page applies chips, toggles, and sort.
 * `GET /v1/home` stays the landing feed and is not used here.
 */
export async function listNeighbourhoodShops(input: ShopDiscoveryInput): Promise<Store[]> {
  if (!isLiveApi()) {
    await delay()
    const q = input.keyword.trim()
    if (!isSearchApiReady(q)) return STORES
    return STORES.filter(
      (store) =>
        matchesSearchQuery(store.name, q) ||
        matchesSearchQuery(store.category, q) ||
        store.products.some((product) => matchesSearchQuery(product.name, q)),
    )
  }
  const res = await vendorsService.searchShops(neighbourhoodShopParams(input))
  return vendorCollectionRows(unwrapData(res))
    .filter(isActiveVendor)
    .map(mapShopDiscoveryStore)
    .filter((store) => store.id)
}

/** GET /v1/vendors/categories — categories shops in this area actually serve. */
export async function listAreaCategories(location: CustomerLocation) {
  if (!isLiveApi()) return []
  const res = await vendorsService.categoriesByZip(homeQuery(location))
  return mapAreaCategories(unwrapData(res))
}

export async function searchStoresByKeyword(
  keyword: string,
  location: CustomerLocation,
  pageNumber = 0,
  pageSize = 10,
): Promise<Store[]> {
  const q = keyword.trim()
  if (!isSearchApiReady(q)) return []

  if (!isLiveApi()) {
    await delay()
    return STORES.filter(
      (store) =>
        matchesSearchQuery(store.name, q) ||
        matchesSearchQuery(store.category, q) ||
        store.products.some((product) => matchesSearchQuery(product.name, q)),
    )
  }

  const res = await vendorsService.searchByKeyword({
    service_area: location.serviceArea,
    keyword: q,
    latitude: location.latitude,
    longitude: location.longitude,
    page_number: pageNumber,
    page_size: pageSize,
  })
  return asObjectList(unwrapData(res))
    .map(mapKeywordVendor)
    .filter((store): store is Store => store != null)
}

/**
 * MithraUserApp product search: GET /v1/vendors/{vendor_id}/skus/search
 * Query param is `keyword`, not `q`. Call only when keyword length is at least 4.
 */
export async function searchStoreSkus(
  storeId: string,
  keyword: string,
  pageNumber = 0,
  pageSize = 10,
): Promise<ProductPage> {
  const q = keyword.trim()
  if (!isSearchApiReady(q)) {
    return {
      items: [],
      pageNumber,
      pageSize,
      totalElements: 0,
      totalPages: 0,
      lastPage: true,
    }
  }

  if (!isLiveApi()) {
    await delay()
    const store = getStoreById(storeId) ?? STORES[0]
    const items = (store?.products ?? []).filter((product) =>
      matchesSearchQuery(product.name, q),
    )
    return {
      items,
      pageNumber,
      pageSize,
      totalElements: items.length,
      totalPages: 1,
      lastPage: true,
    }
  }

  const vendorId = await resolveLiveVendorId(storeId)
  if (!vendorId) {
    return {
      items: [],
      pageNumber,
      pageSize,
      totalElements: 0,
      totalPages: 0,
      lastPage: true,
    }
  }

  const res = await vendorsService.searchSkus(vendorId, {
    keyword: q,
    page_number: pageNumber,
    page_size: pageSize,
  })
  return mapStorefrontProductPage(unwrapData(res))
}

/** Truthful cards for the landing page's location-keyed public home feed. */
export async function listLandingStores(
  location: CustomerLocation,
  signal?: AbortSignal,
): Promise<LandingStore[]> {
  if (!isLiveApi()) {
    await delay()
    if (signal?.aborted) throw new DOMException('The request was aborted.', 'AbortError')
    return STORES.map((store) =>
      mapLandingStore({
        vendor_id: store.id,
        name: store.name,
        rating: store.rating,
        category: store.category,
        distance_km: store.distanceKm,
        eta_mins: store.etaMins,
        offer: store.offer,
      }),
    ).filter((store): store is LandingStore => store !== null)
  }

  const res = await vendorsService.home(homeQuery(location), { signal })
  const data = asRecord(unwrapData(res))
  const rows = asObjectList(data?.new_vendors)
  return rows.map(mapLandingStore).filter((store): store is LandingStore => store !== null)
}

/** Demo fixture ids like `r1`, which have no live equivalent. */
const DEMO_STORE_ID = /^r\d+$/

async function resolveLiveVendorId(storeId: string): Promise<string | null> {
  if (isNumericVendorId(storeId)) return storeId
  // A published `store_identifier` slug is accepted directly by the storefront
  // operation, so share links resolve without a lookup.
  if (!DEMO_STORE_ID.test(storeId)) return storeId
  const stores = await listStores()
  return stores[0]?.id ?? null
}

export type ListStoreProductsParams = {
  pageNumber?: number
  pageSize?: number
  categoryFilter?: CategoryFilter
}

/** Slice a filtered product list for demo mode and name-only category fallback. */
function sliceProductPage(
  products: Product[],
  pageNumber: number,
  pageSize: number,
  categoryFilter?: CategoryFilter,
): ProductPage {
  const filtered = products.filter((product) => productMatchesCategory(product, categoryFilter))
  const totalElements = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalElements / pageSize) || 1)
  const start = Math.max(0, pageNumber) * pageSize
  const items = filtered.slice(start, start + pageSize)
  const lastPage = pageNumber >= totalPages - 1 || start + items.length >= totalElements
  return {
    items,
    pageNumber,
    pageSize,
    totalElements,
    totalPages,
    lastPage,
  }
}

const STOREFRONT_RETAIN_MS = 1500
const storeProductsByKey = new Map<string, Promise<ProductPage>>()

function storeProductsCacheKey(
  storeId: string,
  pageNumber: number,
  pageSize: number,
  categoryFilter?: CategoryFilter,
) {
  const { categoryId, categoryName } = parseCategoryFilter(categoryFilter)
  return `${storeId}|${pageNumber}|${pageSize}|${categoryId ?? ''}|${categoryName ?? ''}`
}

async function loadStoreProducts(
  storeId: string,
  pageNumber: number,
  pageSize: number,
  categoryFilter?: CategoryFilter,
): Promise<ProductPage> {
  const { categoryId, categoryName } = parseCategoryFilter(categoryFilter)

  if (!isLiveApi()) {
    await delay()
    const store = getStoreById(storeId) ?? STORES[0]
    return sliceProductPage(store?.products ?? [], pageNumber, pageSize, categoryFilter)
  }

  const vendorId = await resolveLiveVendorId(storeId)
  if (!vendorId) {
    return {
      items: [],
      pageNumber,
      pageSize,
      totalElements: 0,
      totalPages: 0,
      lastPage: true,
    }
  }

  const requestPageSize = categoryName ? Math.max(pageSize, 100) : pageSize
  const requestPageNumber = categoryName ? 0 : pageNumber

  const res = await storefrontService.listProducts(vendorId, {
    page_number: requestPageNumber,
    page_size: requestPageSize,
    ...(categoryId != null ? { category_id: categoryId } : {}),
  })

  const page = mapStorefrontProductPage(unwrapData(res))
  if (!categoryName) return page

  const filtered = page.items.filter((product) => productMatchesCategory(product, categoryName))
  return sliceProductPage(filtered, pageNumber, pageSize)
}

export function listStoreProducts(
  storeId: string,
  params: ListStoreProductsParams = {},
): Promise<ProductPage> {
  const pageNumber = params.pageNumber ?? 0
  const pageSize = params.pageSize ?? 10
  const categoryFilter =
    params.categoryFilter && params.categoryFilter !== ALL_CATEGORY
      ? params.categoryFilter
      : undefined
  const key = storeProductsCacheKey(storeId, pageNumber, pageSize, categoryFilter)
  const existing = storeProductsByKey.get(key)
  if (existing) return existing

  const pending = loadStoreProducts(storeId, pageNumber, pageSize, categoryFilter).finally(() => {
    globalThis.setTimeout(() => {
      if (storeProductsByKey.get(key) === pending) storeProductsByKey.delete(key)
    }, STOREFRONT_RETAIN_MS)
  })
  storeProductsByKey.set(key, pending)
  return pending
}

const storefrontById = new Map<string, Promise<Store | null>>()

async function loadLiveStore(storeId: string): Promise<Store | null> {
  const vendorId = await resolveLiveVendorId(storeId)
  if (!vendorId) return null

  const storefrontRes = await storefrontService.get(vendorId)
  const storefront = asRecord(unwrapData(storefrontRes)) || {}

  const store = mapVendorToStore({
    ...storefront,
    vendor_id: liveVendorId(storefront) || vendorId,
    products: [],
  })
  return store.id ? store : null
}

/** GET /v1/vendors/{vendor_id}/storefront — chrome only (products load via listStoreProducts). */
export async function getStore(storeId: string): Promise<Store | null> {
  if (!isLiveApi()) {
    await delay()
    return getStoreById(storeId) ?? null
  }

  const existing = storefrontById.get(storeId)
  if (existing) return existing

  const pending = loadLiveStore(storeId).finally(() => {
    globalThis.setTimeout(() => {
      if (storefrontById.get(storeId) === pending) storefrontById.delete(storeId)
    }, STOREFRONT_RETAIN_MS)
  })
  storefrontById.set(storeId, pending)
  return pending
}

/**
 * GET /v1/vendors/{vendor_id}/checkout_options — delivery/payment choices for customer checkout.
  */
type CheckoutOptionsEntry = {
  promise: Promise<StorefrontCheckoutOptions | null>
}

const checkoutOptionsByStore = new Map<string, CheckoutOptionsEntry>()

/** Long enough for StrictMode remount; short enough that a later cart→checkout shows a GET. */
const CHECKOUT_OPTIONS_RETAIN_MS = 1500

function dropCheckoutOptionsEntry(storeId: string, entry: CheckoutOptionsEntry) {
  if (checkoutOptionsByStore.get(storeId) === entry) {
    checkoutOptionsByStore.delete(storeId)
  }
}

export async function getStoreCheckoutOptions(
  storeId: string,
): Promise<StorefrontCheckoutOptions | null> {
  const existing = checkoutOptionsByStore.get(storeId)
  if (existing) return existing.promise

  const entry: CheckoutOptionsEntry = {
    promise: (async (): Promise<StorefrontCheckoutOptions | null> => {
      if (!isLiveApi()) {
        await delay()
        return null
      }

      const vendorId = await resolveLiveVendorId(storeId)
      if (!vendorId) return null

      const res = await vendorsService.getCheckoutOptions(vendorId)
      return mapStorefrontCheckoutOptions(res)
    })(),
  }

  checkoutOptionsByStore.set(storeId, entry)

  try {
    const result = await entry.promise
    if (result == null) {
      dropCheckoutOptionsEntry(storeId, entry)
      return result
    }
    window.setTimeout(() => dropCheckoutOptionsEntry(storeId, entry), CHECKOUT_OPTIONS_RETAIN_MS)
    return result
  } catch (error) {
    dropCheckoutOptionsEntry(storeId, entry)
    throw error
  }
}

/** GET /v1/vendors/{identifier}/storefront/contact-us */
export async function getStoreContact(storeId: string): Promise<StoreContact | null> {
  if (!isLiveApi()) return null

  const vendorId = await resolveLiveVendorId(storeId)
  if (!vendorId) return null
  const res = await storefrontService.getContact(vendorId)
  return mapStorefrontContact(unwrapData(res))
}

const storefrontProductByKey = new Map<string, Promise<Product | null>>()

async function loadStorefrontProduct(
  storeId: string,
  productId: string | number,
): Promise<Product | null> {
  if (!isLiveApi()) {
    await delay()
    const id = String(productId)
    const inStore = getStoreById(storeId)?.products.find((product) => product.id === id)
    if (inStore) return inStore
    for (const store of STORES) {
      const product = store.products.find((item) => item.id === id)
      if (product) return product
    }
    return null
  }

  const vendorId = await resolveLiveVendorId(storeId)
  if (!vendorId || !String(productId).trim()) return null

  try {
    const res = await storefrontService.getProduct(vendorId, productId)
    return mapStorefrontProductDetail(res)
  } catch (error) {
    if (isApiError(error) && error.status === 404) return null
    throw error
  }
}

export function getStorefrontProduct(
  storeId: string,
  productId: string | number,
): Promise<Product | null> {
  const key = `${storeId}:${String(productId)}`
  const existing = storefrontProductByKey.get(key)
  if (existing) return existing

  const pending = loadStorefrontProduct(storeId, productId).finally(() => {
    if (storefrontProductByKey.get(key) === pending) storefrontProductByKey.delete(key)
  })
  storefrontProductByKey.set(key, pending)
  return pending
}

/** GET /v1/vendors/products/{product_id}/skus/{sku_id} — PDP (mithrauserapp fetchSkuDetails). */
export async function getProductSkuDetail(
  productId: string | number,
  skuId: string | number,
): Promise<Product | null> {
  if (!isLiveApi()) {
    await delay()
    for (const store of STORES) {
      const product = store.products.find((p) => p.id === String(productId))
      if (!product) continue
      const variant =
        product.variants?.find((v) => v.id === String(skuId)) ?? product.variants?.[0]
      if (!variant) return product
      return {
        ...product,
        price: variant.price,
        defaultVariantId: variant.id,
        variants: [variant],
        variantsCount: 1,
      }
    }
    return null
  }
  const res = await vendorsService.getSkuDetails(productId, skuId)
  return mapPdpSkuDetail(unwrapData(res))
}

export const catalogService = {
  listStores,
  listNeighbourhoodShops,
  listAreaCategories,
  listLandingStores,
  searchStoresByKeyword,
  searchStoreSkus,
  getStore,
  getStoreContact,
  getStoreCheckoutOptions,
  listStoreProducts,
  getStorefrontProduct,
  getProductSkuDetail,
}
