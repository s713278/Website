import type { CustomerLocation } from './customer-location'
import { isSearchApiReady } from './search-query'

export type ShopDiscoveryInput = {
  location: CustomerLocation
  keyword: string
  /** `all`, a numeric `category_id`, or a `category_name` from the loaded chips. */
  categoryId: string | number
  takingOrders: boolean
  deliversHere: boolean
  /** Page sort. `rating` has no server value, so the query omits `sort`. */
  sort: 'near' | 'rating' | 'name'
  /** Shops in every city. The last place is remembered for Clear filters and is not sent. */
  exploreAll?: boolean
}

/**
 * Query for public `GET /v1/vendors/shops`.
 * The checked-in OpenAPI snapshot does not list this path yet. QA documents it as
 * `searchShops`: service_area, latitude, longitude, category_id, category_name,
 * keyword, taking_orders, delivers_here, sort (distance | name | newest), page.
 */
export function neighbourhoodShopParams(input: ShopDiscoveryInput): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {
    page_number: 0,
    page_size: input.exploreAll ? 50 : 20,
  }
  if (input.exploreAll) {
    // Every city. The checkboxes are the request: both off is what returns this catalogue.
    params.taking_orders = input.takingOrders
    params.delivers_here = input.deliversHere
  } else {
    params.service_area = input.location.serviceArea
    params.latitude = input.location.latitude
    params.longitude = input.location.longitude
    params.taking_orders = input.takingOrders
    params.delivers_here = input.deliversHere
  }
  const keyword = input.keyword.trim()
  if (isSearchApiReady(keyword)) params.keyword = keyword
  if (typeof input.categoryId === 'number') params.category_id = input.categoryId
  else if (input.categoryId !== 'all' && input.categoryId.trim()) params.category_name = input.categoryId.trim()
  if (input.sort === 'near') params.sort = 'distance'
  else if (input.sort === 'name') params.sort = 'name'
  return params
}
