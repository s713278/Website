import { useCallback, useEffect, useRef, useState } from 'react'
import { catalogService, getErrorMessage } from '@/shared/api'
import type { Store } from '@/modules/storefront/types'
import {
  availabilityForMissingStore,
  availabilityFromStoreError,
  type StorefrontAvailability,
} from '@/modules/storefront/lib/storefront-availability'
import { applyStoreTheme, clearStoreTheme } from '@/shared/lib/theme'


/** Session cache so back-nav to store/cart is instant (Blinkit-style). */
const storeCache = new Map<string, Store>()
let lastCachedStoreId: string | null = null

/** A store already loaded this session, e.g. for the login screen's shop name and logo. */
export function getCachedStore(storeId: string): Store | null {
  return storeCache.get(storeId) ?? null
}

/** The store most recently loaded this session, for routes that carry no store id. */
export function peekLastCachedStoreId(): string | null {
  return lastCachedStoreId
}

/**
 * `network` (default): always read the storefront. `cache-first`: read it only on a cache miss.
 * `cache-only`: never read it; chrome shows only a cached store.
 */
export type StorePageNetwork = 'network' | 'cache-first' | 'cache-only'

const IDENTITY_KEY = 'store-identity:v1'
export type StoreIdentity = { name?: string; logoUrl?: string }

/** Name and logo for the loading header: live cache first, then last visit. */
export function peekStoreIdentity(storeId: string): StoreIdentity | null {
  const hit = storeCache.get(storeId)
  if (hit) return { name: hit.name, logoUrl: hit.theme?.logoImage }
  try {
    const all = JSON.parse(localStorage.getItem(IDENTITY_KEY) ?? '{}') as Record<string, StoreIdentity>
    return all[storeId] ?? null
  } catch {
    return null
  }
}

/** Load store data and apply vendor theme on a page wrapper. */
export function useStorePage(storeId: string, { network = 'network' }: { network?: StorePageNetwork } = {}) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const cached = storeCache.get(storeId) ?? null
  const [store, setStore] = useState<Store | null>(cached)
  const [loading, setLoading] = useState(!cached && network !== 'cache-only')
  const [error, setError] = useState('')
  const [availability, setAvailability] = useState<StorefrontAvailability | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey((k) => k + 1), [])

  useEffect(() => {
    let cancelled = false
    const hit = storeCache.get(storeId)
    setStore(hit ?? null)
    setError('')
    setAvailability(null)
    if (network === 'cache-only' || (hit && network === 'cache-first')) {
      setLoading(false)
      return
    }
    setLoading(!hit)

    void catalogService
      .getStore(storeId)
      .then((data) => {
        if (cancelled) return
        if (data) {
          storeCache.set(storeId, data)
          lastCachedStoreId = storeId
        }
        setStore(data)
        if (!data) {
          const missing = availabilityForMissingStore()
          setAvailability(missing)
          setError(missing.message)
        }
      })
      .catch((err) => {
        if (cancelled) return
        const next = availabilityFromStoreError(err)
        setAvailability(next)
        setError(next.kind === 'load_failed' ? getErrorMessage(err, next.message) : next.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [storeId, network, reloadKey])

  useEffect(() => {
    const root = wrapperRef.current
    if (!store || !root) return
    applyStoreTheme(store.theme, root)
    return () => clearStoreTheme(root)
  }, [store])

  useEffect(() => {
    const name = store?.name?.trim()
    if (!name) return
    const previous = document.title
    document.title = name
    return () => {
      document.title = previous
    }
  }, [store?.name])

  return { store, loading, error, availability, reload, wrapperRef }
}
