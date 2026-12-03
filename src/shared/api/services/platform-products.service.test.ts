import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiErrorFromResponse, getHttp } from '@mithra/api-client'
import { resetDemoPlatformCatalog } from '../fixtures/platform-catalog'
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

describe('platform product editing (demo)', () => {
  beforeEach(() => { live = false })
  afterEach(() => resetDemoPlatformCatalog())

  it('saves into the sample catalog, so the next read, row and counts follow', async () => {
    const before = await platformProductsService.getStats({ categoryId: 1 })
    const [tomato] = (await platformProductsService.list({ categoryId: 1, page: 0, pageSize: 100, keyword: 'Tomato' })).items
    expect(tomato.needsFeatures).toBe(true)

    await platformProductsService.saveDetails(1, tomato.id, {
      description: 'Sun-dried tomatoes.',
      features: [{ label: 'Shelf life', detail: '3 months' }],
    })

    await expect(platformProductsService.getDetails(1, tomato.id)).resolves.toMatchObject({
      description: 'Sun-dried tomatoes.',
      features: [{ label: 'Shelf life', detail: '3 months' }],
    })
    const [after] = (await platformProductsService.list({ categoryId: 1, page: 0, pageSize: 100, keyword: 'Tomato' })).items
    expect(after.needsFeatures).toBe(false)
    expect((await platformProductsService.getStats({ categoryId: 1 })).needsFeatures).toBe((before.needsFeatures ?? 0) - 1)

    await platformProductsService.saveDetails(1, tomato.id, { features: [] })
    await expect(platformProductsService.getDetails(1, tomato.id)).resolves.toMatchObject({ features: [] })
  })

  it('uploads a photo into the sample catalog, and a reset restores it', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:demo-photo')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const [tomato] = (await platformProductsService.list({ categoryId: 1, page: 0, pageSize: 100, keyword: 'Tomato' })).items

    await expect(platformProductsService.uploadPhoto(tomato.id, new File(['x'], 't.png', { type: 'image/png' }))).resolves.toBe('blob:demo-photo')
    await expect(platformProductsService.getDetails(1, tomato.id)).resolves.toMatchObject({ imageUrl: 'blob:demo-photo' })

    resetDemoPlatformCatalog()
    await expect(platformProductsService.getDetails(1, tomato.id)).resolves.toMatchObject({ imageUrl: null })
  })

  it('offers a sample product with list-shaped features', async () => {
    const all = await platformProductsService.list({ categoryId: 2, page: 0, pageSize: 100 })
    const details = await Promise.all(all.items.map((item) => platformProductsService.getDetails(2, item.id)))
    expect(details.some((entry) => entry.features.length > 0 && entry.features.every((feature) => feature.label === ''))).toBe(true)
  })
})

