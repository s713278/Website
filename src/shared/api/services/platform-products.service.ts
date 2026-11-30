import { platformCatalogService } from '@mithra/api-client'
import type { VendorProductDetailsChanges } from '@/modules/vendor/types/dashboard'
import {
  DEMO_PLATFORM_CATEGORIES,
  DEMO_PLATFORM_PRODUCTS,
  type PlatformProductWire,
} from '../fixtures/platform-catalog'
import {
  mapPlatformPage,
  mapPlatformProductDetails,
  mapPlatformProductRow,
  mapPlatformProductStats,
  type PlatformPage,
  type PlatformProductDetails,
  type PlatformProductRow,
  type PlatformProductStats,
} from '../mappers/platform-catalog'
import { mapVendorImageUrl } from '../mappers/vendor-images'
import { vendorProductFeaturesToWire } from '../mappers/vendor-product-details'
import { isLiveApi } from '../mode'
import { demoDelay } from './demo-delay'

export type PlatformProductQuery = {
  categoryId: number
  /** Zero-based. */
  page: number
  pageSize: number
  keyword?: string
  needsPhoto?: boolean
  needsFeatures?: boolean
}

export type PlatformRequestConfig = { signal?: AbortSignal }

/** The list item shape the live endpoint returns, derived from a sample product. */
function demoListItem(product: PlatformProductWire) {
  const category = DEMO_PLATFORM_CATEGORIES.find((entry) => entry.id === product.category_id)
  return {
    id: product.id,
    name: product.name,
    image_path: product.image_path,
    description: product.description,
    category_id: product.category_id,
    category_name: category?.name ?? null,
    has_photo: Boolean(product.image_path),
    features_count: Object.keys(product.features_map ?? {}).length,
  }
}

function demoProducts(categoryId?: number) {
  return DEMO_PLATFORM_PRODUCTS.filter((product) => categoryId == null || product.category_id === categoryId).map(demoListItem)
}

/**
 * One category's platform products, as GET /v1/categories/{category_id}/products answers them:
 * name contains `keyword` (any case), and the needs filters on photo and features.
 */
async function list(query: PlatformProductQuery, config: PlatformRequestConfig = {}): Promise<PlatformPage<PlatformProductRow>> {
  const keyword = query.keyword?.trim() || undefined
  const requested = { page: query.page, pageSize: query.pageSize }

  if (!isLiveApi()) {
    await demoDelay()
    const matches = demoProducts(query.categoryId).filter((item) =>
      (!keyword || item.name.toLowerCase().includes(keyword.toLowerCase())) &&
      (!query.needsPhoto || !item.has_photo) &&
      (!query.needsFeatures || item.features_count === 0))
    const start = query.page * query.pageSize
    return mapPlatformPage({
      result: matches.slice(start, start + query.pageSize),
      page_number: query.page,
      page_size: query.pageSize,
      total_elements: matches.length,
      total_pages: Math.max(1, Math.ceil(matches.length / query.pageSize)),
    }, mapPlatformProductRow, requested)
  }

  const response = await platformCatalogService.listProducts(query.categoryId, {
    pageNumber: query.page,
    pageSize: query.pageSize,
    ...(keyword ? { keyword } : {}),
    ...(query.needsPhoto ? { needs_photo: true } : {}),
    ...(query.needsFeatures ? { needs_features: true } : {}),
  }, config)
  return mapPlatformPage(response, mapPlatformProductRow, requested)
}

/** Total, needing-photo and needing-features counts, for one category or the whole catalog. */
async function getStats(query: { categoryId?: number }, config: PlatformRequestConfig = {}): Promise<PlatformProductStats> {
  if (!isLiveApi()) {
    await demoDelay()
    const items = demoProducts(query.categoryId)
    return mapPlatformProductStats({
      total_products: items.length,
      needs_photo: items.filter((item) => !item.has_photo).length,
      needs_features: items.filter((item) => item.features_count === 0).length,
    })
  }

  const params = query.categoryId == null ? {} : { category_id: query.categoryId }
  return mapPlatformProductStats(await platformCatalogService.getProductStats(params, config))
}

function demoProduct(productId: number): PlatformProductWire {
  const product = DEMO_PLATFORM_PRODUCTS.find((entry) => entry.id === productId)
  if (!product) throw new Error('No such product.')
  return product
}

/** The wire shape the live read answers with, derived from a sample product. */
function demoDetails(product: PlatformProductWire) {
  const features = product.features_map
  return {
    ...product,
    ...(Array.isArray(features) ? { features_type: 'list', features_list: features } : {}),
    ...(features && !Array.isArray(features) ? { features_type: 'map' } : {}),
  }
}

/**
 * One platform product's photo, description and features. The live read is ADMIN only, while
 * the list, stats and upload also allow Customer Care; see API_GAPS.
 */
async function getDetails(
  categoryId: number,
  productId: number,
  config: PlatformRequestConfig = {},
): Promise<PlatformProductDetails> {
  if (!isLiveApi()) {
    await demoDelay()
    config.signal?.throwIfAborted()
    return mapPlatformProductDetails({ success: true, data: demoDetails(demoProduct(productId)) })
  }
  return mapPlatformProductDetails(await platformCatalogService.getProduct(categoryId, productId, config))
}

/**
 * Saves the catalog default description and features. Sends only the parts in `changes`; the
 * features replace the stored set, and none clears it. `image_path` is never sent: the backend
 * refuses it, and the photo has its own upload.
 */
async function saveDetails(categoryId: number, productId: number, changes: VendorProductDetailsChanges): Promise<void> {
  const body: { description?: string; features?: Record<string, string> } = {}
  if (changes.description !== undefined) body.description = changes.description
  if (changes.features !== undefined) body.features = vendorProductFeaturesToWire(changes.features)

  if (!isLiveApi()) {
    await demoDelay()
    const product = demoProduct(productId)
    if (body.description !== undefined) product.description = body.description || null
    if (body.features !== undefined) product.features_map = Object.keys(body.features).length ? body.features : null
    return
  }
  await platformCatalogService.updateProduct(categoryId, productId, body)
}

/**
 * Uploads the catalog default photo, which every store selling the product shows unless it has
 * its own. Each upload returns a new URL. There is no way to remove it; see API_GAPS.
 */
async function uploadPhoto(productId: number, file: File): Promise<string> {
  if (!isLiveApi()) {
    await demoDelay()
    const product = demoProduct(productId)
    // Demo photos live only in this tab, like the rest of the sample catalog.
    if (product.image_path?.startsWith('blob:')) URL.revokeObjectURL(product.image_path)
    product.image_path = URL.createObjectURL(file)
    return product.image_path
  }
  const body = new FormData()
  body.append('file', file)
  const url = mapVendorImageUrl(await platformCatalogService.uploadProductImage(productId, body))
  if (!url) throw new Error('The upload did not return a photo URL. Please try again.')
  return url
}

export const platformProductsService = { list, getStats, getDetails, saveDetails, uploadPhoto }
