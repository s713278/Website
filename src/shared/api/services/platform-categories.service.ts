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
} from '../mappers/platform-catalog'
import { mapVendorImageUrl } from '../mappers/vendor-images'
import { isLiveApi } from '../mode'
import type { RequestOptions } from '../types'
import { demoDelay } from './demo-delay'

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
 * Every platform category, or every one of a business type: GET /v1/categories/ read page by
 * page until the last one. The Products picker takes them all; Categories counts, searches and
 * pages them in the browser, because the list has no name search and no "needs" filters.
 */
async function listAll(
  query: { businessTypeId?: number } = {},
  config: RequestOptions = {},
): Promise<PlatformCategory[]> {
  const { businessTypeId } = query
  if (!isLiveApi()) {
    await demoDelay()
    const matches = DEMO_PLATFORM_CATEGORIES.filter(
      (category) => businessTypeId == null || category.business_type_id === businessTypeId,
    )
    return mapPlatformPage({ result: matches }, mapPlatformCategory, { page: 0, pageSize: PICKER_PAGE_SIZE }).items
  }
  return readEveryPage(
    (params) => platformCatalogService.listCategories(
      businessTypeId == null ? params : { ...params, business_type_id: businessTypeId },
      config,
    ),
    mapPlatformCategory,
  )
}

/** How many platform categories there are (the list's total), or `null` when the response omits it. */
async function getTotal(config: RequestOptions = {}): Promise<number | null> {
  if (!isLiveApi()) {
    await demoDelay()
    return DEMO_PLATFORM_CATEGORIES.length
  }
  return mapPlatformTotal(await platformCatalogService.listCategories({ pageNumber: 0, pageSize: 1 }, config))
}

/** Every business type, for the Categories filter: GET /v1/business-types/ to its last page. */
async function listBusinessTypes(config: RequestOptions = {}): Promise<PlatformBusinessType[]> {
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
async function get(categoryId: number, config: RequestOptions = {}): Promise<PlatformCategoryDetails> {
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
 * Saves the category's description. The contract requires `business_type_id`, so the loaded name,
 * business type and icon go back unchanged with it; QA keeps fields an update leaves out, so this
 * changes only the description. `image_path` is read-only and never sent.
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

export const platformCategoriesService = { listAll, getTotal, listBusinessTypes, get, uploadImage, saveDescription }
