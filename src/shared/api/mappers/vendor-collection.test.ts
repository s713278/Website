import { describe, expect, it } from 'vitest'
import { mapAreaCategories, mapCategories, mapShopDiscoveryStore, mapVendorTheme, mapVendorToStore, vendorCollectionRows } from './vendor'

/**
 * Vendor collection endpoints answer in two different shapes, and the dashboard read the
 * wrong one. `GET /v1/vendors/{id}/products` returns `data: []`, but
 * `GET /v1/vendors/{id}/orders/` returns a paginated container —
 * `data: { result: [], page_number, page_size, total_elements, total_pages, last_page }`.
 *
 * Testing `Array.isArray` on the container is always false, so every order silently
 * vanished and the dashboard reported zero open orders and zero revenue however many
 * orders existed. Both shapes verified live on 2026-09-04.
 *
 * `mappers/vendor-dashboard.ts` calls this same function, so these cases guard the live
 * dashboard read rather than an unused sibling.
 */
describe('vendorCollectionRows', () => {
  it('reads a bare array, the shape /products returns', () => {
    expect(vendorCollectionRows([{ id: 1 }, { id: 2 }])).toEqual([{ id: 1 }, { id: 2 }])
  })

  it('reads the paginated container, the shape /orders/ returns', () => {
    const page = {
      result: [{ id: 1, status: 'PENDING' }],
      page_number: 0,
      page_size: 20,
      total_elements: 1,
      total_pages: 1,
      last_page: true,
    }
    expect(vendorCollectionRows(page)).toEqual([{ id: 1, status: 'PENDING' }])
  })

  it("reads Spring's `content` container", () => {
    expect(vendorCollectionRows({ content: [{ id: 3 }], totalPages: 1 })).toEqual([{ id: 3 }])
  })

  it('returns nothing for an empty page rather than the container itself', () => {
    expect(vendorCollectionRows({ result: [], page_number: 0, last_page: true })).toEqual([])
  })

  it('drops non-object rows instead of passing them to a field read', () => {
    expect(vendorCollectionRows([{ id: 1 }, null, 'nope', 7])).toEqual([{ id: 1 }])
  })

  it('degrades to empty on an unrecognized shape rather than throwing', () => {
    // The dashboard must still render if orders come back oddly; it is one tile, not the page.
    expect(vendorCollectionRows({ unexpected: true })).toEqual([])
    expect(vendorCollectionRows(null)).toEqual([])
    expect(vendorCollectionRows('nope')).toEqual([])
    expect(vendorCollectionRows(undefined)).toEqual([])
  })
})

describe('mapVendorToStore contact fields', () => {
  it('maps documented WhatsApp numbers and location', () => {
    const store = mapVendorToStore({
      vendor_id: 91,
      business_name: "Geeta's Kitchen",
      business_location: 'Hyderabad, Telangana',
      order_whatsapp_number: '+919912149049',
      support_whatsapp_number: '+919900000000',
    })
    expect(store.location).toBe('Hyderabad, Telangana')
    expect(store.phone).toBe('+919912149049')
    expect(store.supportWhatsapp).toBe('+919900000000')
  })
})

describe('mapVendorTheme', () => {
  const OLD = 'https://cdn.example/old-logo.png'
  const NEW = 'https://cdn.example/new-logo.png'

  it('shows the uploaded logo over the copy the last storefront save left in the theme', () => {
    expect(mapVendorTheme({ thumbnail_image: NEW, theme: { logo_image: OLD } })?.logoImage).toBe(NEW)
    expect(mapVendorTheme({ theme: { logo_image: OLD } })?.logoImage).toBe(OLD)
  })
})

describe('mapShopDiscoveryStore', () => {
  it('reads a Find shops row: category list and distance in meters', () => {
    const store = mapShopDiscoveryStore({
      id: 91,
      vendor_id: 91,
      business_name: 'Mirdoddi Farm Fresh',
      status: 'ACTIVE',
      category: ['Vegetables', 'Fruits'],
      distance_meters: 1842.5,
      thumbnail_image: 'https://cdn.example/thumb.jpg',
      slug_name: 'mithra-test-store-394',
    })
    expect(store.id).toBe('91')
    expect(store.slug).toBe('mithra-test-store-394')
    expect(store.name).toBe('Mirdoddi Farm Fresh')
    expect(store.category).toBe('Vegetables, Fruits')
    expect(store.distanceKm).toBeCloseTo(1.8425)
    expect(store.rating).toBe(0)
    expect(store.takingOrders).toBeUndefined()
    expect(store.image).toContain('https://cdn.example/thumb.jpg')
  })
})

describe('mapAreaCategories', () => {
  it('reads the live category row of name and id', () => {
    expect(mapAreaCategories([{ name: 'Fresh Seafood', id: 3, image_path: 'string' }])).toEqual([
      { id: 3, label: 'Fresh Seafood' },
    ])
    expect(
      mapAreaCategories([
        {
          name: 'Fresh Milk',
          id: 117,
          image_path: 'string',
          icon: 'https://api.iconify.design/mdi/bottle-tonic.svg',
        },
      ]),
    ).toEqual([
      { id: 117, label: 'Fresh Milk', icon: 'https://api.iconify.design/mdi/bottle-tonic.svg' },
    ])
  })

  it('reads an area category list and keeps only rows that can filter shops', () => {
    expect(
      mapAreaCategories({
        result: [
          { category_id: 102, category_name: 'Milk' },
          { name: 'Missing id' },
        ],
      }),
    ).toEqual([{ id: 102, label: 'Milk' }])
  })
})

describe('mapCategories', () => {
  it('uses icon for the chip and keeps image_path off the icon field', () => {
    expect(
      mapCategories([
        {
          id: 152,
          name: 'Pickles',
          image_path:
            'https://mithradirect-s3-ap-south-2.s3.ap-south-2.amazonaws.com/catalog/traditional/traditional-pickles/mango-pickle.webp',
          icon: 'https://img.icons8.com/external-isometric-vectorslab/68/external-Jam-Bottle-china-new-year-isometric-vectorslab-3.png',
        },
        {
          id: 153,
          name: 'Spice Powders',
          image_path:
            'https://mithradirect-s3-ap-south-2.s3.ap-south-2.amazonaws.com/catalog/traditional/traditional-spice-powders/karam-podi.webp',
          icon: 'https://img.icons8.com/3d-fluency/94/chili-pepper.png',
        },
      ]),
    ).toEqual([
      {
        label: 'Pickles',
        categoryId: 152,
        icon: 'https://img.icons8.com/external-isometric-vectorslab/68/external-Jam-Bottle-china-new-year-isometric-vectorslab-3.png',
        imagePath:
          'https://mithradirect-s3-ap-south-2.s3.ap-south-2.amazonaws.com/catalog/traditional/traditional-pickles/mango-pickle.webp',
      },
      {
        label: 'Spice Powders',
        categoryId: 153,
        icon: 'https://img.icons8.com/3d-fluency/94/chili-pepper.png',
        imagePath:
          'https://mithradirect-s3-ap-south-2.s3.ap-south-2.amazonaws.com/catalog/traditional/traditional-spice-powders/karam-podi.webp',
      },
    ])
  })
})
