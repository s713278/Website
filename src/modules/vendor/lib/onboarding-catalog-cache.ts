import type { ReferencePage } from '@/shared/api'
import { ONBOARDING_CONFIG, type CatalogSource } from '../types/onboarding'

type IdentifiedReference = { id: number }

export type CachedReferenceSnapshot<T extends IdentifiedReference> = {
  items: T[]
  pageNumber: number
  lastPage: boolean
}

const MAX_CACHE_KEYS = 48
const referenceCache = new Map<string, CachedReferenceSnapshot<IdentifiedReference>>()
const referenceListeners = new Set<() => void>()
let referenceRevision = 0

function announceReferenceChange() {
  referenceRevision += 1
  referenceListeners.forEach((listener) => listener())
}

/** For a view that reads the cache without loading it: `useSyncExternalStore`'s two halves. */
export function subscribeReferenceCache(listener: () => void): () => void {
  referenceListeners.add(listener)
  return () => {
    referenceListeners.delete(listener)
  }
}

export function referenceCacheRevision(): number {
  return referenceRevision
}

/** A key's loaded items, or none. Unlike a read, it leaves the eviction order alone. */
export function peekReferenceItems<T extends IdentifiedReference>(key: string): readonly T[] {
  return (referenceCache.get(key)?.items ?? []) as T[]
}

export function mergeReferenceItems<T extends IdentifiedReference>(
  ...groups: ReadonlyArray<ReadonlyArray<T>>
): T[] {
  const items = new Map<number, T>()
  for (const group of groups) {
    for (const item of group) items.set(item.id, item)
  }
  return Array.from(items.values())
}

export function appendMissingReferenceItems<T extends IdentifiedReference>(
  primary: ReadonlyArray<T>,
  fallback: ReadonlyArray<T>,
): T[] {
  const existingIds = new Set(primary.map((item) => item.id))
  return [
    ...primary,
    ...fallback.filter((item) => !existingIds.has(item.id)),
  ]
}

/**
 * `items`, each with the fields it lacks taken from the `source` entry of the same id. A value
 * an item already holds stands, so an empty `source` field never clears it.
 */
export function fillReferenceGaps<T extends IdentifiedReference>(
  items: ReadonlyArray<T>,
  source: ReadonlyArray<T>,
): T[] {
  const byId = new Map(source.map((item) => [item.id, item]))
  return items.map((item) => {
    const match = byId.get(item.id)
    if (!match) return item
    const held = Object.fromEntries(Object.entries(item).filter(([, value]) => value != null))
    return { ...item, ...match, ...held }
  })
}

function touchCacheEntry(
  key: string,
  snapshot: CachedReferenceSnapshot<IdentifiedReference>,
) {
  referenceCache.delete(key)
  referenceCache.set(key, snapshot)

  while (referenceCache.size > MAX_CACHE_KEYS) {
    const oldestKey = referenceCache.keys().next().value
    if (typeof oldestKey !== 'string') break
    referenceCache.delete(oldestKey)
  }
}

export function readReferenceCache<T extends IdentifiedReference>(
  key: string,
): CachedReferenceSnapshot<T> | null {
  const cached = referenceCache.get(key)
  if (!cached) return null

  touchCacheEntry(key, cached)
  return {
    items: [...cached.items] as T[],
    pageNumber: cached.pageNumber,
    lastPage: cached.lastPage,
  }
}

export function writeReferenceCache<T extends IdentifiedReference>(
  key: string,
  page: ReferencePage<T>,
  append: boolean,
): CachedReferenceSnapshot<T> {
  const current = append ? readReferenceCache<T>(key) : null
  const snapshot: CachedReferenceSnapshot<T> = {
    items: current
      ? mergeReferenceItems(current.items, page.items)
      : mergeReferenceItems(page.items),
    pageNumber: page.pageNumber,
    lastPage: page.lastPage,
  }

  touchCacheEntry(key, snapshot)
  announceReferenceChange()
  return snapshot
}

/** Drop every cached list, so the next read shows what the platform catalog now holds. */
export function invalidateReferenceCache(): void {
  referenceCache.clear()
  announceReferenceChange()
}

/** Step 3's key for one search of the business type list, paged by the step's page size. */
export function businessTypeCacheKey(mode: CatalogSource, query: string): string {
  return [
    'business',
    mode,
    `query:${query}`,
    `size:${ONBOARDING_CONFIG.businessTypePageSize}`,
    'sort:id:ASC',
  ].join(':')
}

/** Step 4's key for the flat category catalog. */
export function categoryReferenceCacheKey(mode: CatalogSource): string {
  return `category:${mode}:all`
}

/** Step 5's key for one category panel's product list. */
export function productReferenceCacheKey(mode: CatalogSource, categoryId: number): string {
  return `product:${mode}:${categoryId}`
}
