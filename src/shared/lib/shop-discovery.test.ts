import { describe, expect, it } from 'vitest'
import { neighbourhoodShopParams } from './shop-discovery'

const location = {
  serviceArea: 'Vadodara',
  latitude: 22.2917755,
  longitude: 73.20670125,
  label: 'Vadodara',
}

describe('neighbourhoodShopParams', () => {
  it('sends the area and the two toggles when the page first opens', () => {
    expect(
      neighbourhoodShopParams({
        location,
        keyword: '',
        categoryId: 'all',
        takingOrders: true,
        deliversHere: true,
        sort: 'near',
      }),
    ).toEqual({
      service_area: 'Vadodara',
      latitude: 22.2917755,
      longitude: 73.20670125,
      taking_orders: true,
      delivers_here: true,
      sort: 'distance',
      page_number: 0,
      page_size: 20,
    })
  })

  it('adds keyword only after two characters', () => {
    const one = neighbourhoodShopParams({
      location,
      keyword: 'p',
      categoryId: 'all',
      takingOrders: true,
      deliversHere: true,
      sort: 'near',
    })
    expect(one.keyword).toBeUndefined()
    const two = neighbourhoodShopParams({
      location,
      keyword: ' pi ',
      categoryId: 'all',
      takingOrders: true,
      deliversHere: true,
      sort: 'near',
    })
    expect(two.keyword).toBe('pi')
  })

  it('sends a numeric chip as category_id and a name chip as category_name', () => {
    expect(
      neighbourhoodShopParams({
        location,
        keyword: '',
        categoryId: 102,
        takingOrders: true,
        deliversHere: false,
        sort: 'name',
      }),
    ).toMatchObject({ category_id: 102, delivers_here: false, sort: 'name' })
    const named = neighbourhoodShopParams({
      location,
      keyword: '',
      categoryId: 'Dairy',
      takingOrders: false,
      deliversHere: true,
      sort: 'rating',
    })
    expect(named.category_name).toBe('Dairy')
    expect(named.category_id).toBeUndefined()
    expect(named.taking_orders).toBe(false)
    expect(named.sort).toBeUndefined()
  })

  it('leaves the place off an every-city browse', () => {
    expect(
      neighbourhoodShopParams({
        location,
        keyword: '',
        categoryId: 'all',
        takingOrders: false,
        deliversHere: false,
        sort: 'name',
        exploreAll: true,
      }),
    ).toEqual({
      taking_orders: false,
      delivers_here: false,
      sort: 'name',
      page_number: 0,
      page_size: 50,
    })
  })

  it('sends the chosen sort on an every-city browse', () => {
    const browse = {
      location,
      keyword: '',
      categoryId: 'all' as const,
      takingOrders: false,
      deliversHere: false,
      exploreAll: true,
    }
    expect(neighbourhoodShopParams({ ...browse, sort: 'near' }).sort).toBe('distance')
    expect(neighbourhoodShopParams({ ...browse, sort: 'name' }).sort).toBe('name')
    expect(neighbourhoodShopParams({ ...browse, sort: 'rating' }).sort).toBeUndefined()
  })
})
