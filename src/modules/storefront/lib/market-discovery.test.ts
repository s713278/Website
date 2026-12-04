import { describe, expect, it } from 'vitest'
import type { Store } from '@/modules/storefront/types'
import { filterMarketShops, shopCategoryChips, sortMarketShops } from './market-discovery'

function shop(overrides: Partial<Store> & Pick<Store, 'id' | 'name'>): Store {
  return {
    category: '',
    rating: 4,
    etaMins: 30,
    distanceKm: 2,
    image: '',
    products: [],
    ...overrides,
  }
}

describe('filterMarketShops', () => {
  const shops = [
    shop({
      id: 'a',
      name: 'Anitha Homemade Pickles',
      category: 'Homemade',
      distanceKm: 2,
      products: [{ id: 'p', name: 'Mango Pickle', description: '', price: 40, veg: true }],
    }),
    shop({ id: 'b', name: 'Night Owl Burgers', category: 'Burgers', distanceKm: 1, rating: 4.2 }),
    shop({
      id: 'c',
      name: 'Closed Kitchen',
      category: 'Home food',
      subscriptionStatus: 'HALTED',
      fulfillment: { homeDeliveryAvailable: false, storePickupAvailable: true },
    }),
  ]

  it('keeps shops whose own words match the category', () => {
    const picked = filterMarketShops(shops, { categoryId: 'pickles', takingOrders: true, deliversHere: true })
    expect(picked.map((item) => item.id)).toEqual(['a'])
  })

  it('drops a closed shop when Taking orders is on, and a pickup-only shop when Delivers here is on', () => {
    expect(
      filterMarketShops(shops, { categoryId: 'all', takingOrders: true, deliversHere: true }).map((item) => item.id),
    ).toEqual(['a', 'b'])
    expect(
      filterMarketShops(shops, { categoryId: 'all', takingOrders: false, deliversHere: false }).map((item) => item.id),
    ).toEqual(['a', 'b', 'c'])
  })

  it('leaves a live category id to the shop request', () => {
    const picked = filterMarketShops(shops, { categoryId: 102, takingOrders: true, deliversHere: true })
    expect(picked.map((item) => item.id)).toEqual(['a', 'b'])
  })

  it('builds chips from the categories on the loaded shops', () => {
    expect(shopCategoryChips(shops).map((item) => item.label)).toEqual(['Burgers', 'Home food', 'Homemade'])
  })

  it('keeps only shops in the selected category name', () => {
    const picked = filterMarketShops(shops, { categoryId: 'Burgers', takingOrders: true, deliversHere: true })
    expect(picked.map((item) => item.id)).toEqual(['b'])
  })
})

describe('sortMarketShops', () => {
  const shops = [
    shop({ id: 'far', name: 'Far Shop', distanceKm: 5, rating: 4.9 }),
    shop({ id: 'near', name: 'Near Shop', distanceKm: 0.4, rating: 4.1 }),
  ]

  it('orders nearest first', () => {
    expect(sortMarketShops(shops, 'near').map((item) => item.id)).toEqual(['near', 'far'])
  })
})
