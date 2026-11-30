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
})
