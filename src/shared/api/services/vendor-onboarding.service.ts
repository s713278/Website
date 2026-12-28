import {
  catalogService as apiCatalogService,
  isApiError,
  platformService as apiPlatformService,
  pricesService as apiPricesService,
  socialService as apiSocialService,
  storefrontService as apiStorefrontService,
  vendorsService as apiVendorsService,
  type BusinessTypeQuery,
  type CategoryQuery,
  type ProductsByCategoryQuery,
} from '@mithra/api-client'
import {
  mapAssignCategoriesRequest,
  mapAssignProductsRequest,
  mapBusinessTypePage,
  mapBusinessTypeRequest,
  mapCategoryCreateRequest,
  mapCategoryPage,
  mapCheckoutOptionsRequest,
  mapCreatedCategory,
  mapCreatedProduct,
  mapProductCreateRequest,
  mapProductPage,
  mapSkuCreateRequest,
  mapSkuStatusUpdateRequest,
  mapSkuUpdateRequest,
  mapStorefrontConfigRequest,
  mapVendorCategories,
  mapVendorContext,
  mapVendorProducts,
  mapVendorSkuDetail,
  mapVendorSkuPage,
  mapVendorSkus,
  mapVendorProfile,
  mapCheckoutOptionsResponse,
  mapMeasurementCatalog,
  mergeMeasurementCatalogDetails,
  type BusinessTypeReference,
  type CategoryCreateInput,
  type CategoryReference,
  type ProductCreateInput,
  type ProductReference,
  type BusinessTypeSaveInput,
  type CheckoutDeliveryInput,
  type CheckoutPaymentInput,
  type ReferencePage,
  type SkuCreateInput,
  type SkuUpdateInput,
  type StorefrontConfigInput,
  type VendorCategoryRef,
  type VendorContext,
  type VendorProductRef,
  type VendorSkuRef,
  type VendorProfile,
  type CheckoutOptionsSnapshot,
  type MeasurementCatalog,
} from '../mappers/vendor-onboarding'
import { DEMO_MEASUREMENTS } from '../fixtures/platform-catalog'
import {
  assignDemoCategories,
  assignDemoProducts,
  createDemoPlatformCategory,
  createDemoPlatformProduct,
  createDemoSizes,
  deleteDemoSize,
  demoBusinessTypeRows,
  demoPlatformCategoryRows,
  demoPlatformProductRows,
  demoVendorCategories,
  demoVendorProducts,
  demoVendorSku,
  demoVendorSkus,
  patchDemoSize,
  updateDemoSizePrice,
} from '../fixtures/vendor-catalog'
import { demoVendorContext, demoVendorStoreProfile } from '../fixtures/vendor-dashboard'
import {
  demoCheckoutOptions,
  demoGoLive,
  demoStorefront,
  saveDemoBusinessType,
  saveDemoCheckoutOptions,
  saveDemoStorefront,
} from '../fixtures/vendor-store-setup'
import { isLiveApi } from '../mode'
import { demoDelay } from './demo-delay'
import { demoPage } from './platform-request'
import { findInstagramLink, mapVendorStorefrontSettings } from '../mappers/vendor-storefront-settings'
import type { RequestOptions } from '../types'

/** One demo reference page, with the contract's default page size. */
function demoReferencePage<T>(rows: T[], params: { pageNumber?: number; pageSize?: number }) {
  return { data: demoPage(rows, { page: params.pageNumber ?? 0, pageSize: params.pageSize ?? 10 }) }
}

/** The beat every demo read takes, ending in the abort a cancelled live read ends in. */
async function demoRead(signal?: AbortSignal): Promise<void> {
  await demoDelay()
  signal?.throwIfAborted()
}

async function getBusinessTypes(
  params: BusinessTypeQuery = {},
  config: RequestOptions = {},
): Promise<ReferencePage<BusinessTypeReference>> {
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapBusinessTypePage(demoReferencePage(demoBusinessTypeRows(params), params))
  }
  return mapBusinessTypePage(await apiCatalogService.getBusinessTypes(params, config))
}

async function getCategories(
  params: CategoryQuery = {},
  config: RequestOptions = {},
): Promise<ReferencePage<CategoryReference>> {
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapCategoryPage(demoReferencePage(demoPlatformCategoryRows(params), params))
  }
  return mapCategoryPage(await apiCatalogService.getCategories(params, config))
}

async function getProductsByCategory(
  categoryId: number,
  params: ProductsByCategoryQuery = {},
  config: RequestOptions = {},
): Promise<ReferencePage<ProductReference>> {
  if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
    throw new Error('A live category ID must be a positive integer.')
  }
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapProductPage(demoReferencePage(demoPlatformProductRows(categoryId, params), params))
  }
  return mapProductPage(
    await apiCatalogService.getProductsByCategory(categoryId, params, config),
  )
}

