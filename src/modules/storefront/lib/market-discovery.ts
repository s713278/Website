import type { Store } from '@/modules/storefront/types'

/** Shop categories from the Neighbourhood Market reference. Matching uses the shop's own text. */
export const MARKET_CATEGORIES = [
  { id: 'all', label: 'All shops', icon: '🏪', match: null },
  { id: 'home-food', label: 'Home food', icon: '🍲', match: /food|kitchen|thali|tiffin|meal|homemade|burger/i },
  { id: 'dairy', label: 'Dairy & farm', icon: '🥛', match: /dairy|milk|farm/i },
  { id: 'pickles', label: 'Pickles & preserves', icon: '🫙', match: /pickle|preserve/i },
  { id: 'bakery', label: 'Bakery', icon: '🍞', match: /bakery|bread/i },
  { id: 'produce', label: 'Fresh produce', icon: '🥬', match: /produce|green|vegetable/i },
  { id: 'crafts', label: 'Handmade', icon: '🧶', match: /craft|handmade|handloom/i },
] as const

export type MarketCategoryId = (typeof MARKET_CATEGORIES)[number]['id']
export type MarketCategoryFilter = string | number
export type MarketSort = 'near' | 'rating' | 'name'

const CLOSED = new Set(['HALTED', 'CANCELLED', 'EXPIRED'])

export function shopTakesOrders(store: Store): boolean {
  const status = store.subscriptionStatus?.toUpperCase()
  return !status || !CLOSED.has(status)
}

/** A shop with no fulfillment record still shows under Delivers here. */
export function shopDelivers(store: Store): boolean {
  if (!store.fulfillment) return true
  return store.fulfillment.homeDeliveryAvailable
}

function haystack(store: Store): string {
  return [
    store.name,
    store.category,
    store.tagline,
    store.location,
    ...store.products.map((product) => product.name),
  ]
    .filter(Boolean)
    .join(' ')
}

function categoryLabels(store: Store): string[] {
  return store.category.split(/[·,]/).map((part) => part.trim()).filter(Boolean)
}

/** Category chips that match the shops already loaded for this area. */
export function shopCategoryChips(stores: Store[]): { id: string; label: string }[] {
  const seen = new Set<string>()
  const chips: { id: string; label: string }[] = []
  for (const store of stores) {
    const place = store.location?.trim().toLowerCase()
    for (const label of categoryLabels(store)) {
      const key = label.toLowerCase()
      if (seen.has(key) || key === place) continue
      seen.add(key)
      chips.push({ id: label, label })
    }
  }
  chips.sort((a, b) => a.label.localeCompare(b.label))
  return chips
}

export function filterMarketShops(
  stores: Store[],
  filters: { categoryId: MarketCategoryFilter; takingOrders: boolean; deliversHere: boolean },
): Store[] {
  const preset =
    typeof filters.categoryId === 'string'
      ? MARKET_CATEGORIES.find((item) => item.id === filters.categoryId)
      : undefined
  const labelFilter =
    typeof filters.categoryId === 'string' && filters.categoryId !== 'all' && !preset
      ? filters.categoryId.trim().toLowerCase()
      : undefined
  return stores.filter((store) => {
    if (filters.takingOrders && !shopTakesOrders(store)) return false
    if (filters.deliversHere && !shopDelivers(store)) return false
    if (preset?.match && !preset.match.test(haystack(store))) return false
    if (labelFilter && !categoryLabels(store).some((label) => label.toLowerCase() === labelFilter)) return false
    return true
  })
}

export function sortMarketShops(stores: Store[], sort: MarketSort): Store[] {
  const copy = [...stores]
  if (sort === 'rating') {
    copy.sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name))
  } else if (sort === 'name') {
    copy.sort((a, b) => a.name.localeCompare(b.name))
  } else {
    copy.sort((a, b) => a.distanceKm - b.distanceKm || a.name.localeCompare(b.name))
  }
  return copy
}
