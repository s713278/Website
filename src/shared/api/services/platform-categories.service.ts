import { platformCatalogService } from '@mithra/api-client'
import { DEMO_PLATFORM_CATEGORIES } from '../fixtures/platform-catalog'
import { mapPlatformCategory, mapPlatformPage, type PlatformCategory } from '../mappers/platform-catalog'
import { isLiveApi } from '../mode'
import { demoDelay } from './demo-delay'
import type { PlatformRequestConfig } from './platform-products.service'

/** The largest page the picker asks for; the list endpoint has no "all" option. */
const PICKER_PAGE_SIZE = 100

/** A safety stop, should a backend keep answering with pages that never end. */
const MAX_PICKER_PAGES = 50

/**
 * Every platform category, for the Products screen's category picker: GET /v1/categories/
 * read page by page until the last one.
 */
async function listAll(config: PlatformRequestConfig = {}): Promise<PlatformCategory[]> {
  if (!isLiveApi()) {
    await demoDelay()
    return mapPlatformPage({ result: DEMO_PLATFORM_CATEGORIES }, mapPlatformCategory, { page: 0, pageSize: PICKER_PAGE_SIZE }).items
  }

  const categories: PlatformCategory[] = []
  for (let page = 0; page < MAX_PICKER_PAGES; page += 1) {
    const read = mapPlatformPage(
      await platformCatalogService.listCategories({ pageNumber: page, pageSize: PICKER_PAGE_SIZE }, config),
      mapPlatformCategory,
      { page, pageSize: PICKER_PAGE_SIZE },
    )
    categories.push(...read.items)
    if (page + 1 >= read.totalPages || !read.items.length) break
  }
  return categories
}

export const platformCategoriesService = { listAll }