/** Keep usable detail rows while preserving cancellation as a request-level failure. */
export async function settleMeasurementDetails(
  requests: Promise<unknown>[],
  signal?: AbortSignal,
): Promise<unknown[]> {
  const results = await Promise.allSettled(requests)
  if (signal?.aborted) throw signal.reason
  return results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])
}

/**
 * GET /v1/measurements/ plus authenticated GET /v1/measurements/{id} detail reads — the
 * authoritative platform measurement catalog. Units at Step 6 come from here, not a table baked
 * into the frontend; detail supplies the quantity options omitted by the deployed list response.
 */
async function getMeasurements(
  config: RequestOptions = {},
): Promise<MeasurementCatalog> {
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapMeasurementCatalog({ data: DEMO_MEASUREMENTS })
  }
  const catalog = mapMeasurementCatalog(await apiPlatformService.listMeasurements(config))
  const details = await settleMeasurementDetails(
    catalog.map((measurement) => apiPlatformService.getMeasurement(measurement.id, config)),
    config.signal,
  )
  return mergeMeasurementCatalogDetails(catalog, details)
}

/**
 * Authoritative vendor state for a signed-in vendor. This is the only trustworthy source
 * of membership, approval status and subscription limits — a persisted session is just a
 * cache of what the browser was told at login.
 */
async function getVendorContext(
  vendorId: number | string,
  config: RequestOptions = {},
): Promise<VendorContext> {
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapVendorContext(demoVendorContext(vendorId))
  }
  return mapVendorContext(await apiVendorsService.getContext(vendorId, config))
}

/* --- Vendor-scoped writes -------------------------------------------------
 * Request payloads use the generated schemas plus verified live behavior. Generic
 * write responses are not treated as read models: when a later operation needs an
 * assigned ID, the service resolves it through the mapped vendor-scoped reads.
 * ------------------------------------------------------------------------ */

/** PATCH /v1/vendors/{vendor_id}/business-type */
async function saveBusinessType(
  vendorId: number | string,
  input: BusinessTypeSaveInput,
): Promise<void> {
  const body = mapBusinessTypeRequest(input)
  if (!isLiveApi()) {
    await demoDelay()
    saveDemoBusinessType(vendorId, body)
    return
  }
  await apiVendorsService.updateBusinessType(vendorId, body)
}

/** PATCH /v1/vendors/{vendor_id}/categories */
async function saveCategories(vendorId: number | string, categoryIds: number[]): Promise<void> {
  const body = mapAssignCategoriesRequest(categoryIds)
  if (!isLiveApi()) {
    await demoDelay()
    assignDemoCategories(vendorId, body)
    return
  }
  await apiVendorsService.assignCategories(vendorId, body)
}

/** PUT /v1/vendors/{vendor_id}/storefront */
async function saveStorefront(
  vendorId: number | string,
  input: StorefrontConfigInput,
): Promise<void> {
  if (!isLiveApi()) {
    await demoDelay()
    // Demo image URLs are this tab's object URLs, which the request refuses; the upload already stored them.
    saveDemoStorefront(vendorId, mapStorefrontConfigRequest({ ...input, uploadedLogoUrl: null, uploadedBannerUrl: null }))
    return
  }
  await apiVendorsService.saveStorefront(vendorId, mapStorefrontConfigRequest(input))
  if (!input.instagram.trim()) await removeInstagramLink(vendorId)
}

/** The storefront save keeps the store's Instagram link when sent none, and refuses an empty one. */
async function removeInstagramLink(vendorId: number | string): Promise<void> {
  const link = findInstagramLink((await apiSocialService.listLinks(vendorId)).data)
  if (link?.id == null) return
  try {
    await apiSocialService.deleteLink(vendorId, link.id)
  } catch (error) {
    if (!isApiError(error) || error.status !== 404) throw error
  }
}

/** Approved-store settings; a failed read must never become a new-store/default config. */
async function getStorefrontSettings(vendorId: number | string, config: RequestOptions = {}) {
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapVendorStorefrontSettings(demoStorefront(vendorId), vendorId)
  }
  return mapVendorStorefrontSettings(await apiStorefrontService.get(vendorId, config), vendorId)
}

/* --- Vendor-scoped resource reads ---------------------------------------- */

async function getVendorCategories(
  vendorId: number | string,
  config: RequestOptions = {},
): Promise<VendorCategoryRef[]> {
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapVendorCategories(demoVendorCategories(vendorId))
  }
  return mapVendorCategories(await apiVendorsService.getCategories(vendorId, config))
}

