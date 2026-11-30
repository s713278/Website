import { platformCatalogService } from '@mithra/api-client'
import {
  DEMO_PLATFORM_CATEGORIES,
  DEMO_PLATFORM_PRODUCTS,
  type PlatformProductWire,
} from '../fixtures/platform-catalog'
import {
  mapPlatformPage,
  mapPlatformProductRow,
  mapPlatformProductStats,
  type PlatformPage,
  type PlatformProductRow,
  type PlatformProductStats,
} from '../mappers/platform-catalog'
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

export const platformProductsService = { list, getStats }
