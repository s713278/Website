import type { MarketSort } from './market-discovery'

const STORAGE_KEY = 'md-market-filters'

export type MarketListFilters = {
  takingOrders: boolean
  deliversHere: boolean
  sort: MarketSort
}

const DEFAULT_FILTERS: MarketListFilters = {
  takingOrders: true,
  deliversHere: true,
  sort: 'near',
}

function isSort(value: unknown): value is MarketSort {
  return value === 'near' || value === 'rating' || value === 'name'
}

/** Filters last chosen on the market list. The page unmounts when a shop opens. */
export function readMarketListFilters(): MarketListFilters {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_FILTERS
    const parsed = JSON.parse(raw) as Partial<MarketListFilters>
    return {
      takingOrders: typeof parsed.takingOrders === 'boolean' ? parsed.takingOrders : DEFAULT_FILTERS.takingOrders,
      deliversHere: typeof parsed.deliversHere === 'boolean' ? parsed.deliversHere : DEFAULT_FILTERS.deliversHere,
      sort: isSort(parsed.sort) ? parsed.sort : DEFAULT_FILTERS.sort,
    }
  } catch {
    return DEFAULT_FILTERS
  }
}

export function saveMarketListFilters(filters: MarketListFilters) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(filters))
}

const SEARCH_KEY = 'md-market-search'

/** Shop name last sent by Find shops. Missing means the shops list has not been requested. */
export function readMarketShopSearch(): string | null {
  try {
    const raw = sessionStorage.getItem(SEARCH_KEY)
    if (raw == null) return null
    const parsed = JSON.parse(raw) as { keyword?: unknown }
    return typeof parsed.keyword === 'string' ? parsed.keyword : ''
  } catch {
    return null
  }
}

export function saveMarketShopSearch(keyword: string) {
  sessionStorage.setItem(SEARCH_KEY, JSON.stringify({ keyword }))
}

export function clearMarketShopSearch() {
  sessionStorage.removeItem(SEARCH_KEY)
}