async function getVendorProducts(
  vendorId: number | string,
  config: RequestOptions = {},
): Promise<VendorProductRef[]> {
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapVendorProducts(demoVendorProducts(vendorId))
  }
  return mapVendorProducts(await apiVendorsService.getProducts(vendorId, config))
}

async function getVendorSkus(
  vendorId: number | string,
  config: RequestOptions = {},
): Promise<VendorSkuRef[]> {
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapVendorSkus(demoVendorSkus(vendorId))
  }
  const skus = new Map<number, VendorSkuRef>()
  for (let pageNumber = 0; ; pageNumber++) {
    config.signal?.throwIfAborted()
    const page = mapVendorSkuPage(await apiVendorsService.getProductSkus(vendorId, {
      ...config, params: { page_number: pageNumber, page_size: 50 },
    }))
    config.signal?.throwIfAborted()
    if (page.pageNumber !== pageNumber || page.lastPage == null) {
      throw new Error('Could not load all your sizes. Please try again.')
    }
    const previousCount = skus.size
    for (const sku of page.skus) skus.set(sku.skuId, sku)
    if (page.lastPage) return [...skus.values()]
    if (skus.size === previousCount) throw new Error('Could not load all your sizes. Please try again.')
  }
}

/**
 * One saved size by id, including a switched-off one the SKU list omits. `null` when the size
 * no longer exists. `withPrice` also reads its price record, which a price write needs; a size
 * without one comes back with no price id.
 */
async function getVendorSku(
  vendorId: number | string,
  skuId: number,
  { withPrice = false }: { withPrice?: boolean } = {},
): Promise<VendorSkuRef | null> {
  if (!isLiveApi()) {
    await demoDelay()
    const demo = demoVendorSku(vendorId, skuId)
    return demo && mapVendorSkuDetail(demo.info, withPrice ? demo.price : null)
  }
  let info: unknown
  try {
    info = await apiVendorsService.getSku(vendorId, skuId)
  } catch (error) {
    if (isApiError(error) && error.status === 404) return null
    throw error
  }
  let price: unknown = null
  if (withPrice) {
    try {
      price = await apiPricesService.getSkuPrice(skuId)
    } catch (error) {
      if (!isApiError(error) || (error.status !== 400 && error.status !== 404)) throw error
    }
  }
  return mapVendorSkuDetail(info, price)
}

/* --- Platform catalog authoring ------------------------------------------
 * A vendor authoring their own catalog creates the entry in the shared platform
 * catalog first (below), then assigns the returned platform id to their store through
 * the vendor-scoped writes. Both return the created positive id so the wizard can record
 * it into the draft before assigning — a create-then-failed-assign must never re-mint.
 * ------------------------------------------------------------------------ */

/** POST /v1/categories/ — returns the created platform category id. */
async function createCategory(input: CategoryCreateInput): Promise<number> {
  const body = mapCategoryCreateRequest(input)
  if (!isLiveApi()) {
    await demoDelay()
    return mapCreatedCategory(createDemoPlatformCategory(body))
  }
  return mapCreatedCategory(await apiCatalogService.createCategory(body))
}

/** POST /v1/categories/{category_id}/products/ — returns the created platform product id. */
async function createProduct(
  platformCategoryId: number,
  input: ProductCreateInput,
): Promise<number> {
  const body = mapProductCreateRequest(input)
  if (!isLiveApi()) {
    await demoDelay()
    return mapCreatedProduct(createDemoPlatformProduct(platformCategoryId, body))
  }
  return mapCreatedProduct(await apiCatalogService.addProduct(platformCategoryId, body))
}

/* --- Catalog and checkout writes ----------------------------------------- */

/** PATCH /v1/vendors/{vendor_id}/assign/products — one call per selected category. */
async function assignProducts(
  vendorId: number | string,
  platformCategoryId: number,
  platformProductIds: number[],
): Promise<void> {
  if (!platformProductIds.length) return
  const body = mapAssignProductsRequest(platformCategoryId, platformProductIds)
  if (!isLiveApi()) {
    await demoDelay()
    assignDemoProducts(vendorId, body)
    return
  }
  await apiVendorsService.assignProducts(vendorId, body)
}

/** POST /v1/vendors/{vendor_id}/skus — `vendorProductId`, never the platform ID. */
async function createSkus(
  vendorId: number | string,
  input: SkuCreateInput,
  vendorProductId: number,
): Promise<void> {
  const body = mapSkuCreateRequest(input, vendorProductId)
  if (!isLiveApi()) {
    await demoDelay()
    createDemoSizes(vendorId, body)
    return
  }
  await apiVendorsService.createSku(vendorId, body)
}

