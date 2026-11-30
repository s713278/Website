import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiErrorFromResponse, getHttp } from '@mithra/api-client'
import { platformProductsService } from './platform-products.service'

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))
vi.mock('./demo-delay', () => ({ demoDelay: () => Promise.resolve() }))
beforeEach(() => { live = true })
afterEach(() => vi.restoreAllMocks())

function ok(data: unknown) {
  return { data: { success: true, status: 200, data } }
}

/** The contract's `Resp_Category_Products_Success` example. */
const DAIRY_PAGE = {
  result: [
    {
      id: 1003,
      name: 'Whole Milk 1L',
      image_path: 'https://cdn.example.test/platform/products/1003/milk.webp',
      description: 'Fresh whole milk',
      measurement_id: 4,
      measurement_name: 'VOLUME with L',
      category_id: 12,
      category_name: 'Dairy',
      has_photo: true,
      features_count: 3,
    },
    {
      id: 1004,
      name: 'A2 Ghee 500ml',
      measurement_id: 3,
      measurement_name: 'WEIGHT with g',
      category_id: 12,
      category_name: 'Dairy',
      has_photo: false,
      features_count: 0,
    },
  ],
  page_number: 0,
  page_size: 10,
  total_elements: 18,
  total_pages: 2,
  last_page: false,
}

describe('platform products list (live)', () => {
  it('reads one category’s page with the admin filters, authenticated, and maps the rows', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(ok(DAIRY_PAGE))
    const controller = new AbortController()

    const page = await platformProductsService.list(
      { categoryId: 12, page: 1, pageSize: 25, keyword: ' milk ', needsPhoto: true, needsFeatures: true },
      { signal: controller.signal },
    )

    expect(get).toHaveBeenCalledWith('/v1/categories/12/products', expect.objectContaining({
      params: { pageNumber: 1, pageSize: 25, keyword: 'milk', needs_photo: true, needs_features: true },
      signal: controller.signal,
    }))
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
    expect(page).toEqual({
      items: [
        { id: 1003, name: 'Whole Milk 1L', categoryName: 'Dairy', imageUrl: 'https://cdn.example.test/platform/products/1003/milk.webp', needsPhoto: false, needsFeatures: false },
        { id: 1004, name: 'A2 Ghee 500ml', categoryName: 'Dairy', imageUrl: null, needsPhoto: true, needsFeatures: true },
      ],
      page: 0,
      pageSize: 10,
      totalElements: 18,
      totalPages: 2,
    })
  })

  it('leaves out a blank keyword and filters that are off', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(ok(DAIRY_PAGE))

    await platformProductsService.list({ categoryId: 12, page: 0, pageSize: 10, keyword: '  ', needsPhoto: false, needsFeatures: false })

    expect(get).toHaveBeenCalledWith('/v1/categories/12/products', expect.objectContaining({
      params: { pageNumber: 0, pageSize: 10 },
    }))
  })

  it('tolerates rows and paging with missing fields', async () => {
    vi.spyOn(getHttp(), 'get').mockResolvedValue(ok({
      result: [{ id: 7, name: 'Paneer' }, { name: 'No id' }, 'junk', { id: 8, name: 'Curd', image_path: ' ', features_count: '2' }],
    }))

    await expect(platformProductsService.list({ categoryId: 12, page: 0, pageSize: 10 })).resolves.toEqual({
      items: [
        { id: 7, name: 'Paneer', categoryName: null, imageUrl: null, needsPhoto: true, needsFeatures: true },
        { id: 8, name: 'Curd', categoryName: null, imageUrl: null, needsPhoto: true, needsFeatures: false },
      ],
      page: 0,
      pageSize: 10,
      totalElements: 2,
      totalPages: 1,
    })
  })

  it('passes on a backend error normalized', async () => {
    vi.spyOn(getHttp(), 'get').mockRejectedValue(apiErrorFromResponse(403, { success: false, user_message: 'Forbidden' }))
    await expect(platformProductsService.list({ categoryId: 12, page: 0, pageSize: 10 })).rejects.toMatchObject({ status: 403 })
  })
})

describe('platform product stats (live)', () => {
  it('reads the counts for one category', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(ok({ total_products: 18, needs_photo: 6, needs_features: 5 }))

    await expect(platformProductsService.getStats({ categoryId: 12 })).resolves.toEqual({
      total: 18,
      needsPhoto: 6,
      needsFeatures: 5,
    })
    expect(get).toHaveBeenCalledWith('/v1/categories/products/stats', expect.objectContaining({ params: { category_id: 12 } }))
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('reads the untyped response tolerantly: a missing or unusable count is null', async () => {
    vi.spyOn(getHttp(), 'get').mockResolvedValue(ok({ total_products: '18', needs_photo: -1 }))
    await expect(platformProductsService.getStats({})).resolves.toEqual({ total: 18, needsPhoto: null, needsFeatures: null })

    vi.spyOn(getHttp(), 'get').mockResolvedValue(ok(null))
    await expect(platformProductsService.getStats({})).resolves.toEqual({ total: null, needsPhoto: null, needsFeatures: null })
  })
})

describe('platform products (demo)', () => {
  beforeEach(() => { live = false })

  it('lists one sample category, paged, with the stats following it', async () => {
    const get = vi.spyOn(getHttp(), 'get')
    const first = await platformProductsService.list({ categoryId: 1, page: 0, pageSize: 5 })
    const stats = await platformProductsService.getStats({ categoryId: 1 })

    expect(get).not.toHaveBeenCalled()
    expect(first.items.length).toBe(5)
    expect(first.totalElements).toBe(stats.total)
    expect(first.totalPages).toBe(Math.ceil((stats.total ?? 0) / 5))
    expect(new Set(first.items.map((item) => item.categoryName)).size).toBe(1)
  })

  it('filters by keyword, needs photo and needs features like the live API', async () => {
    const all = await platformProductsService.list({ categoryId: 1, page: 0, pageSize: 100 })
    const stats = await platformProductsService.getStats({ categoryId: 1 })
    const needPhoto = await platformProductsService.list({ categoryId: 1, page: 0, pageSize: 100, needsPhoto: true })
    const needFeatures = await platformProductsService.list({ categoryId: 1, page: 0, pageSize: 100, needsFeatures: true })

    expect(needPhoto.items.every((item) => item.needsPhoto)).toBe(true)
    expect(needPhoto.totalElements).toBe(stats.needsPhoto)
    expect(needFeatures.items.every((item) => item.needsFeatures)).toBe(true)
    expect(needFeatures.totalElements).toBe(stats.needsFeatures)

    const name = all.items[0].name
    const found = await platformProductsService.list({ categoryId: 1, page: 0, pageSize: 100, keyword: name.slice(0, 4).toUpperCase() })
    expect(found.items.map((item) => item.name)).toContain(name)
    expect(found.items.every((item) => item.name.toLowerCase().includes(name.slice(0, 4).toLowerCase()))).toBe(true)
  })

  it('counts the whole sample catalog without a category', async () => {
    const one = await platformProductsService.getStats({ categoryId: 1 })
    const whole = await platformProductsService.getStats({})
    expect(whole.total).toBeGreaterThan(one.total ?? 0)
  })
})