describe('platform product details (live)', () => {
  it('reads one product authenticated, with its photo, description and map-shaped features in order', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(ok({
      id: 1003,
      name: 'Whole Milk 1L',
      image_path: 'https://cdn.example.test/platform/products/1003/milk.webp',
      description: 'Fresh whole milk',
      features_map: { Brand: 'MithraDirect', 'Shelf Life': '5 days' },
      features_type: 'map',
    }))
    const controller = new AbortController()

    await expect(platformProductsService.getDetails(12, 1003, { signal: controller.signal })).resolves.toEqual({
      description: 'Fresh whole milk',
      imageUrl: 'https://cdn.example.test/platform/products/1003/milk.webp',
      features: [
        { label: 'Brand', detail: 'MithraDirect' },
        { label: 'Shelf Life', detail: '5 days' },
      ],
    })
    expect(get).toHaveBeenCalledWith('/v1/categories/12/products/1003', expect.objectContaining({ signal: controller.signal }))
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('opens list-shaped features as unlabelled rows, and a product without features or text as empty', async () => {
    vi.spyOn(getHttp(), 'get').mockResolvedValue(ok({
      id: 7,
      features_map: ['Stone-ground', 'No colour'],
      features_type: 'list',
      features_list: ['Stone-ground', 'No colour'],
    }))
    await expect(platformProductsService.getDetails(12, 7)).resolves.toEqual({
      description: '',
      imageUrl: null,
      features: [
        { label: '', detail: 'Stone-ground' },
        { label: '', detail: 'No colour' },
      ],
    })

    vi.spyOn(getHttp(), 'get').mockResolvedValue(ok({ id: 8, name: 'Curd', image_path: '  ' }))
    await expect(platformProductsService.getDetails(12, 8)).resolves.toEqual({ description: '', imageUrl: null, features: [] })
  })
})

describe('platform product save (live)', () => {
  it('sends only the changed parts, features as a Label → Detail object in row order', async () => {
    const patch = vi.spyOn(getHttp(), 'patch').mockResolvedValue(ok('Product updated successfully.'))

    await platformProductsService.saveDetails(12, 1003, { description: 'Fresh whole milk from local farms' })
    await platformProductsService.saveDetails(12, 1003, {
      features: [
        { label: 'Storage', detail: 'Refrigerate' },
        { label: 'Brand', detail: 'MithraDirect' },
      ],
    })

    expect(patch).toHaveBeenNthCalledWith(1, '/v1/categories/12/products/1003', { description: 'Fresh whole milk from local farms' }, expect.anything())
    expect(patch).toHaveBeenNthCalledWith(2, '/v1/categories/12/products/1003', {
      features: { Storage: 'Refrigerate', Brand: 'MithraDirect' },
    }, expect.anything())
    expect(Object.keys(patch.mock.calls[1][1] as object)).toEqual(['features'])
    expect(JSON.stringify(Object.keys((patch.mock.calls[1][1] as { features: object }).features))).toBe('["Storage","Brand"]')
  })

  it('clears every feature with an empty set, and never sends the photo path', async () => {
    const patch = vi.spyOn(getHttp(), 'patch').mockResolvedValue(ok('Product updated successfully.'))

    await platformProductsService.saveDetails(12, 1003, { description: '', features: [] })

    expect(patch).toHaveBeenCalledWith('/v1/categories/12/products/1003', { description: '', features: {} }, expect.anything())
    expect(patch.mock.calls[0][1]).not.toHaveProperty('image_path')
  })

  it('passes on a rejected save normalized', async () => {
    vi.spyOn(getHttp(), 'patch').mockRejectedValue(apiErrorFromResponse(400, { success: false, user_message: 'Features are too large' }))
    await expect(platformProductsService.saveDetails(12, 1003, { features: [] })).rejects.toMatchObject({ status: 400 })
  })
})

describe('platform product photo upload (live)', () => {
  it('posts the file as multipart `file` by platform product id and returns the new photo URL', async () => {
    const url = 'https://cdn.example.test/platform/products/1003/farm_stay_a1b2c3d4.webp'
    const post = vi.spyOn(getHttp(), 'post').mockResolvedValue(ok({
      message: 'Product image uploaded successfully',
      image_url: url,
      image_type: 'CATALOG_PRODUCT',
      reference_id: 1003,
    }))
    const file = new File(['x'], 'milk.webp', { type: 'image/webp' })

    await expect(platformProductsService.uploadPhoto(1003, file)).resolves.toBe(url)

    expect(post.mock.calls[0][0]).toBe('/v1/catalog/products/1003/image')
    const body = post.mock.calls[0][1] as FormData
    expect(body).toBeInstanceOf(FormData)
    expect(body.get('file')).toBe(file)
    expect(post.mock.calls[0][2]).not.toHaveProperty('skipAuth', true)
  })

  it('fails when the upload answers without a photo URL', async () => {
    vi.spyOn(getHttp(), 'post').mockResolvedValue(ok({ message: 'Product image uploaded successfully' }))
    await expect(platformProductsService.uploadPhoto(1003, new File(['x'], 'a.png', { type: 'image/png' }))).rejects.toThrow()
  })
})