async function patchSku(
  vendorId: number | string,
  skuId: number,
  body: ReturnType<typeof mapSkuUpdateRequest>,
): Promise<void> {
  if (!isLiveApi()) {
    await demoDelay()
    patchDemoSize(vendorId, skuId, body)
    return
  }
  await apiVendorsService.updateSku(vendorId, skuId, body)
}

/** PATCH /v1/vendors/{vendor_id}/skus/{sku_id} preserves fields omitted from the body. */
async function updateSku(vendorId: number | string, skuId: number, input: SkuUpdateInput): Promise<void> {
  await patchSku(vendorId, skuId, mapSkuUpdateRequest(input))
}

/** PATCH /v1/vendors/{vendor_id}/skus/{sku_id} — on/off only; see `mapSkuStatusUpdateRequest`. */
async function updateSkuStatus(vendorId: number | string, skuId: number, active: boolean): Promise<void> {
  await patchSku(vendorId, skuId, mapSkuStatusUpdateRequest(active))
}

/** Price writes address the price record, with the owning SKU in the body. */
async function updateSkuPrice(
  skuId: number,
  priceId: number,
  input: { listPrice: number; salePrice: number },
): Promise<void> {
  if (!isLiveApi()) {
    await demoDelay()
    updateDemoSizePrice(priceId, skuId, input.listPrice, input.salePrice)
    return
  }
  await apiPricesService.updateSkuPrice(priceId, {
    sku_id: skuId,
    list_price: input.listPrice,
    sale_price: input.salePrice,
  })
}

/**
 * DELETE /v1/vendors/{vendor_id}/skus/{sku_id}
 *
 * The only removal a vendor is allowed to perform on their own catalog: products and
 * categories are additive-only for this role. See docs/API_GAPS.md.
 */
async function deleteSku(vendorId: number | string, skuId: number): Promise<void> {
  if (!isLiveApi()) {
    await demoDelay()
    deleteDemoSize(vendorId, skuId)
    return
  }
  await apiVendorsService.deleteSku(vendorId, skuId)
}

/** PUT /v1/vendors/{vendor_id}/checkout_options — Steps 7 and 8 combined. */
async function saveCheckoutOptions(
  vendorId: number | string,
  delivery: CheckoutDeliveryInput,
  payments: CheckoutPaymentInput,
): Promise<void> {
  const body = mapCheckoutOptionsRequest(delivery, payments)
  if (!isLiveApi()) {
    await demoDelay()
    saveDemoCheckoutOptions(vendorId, body)
    return
  }
  await apiVendorsService.saveCheckoutOptions(vendorId, body)
}

/**
 * A first-time vendor legitimately gets 404 here — it means "not configured yet",
 * not a failure. Every other error still propagates.
 */
async function getCheckoutOptions(
  vendorId: number | string,
  config: RequestOptions = {},
): Promise<CheckoutOptionsSnapshot | null> {
  try {
    if (!isLiveApi()) {
      await demoRead(config.signal)
      return mapCheckoutOptionsResponse(demoCheckoutOptions(vendorId))
    }
    return mapCheckoutOptionsResponse(await apiVendorsService.getCheckoutOptions(vendorId, config))
  } catch (error) {
    if (isApiError(error) && error.status === 404) return null
    throw error
  }
}

/** GET /v1/vendors/{vendor_id} — the only read that exposes the vendor's business type. */
async function getVendorProfile(
  vendorId: number | string,
  config: RequestOptions = {},
): Promise<VendorProfile> {
  if (!isLiveApi()) {
    await demoRead(config.signal)
    return mapVendorProfile(demoVendorStoreProfile(vendorId))
  }
  return mapVendorProfile(await apiVendorsService.getById(vendorId, config))
}

/** POST /v1/vendors/{vendor_id}/go-live — activates, then awaits admin approval. */
async function goLive(vendorId: number | string): Promise<void> {
  if (!isLiveApi()) {
    await demoDelay()
    demoGoLive(vendorId)
    return
  }
  await apiVendorsService.goLive(vendorId)
}

export const vendorOnboardingService = {
  getBusinessTypes,
  getCategories,
  getProductsByCategory,
  getMeasurements,
  getVendorContext,
  saveBusinessType,
  saveCategories,
  saveStorefront,
  getStorefrontSettings,
  getVendorCategories,
  getVendorProducts,
  getVendorSkus,
  getVendorSku,
  getVendorProfile,
  createCategory,
  createProduct,
  assignProducts,
  createSkus,
  updateSku,
  updateSkuStatus,
  updateSkuPrice,
  deleteSku,
  getCheckoutOptions,
  saveCheckoutOptions,
  goLive,
}
