import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getHttp } from '@mithra/api-client'
import { platformCategoriesService } from './platform-categories.service'

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))
vi.mock('./demo-delay', () => ({ demoDelay: () => Promise.resolve() }))
beforeEach(() => { live = true })
afterEach(() => vi.restoreAllMocks())

function page(result: unknown[], pageNumber: number, lastPage: boolean) {
  return { data: { success: true, data: { result, page_number: pageNumber, page_size: 2, total_elements: 3, total_pages: 2, last_page: lastPage } } }
}

describe('platform categories (live)', () => {
  it('reads every page of categories, authenticated, for the category picker', async () => {
    const get = vi.spyOn(getHttp(), 'get')
      .mockResolvedValueOnce(page([
        { id: 12, name: 'Dairy', business_type: 'Grocery', business_type_id: 3, image_path: 'https://cdn.example.test/c/12.webp', description: 'Milk and more' },
        { id: 13, name: 'Bakery', business_type_id: 3 },
      ], 0, false))
      .mockResolvedValueOnce(page([{ id: 14, name: 'Spices' }, { name: 'No id' }], 1, true))

    const categories = await platformCategoriesService.listAll()

    expect(categories).toEqual([
      { id: 12, name: 'Dairy', businessType: 'Grocery', businessTypeId: 3, imageUrl: 'https://cdn.example.test/c/12.webp', description: 'Milk and more' },
      { id: 13, name: 'Bakery', businessType: null, businessTypeId: 3, imageUrl: null, description: null },
      { id: 14, name: 'Spices', businessType: null, businessTypeId: null, imageUrl: null, description: null },
    ])
    expect(get).toHaveBeenNthCalledWith(1, '/v1/categories/', expect.objectContaining({ params: expect.objectContaining({ pageNumber: 0 }) }))
    expect(get).toHaveBeenNthCalledWith(2, '/v1/categories/', expect.objectContaining({ params: expect.objectContaining({ pageNumber: 1 }) }))
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('reads one page of categories, filtered to a business type', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValueOnce({
      data: { success: true, data: { result: [{ id: 12, name: 'Dairy', business_type_id: 3 }], page_number: 1, page_size: 25, total_elements: 26, total_pages: 2 } },
    })

    const read = await platformCategoriesService.list({ page: 1, pageSize: 25, businessTypeId: 3 })

    expect(read).toEqual({
      items: [{ id: 12, name: 'Dairy', businessType: null, businessTypeId: 3, imageUrl: null, description: null }],
      page: 1,
      pageSize: 25,
      totalElements: 26,
      totalPages: 2,
    })
    expect(get).toHaveBeenCalledWith('/v1/categories/', expect.objectContaining({
      params: { pageNumber: 1, pageSize: 25, business_type_id: 3 },
    }))
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('leaves the business type out when listing every category', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValueOnce(page([], 0, true))
    await platformCategoriesService.list({ page: 0, pageSize: 10 })
    expect(get).toHaveBeenCalledWith('/v1/categories/', expect.objectContaining({ params: { pageNumber: 0, pageSize: 10 } }))
  })

  it('counts every category from the list total, reading one row', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValueOnce({
      data: { success: true, data: { result: [{ id: 12, name: 'Dairy' }], page_number: 0, page_size: 1, total_elements: 37, total_pages: 37 } },
    })

    expect(await platformCategoriesService.getTotal()).toBe(37)
    expect(get).toHaveBeenCalledWith('/v1/categories/', expect.objectContaining({ params: { pageNumber: 0, pageSize: 1 } }))
  })

  it('answers no category total when the list does not give one, never the rows it holds', async () => {
    vi.spyOn(getHttp(), 'get').mockResolvedValueOnce({ data: { success: true, data: { result: [{ id: 12, name: 'Dairy' }] } } })
    expect(await platformCategoriesService.getTotal()).toBeNull()
  })

  it('lists every business type, page by page', async () => {
    const get = vi.spyOn(getHttp(), 'get')
      .mockResolvedValueOnce({ data: { success: true, data: { result: [{ id: 1, type: 'Home Foods' }, { id: 2 }], page_number: 0, total_pages: 2 } } })
      .mockResolvedValueOnce({ data: { success: true, data: { result: [{ id: 3, type: 'Grocery' }], page_number: 1, total_pages: 2 } } })

    expect(await platformCategoriesService.listBusinessTypes()).toEqual([
      { id: 1, name: 'Home Foods' },
      { id: 3, name: 'Grocery' },
    ])
    expect(get).toHaveBeenNthCalledWith(1, '/v1/business-types/', expect.objectContaining({ params: expect.objectContaining({ pageNumber: 0 }) }))
    expect(get).toHaveBeenNthCalledWith(2, '/v1/business-types/', expect.objectContaining({ params: expect.objectContaining({ pageNumber: 1 }) }))
  })

  it('reads one category, authenticated', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValueOnce({
      data: { success: true, data: { id: 12, name: 'Dairy', business_type: 'Grocery', business_type_id: 3, icon: 'dairy-icon', description: 'Milk' } },
    })

    expect(await platformCategoriesService.get(12)).toMatchObject({ id: 12, name: 'Dairy', businessTypeId: 3, icon: 'dairy-icon', description: 'Milk' })
    expect(get).toHaveBeenCalledWith('/v1/categories/12', expect.anything())
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('uploads the image as a multipart file and answers with the new image URL', async () => {
    const post = vi.spyOn(getHttp(), 'post').mockResolvedValueOnce({
      data: { success: true, data: { message: 'Category image uploaded successfully', image_url: 'https://cdn.example.test/c/12/new.webp', image_type: 'CATEGORY', reference_id: 12 } },
    })
    const file = new File(['x'], 'dairy.webp', { type: 'image/webp' })

    expect(await platformCategoriesService.uploadImage(12, file)).toBe('https://cdn.example.test/c/12/new.webp')
    const [url, body] = post.mock.calls[0]
    expect(url).toBe('/v1/catalog/categories/12/image')
    expect((body as FormData).get('file')).toBe(file)
  })

  it('saves the description with the loaded name, business type and icon, and never the image', async () => {
    const patch = vi.spyOn(getHttp(), 'patch').mockResolvedValueOnce({ data: { success: true, data: null } })

    await platformCategoriesService.saveDescription(
      { id: 12, name: 'Dairy', businessType: 'Grocery', businessTypeId: 3, imageUrl: 'https://cdn.example.test/c/12.webp', description: 'Milk', icon: 'dairy-icon' },
      'Milk, curd and ghee',
    )

    expect(patch).toHaveBeenCalledWith('/v1/categories/12', {
      name: 'Dairy',
      business_type_id: 3,
      icon: 'dairy-icon',
      description: 'Milk, curd and ghee',
    }, expect.anything())
  })

  it('leaves out an icon the category does not have', async () => {
    const patch = vi.spyOn(getHttp(), 'patch').mockResolvedValueOnce({ data: { success: true, data: null } })
    await platformCategoriesService.saveDescription(
      { id: 12, name: 'Dairy', businessType: null, businessTypeId: 3, imageUrl: null, description: null, icon: null },
      'Milk',
    )
    expect(patch.mock.calls[0][1]).toEqual({ name: 'Dairy', business_type_id: 3, description: 'Milk' })
  })

  it('refuses to save a category whose business type it could not read', async () => {
    const patch = vi.spyOn(getHttp(), 'patch')
    await expect(platformCategoriesService.saveDescription(
      { id: 12, name: 'Dairy', businessType: null, businessTypeId: null, imageUrl: null, description: null, icon: null },
      'Milk',
    )).rejects.toThrow()
    expect(patch).not.toHaveBeenCalled()
  })
})

describe('platform categories (demo)', () => {
  beforeEach(() => { live = false })

  it('lists the sample categories without the network', async () => {
    const get = vi.spyOn(getHttp(), 'get')
    const categories = await platformCategoriesService.listAll()
    expect(get).not.toHaveBeenCalled()
    expect(categories.length).toBeGreaterThan(1)
    expect(categories[0]).toMatchObject({ id: 1 })
  })

  it('pages and filters the sample categories by business type', async () => {
    const homeFoods = await platformCategoriesService.list({ page: 0, pageSize: 1, businessTypeId: 1 })
    expect(homeFoods.items.map((item) => item.name)).toEqual(['Pickles'])
    expect(homeFoods).toMatchObject({ totalElements: 2, totalPages: 2 })
  })

  it('lists the sample business types', async () => {
    expect(await platformCategoriesService.listBusinessTypes()).toEqual([
      { id: 1, name: 'Home Foods' },
      { id: 2, name: 'Grocery' },
    ])
  })

  it('keeps a saved description for the rest of the visit, and the name and business type unchanged', async () => {
    const before = await platformCategoriesService.get(3)
    await platformCategoriesService.saveDescription(before, 'Fresh milk, curd and ghee.')
    expect(await platformCategoriesService.get(3)).toEqual({ ...before, description: 'Fresh milk, curd and ghee.' })
  })
})
