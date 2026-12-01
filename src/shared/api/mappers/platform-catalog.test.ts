import { describe, expect, it } from 'vitest'
import {
  mapPlatformBusinessType,
  mapPlatformCategory,
  mapPlatformCategoryDetails,
  mapPlatformPage,
} from './platform-catalog'

describe('mapPlatformPage', () => {
  it('reads the envelope’s page and drops rows without a usable id or name', () => {
    const page = mapPlatformPage({
      success: true,
      data: {
        result: [{ id: 12, name: 'Dairy' }, { id: 0, name: 'Zero' }, { name: 'No id' }, 'junk', { id: '13', name: 'Bakery' }],
        page_number: 2,
        page_size: 25,
        total_elements: 53,
        total_pages: 3,
      },
    }, mapPlatformCategory, { page: 0, pageSize: 10 })

    expect(page.items.map((item) => item.name)).toEqual(['Dairy', 'Bakery'])
    expect(page).toMatchObject({ page: 2, pageSize: 25, totalElements: 53, totalPages: 3 })
  })

  it('falls back to the request’s page and size, and counts what it holds, when paging is missing', () => {
    const page = mapPlatformPage({ data: { result: [{ id: 1, name: 'Pickles' }] } }, mapPlatformCategory, { page: 4, pageSize: 10 })
    expect(page).toEqual({ items: [expect.objectContaining({ id: 1 })], page: 4, pageSize: 10, totalElements: 1, totalPages: 1 })
  })

  it('reads an unusable payload as an empty page', () => {
    expect(mapPlatformPage(null, mapPlatformCategory, { page: 0, pageSize: 10 })).toEqual({
      items: [],
      page: 0,
      pageSize: 10,
      totalElements: 0,
      totalPages: 1,
    })
  })
})

describe('mapPlatformCategory', () => {
  it('maps a category row, with missing or blank fields as null', () => {
    expect(mapPlatformCategory({
      id: 12,
      name: ' Dairy ',
      business_type: 'Grocery',
      business_type_id: 3,
      image_path: 'https://cdn.example.test/c/12.webp',
      description: '  ',
    })).toEqual({
      id: 12,
      name: 'Dairy',
      businessType: 'Grocery',
      businessTypeId: 3,
      imageUrl: 'https://cdn.example.test/c/12.webp',
      description: null,
    })
  })

  it('reads the business type the list answers under `type`', () => {
    expect(mapPlatformCategory({ id: 117, name: 'Fresh Milk', type: 'Dairy & Farm Fresh', business_type_id: 1 })?.businessType)
      .toBe('Dairy & Farm Fresh')
  })
})

describe('mapPlatformCategoryDetails', () => {
  it('reads one category from its envelope, keeping the icon a save must send back', () => {
    expect(mapPlatformCategoryDetails({
      success: true,
      data: { id: 12, name: 'Dairy', business_type: 'Grocery', business_type_id: 3, icon: 'dairy-icon', description: 'Milk' },
    })).toEqual({
      id: 12,
      name: 'Dairy',
      businessType: 'Grocery',
      businessTypeId: 3,
      imageUrl: null,
      description: 'Milk',
      icon: 'dairy-icon',
    })
  })

  it('refuses a read without the category’s id or name', () => {
    expect(() => mapPlatformCategoryDetails({ data: { name: 'Dairy' } })).toThrow()
    expect(() => mapPlatformCategoryDetails({ data: null })).toThrow()
  })
})

describe('mapPlatformBusinessType', () => {
  it('names a business type by its `type`, and drops one without id or name', () => {
    expect(mapPlatformBusinessType({ id: 3, type: 'Grocery', icon: 'cart' })).toEqual({ id: 3, name: 'Grocery' })
    expect(mapPlatformBusinessType({ id: 3 })).toBeNull()
    expect(mapPlatformBusinessType({ type: 'Grocery' })).toBeNull()
  })
})
