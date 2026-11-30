import { catalogService, platformCatalogService, type CategoryUpdateBody } from '@mithra/api-client'
import { DEMO_PLATFORM_CATEGORIES } from '../fixtures/platform-catalog'
import {
  mapPlatformBusinessType,
  mapPlatformCategory,
  mapPlatformCategoryDetails,
  mapPlatformPage,
  mapPlatformTotal,
  type PlatformBusinessType,
  type PlatformCategory,
  type PlatformCategoryDetails,
  type PlatformPage,
} from '../mappers/platform-catalog'
import { mapVendorImageUrl } from '../mappers/vendor-images'
import { isLiveApi } from '../mode'
import { demoDelay } from './demo-delay'
import type { PlatformRequestConfig } from './platform-products.service'

/** The largest page the picker asks for; the list endpoint has no "all" option. */
const PICKER_PAGE_SIZE = 100

/** A safety stop, should a backend keep answering with pages that never end. */
const MAX_PICKER_PAGES = 50

/** Reads a paged list to its last page, `PICKER_PAGE_SIZE` rows at a time. */
async function readEveryPage<T>(
  readPage: (params: { pageNumber: number; pageSize: number }) => Promise<unknown>,
  mapItem: (item: Record<string, unknown>) => T | null,
): Promise<T[]> {
  const items: T[] = []
  for (let page = 0; page < MAX_PICKER_PAGES; page += 1) {
    const read = mapPlatformPage(
      await readPage({ pageNumber: page, pageSize: PICKER_PAGE_SIZE }),
      mapItem,
      { page, pageSize: PICKER_PAGE_SIZE },
    )
    items.push(...read.items)
    if (page + 1 >= read.totalPages || !read.items.length) break
  }
  return items
}

/**
 * Every platform category, for the Products screen's category picker: GET /v1/categories/
 * read page by page until the last one.
 */
async function listAll(config: PlatformRequestConfig = {}): Promise<PlatformCategory[]> {
  if (!isLiveApi()) {
    await demoDelay()
    return mapPlatformPage({ result: DEMO_PLATFORM_CATEGORIES }, mapPlatformCategory, { page: 0, pageSize: PICKER_PAGE_SIZE }).items
  }
  return readEveryPage((params) => platformCatalogService.listCategories(params, config), mapPlatformCategory)
}

export type PlatformCategoryQuery = {
  /** Zero-based. */
  page: number
  pageSize: number
  /** Only this business type's categories; every category when left out. */
  businessTypeId?: number
}

/** One page of platform categories, as GET /v1/categories/ answers it. There is no name search. */
async function list(query: PlatformCategoryQuery, config: PlatformRequestConfig = {}): Promise<PlatformPage<PlatformCategory>> {
  const requested = { page: query.page, pageSize: query.pageSize }

  if (!isLiveApi()) {
    await demoDelay()
    const matches = DEMO_PLATFORM_CATEGORIES.filter(
      (category) => query.businessTypeId == null || category.business_type_id === query.businessTypeId,
    )
    const start = query.page * query.pageSize
    return mapPlatformPage({
      result: matches.slice(start, start + query.pageSize),
      page_number: query.page,
      page_size: query.pageSize,
      total_elements: matches.length,
      total_pages: Math.max(1, Math.ceil(matches.length / query.pageSize)),
    }, mapPlatformCategory, requested)
  }

  const response = await platformCatalogService.listCategories({
    pageNumber: query.page,
    pageSize: query.pageSize,
    ...(query.businessTypeId == null ? {} : { business_type_id: query.businessTypeId }),
  }, config)
  return mapPlatformPage(response, mapPlatformCategory, requested)
}

/** How many platform categories there are (the list's total), or `null` when the response omits it. */
async function getTotal(config: PlatformRequestConfig = {}): Promise<number | null> {
  if (!isLiveApi()) {
    await demoDelay()
    return DEMO_PLATFORM_CATEGORIES.length
  }
  return mapPlatformTotal(await platformCatalogService.listCategories({ pageNumber: 0, pageSize: 1 }, config))
}

/** Every business type, for the Categories filter: GET /v1/business-types/ to its last page. */
async function listBusinessTypes(config: PlatformRequestConfig = {}): Promise<PlatformBusinessType[]> {
  if (!isLiveApi()) {
    await demoDelay()
    const seen = new Map<number, PlatformBusinessType>()
    for (const category of DEMO_PLATFORM_CATEGORIES) {
      seen.set(category.business_type_id, { id: category.business_type_id, name: category.business_type })
    }
    return [...seen.values()]
  }
  return readEveryPage((params) => catalogService.getBusinessTypes(params, config), mapPlatformBusinessType)
}

function demoCategory(categoryId: number) {
  const category = DEMO_PLATFORM_CATEGORIES.find((entry) => entry.id === categoryId)
  if (!category) throw new Error('This category was not found.')
  return category
}

/** One category as stored: GET /v1/categories/{category_id}. */
async function get(categoryId: number, config: PlatformRequestConfig = {}): Promise<PlatformCategoryDetails> {
  if (!isLiveApi()) {
    await demoDelay()
    config.signal?.throwIfAborted()
    return mapPlatformCategoryDetails(demoCategory(categoryId))
  }
  return mapPlatformCategoryDetails(await platformCatalogService.getCategory(categoryId, config))
}

/** Replaces the category's image; resolves with the new image URL, which changes on every upload. */
async function uploadImage(categoryId: number, file: File): Promise<string> {
  if (!isLiveApi()) {
    await demoDelay()
    // Demo images live only in this tab, like the rest of the sample catalog.
    const category = demoCategory(categoryId)
    if (category.image_path?.startsWith('blob:')) URL.revokeObjectURL(category.image_path)
    category.image_path = URL.createObjectURL(file)
    return category.image_path
  }
  const body = new FormData()
  body.append('file', file)
  const url = mapVendorImageUrl(await platformCatalogService.uploadCategoryImage(categoryId, body))
  if (!url) throw new Error('The upload did not return an image URL. Please try again.')
  return url
}

/**
 * Saves the category's description. The update requires `business_type_id` and may replace the
 * whole record, so the loaded name, business type and icon go back unchanged; `image_path` is
 * read-only and never sent.
 */
async function saveDescription(category: PlatformCategoryDetails, description: string): Promise<void> {
  if (category.businessTypeId === null) {
    throw new Error('This category’s business type could not be read, so it cannot be saved.')
  }
  const body: CategoryUpdateBody = {
    name: category.name,
    business_type_id: category.businessTypeId,
    ...(category.icon ? { icon: category.icon } : {}),
    description,
  }

  if (!isLiveApi()) {
    await demoDelay()
    demoCategory(category.id).description = description
    return
  }
  await platformCatalogService.updateCategory(category.id, body)
}

export const platformCategoriesService = { listAll, list, getTotal, listBusinessTypes, get, uploadImage, saveDescription }
