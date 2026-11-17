import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Home, MapPin, MessageCircle, Search, Store as ShopIcon } from 'lucide-react'
import { catalogService, getErrorMessage, isLiveApi } from '@/shared/api'
import type { Store } from '@/modules/storefront/types'
import {
  detectBrowserLocation,
  FALLBACK_LOCATION,
  getSavedLocation,
  lookupArea,
  saveLocation,
  type CustomerLocation,
} from '@/shared/lib/customer-location'
import { LoadError } from '@/shared/components'
import { isSearchActive, isSearchApiReady, matchesSearchQuery, searchUiMinChars } from '@/shared/lib/search-query'
import { Skeleton } from '@/components/ui/skeleton'
import {
  filterMarketShops,
  MARKET_CATEGORIES,
  shopDelivers,
  shopTakesOrders,
  sortMarketShops,
  type MarketCategoryId,
  type MarketSort,
} from '@/modules/storefront/lib/market-discovery'
import '@/styles/market.css'

function shopPhoto(store: Store): string | undefined {
  if (store.heroImage && /^https?:\/\//.test(store.heroImage)) return store.heroImage
  if (/^https?:\/\//.test(store.image)) return store.image
  return undefined
}

export function StoreListPage() {
  const [query, setQuery] = useState('')
  const [areaInput, setAreaInput] = useState(() => getSavedLocation()?.label ?? FALLBACK_LOCATION.label)
  const [location, setLocation] = useState<CustomerLocation>(
    () => getSavedLocation() ?? FALLBACK_LOCATION,
  )
  const [stores, setStores] = useState<Store[]>([])
  const [loading, setLoading] = useState(true)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')
  const [areaError, setAreaError] = useState('')
  const [categoryId, setCategoryId] = useState<MarketCategoryId>('all')
  const [takingOrders, setTakingOrders] = useState(true)
  const [deliversHere, setDeliversHere] = useState(true)
  const [sort, setSort] = useState<MarketSort>('near')
  const [reloadKey, setReloadKey] = useState(0)

  const keyword = query.trim()
  const minChars = searchUiMinChars(isLiveApi())
  const searchActive = isSearchActive(keyword, minChars)
  const useApiSearch = isSearchApiReady(keyword)

  useEffect(() => {
    const previous = document.title
    document.title = 'Find shops near you — MithraDirect Neighbourhood Market'
    return () => {
      document.title = previous
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      const request = useApiSearch
        ? catalogService.searchStoresByKeyword(keyword, location)
        : catalogService.listStores(undefined, location)
      void request
        .then((data) => {
          if (cancelled) return
          if (!useApiSearch && searchActive) {
            const needle = keyword.toLowerCase()
            setStores(
              data.filter(
                (store) =>
                  matchesSearchQuery(store.name, needle) ||
                  matchesSearchQuery(store.category, needle) ||
                  store.products.some((product) => matchesSearchQuery(product.name, needle)),
              ),
            )
            return
          }
          setStores(data)
        })
        .catch((err) => {
          if (!cancelled) setError(getErrorMessage(err, 'Could not load shops'))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, searchActive ? 300 : 0)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [keyword, searchActive, useApiSearch, location, reloadKey])

  const visible = sortMarketShops(
    filterMarketShops(stores, { categoryId, takingOrders, deliversHere }),
    sort,
  )
  const category = MARKET_CATEGORIES.find((item) => item.id === categoryId)
  const resultsTitle =
    categoryId === 'all' || !category
      ? `Shops near ${location.label}`
      : `${category.label} near ${location.label}`
  const resultsMeta = loading
    ? 'Local owners near you · they keep 100%'
    : visible.length === 0
      ? 'No matches — try clearing a filter'
      : `${visible.length} local ${visible.length === 1 ? 'owner' : 'owners'} · they keep 100%`

  function applyLocation(next: CustomerLocation) {
    saveLocation(next)
    setLocation(next)
    setAreaInput(next.label)
    setAreaError('')
  }

  async function onNearMe() {
    setLocating(true)
    setAreaError('')
    try {
      applyLocation(await detectBrowserLocation())
    } catch (err) {
      setAreaError(getErrorMessage(err, 'Could not access location.'))
    } finally {
      setLocating(false)
    }
  }

  async function onShowShops(event: FormEvent) {
    event.preventDefault()
    setLocating(true)
    setAreaError('')
    try {
      applyLocation(await lookupArea(areaInput))
    } catch (err) {
      setAreaError(getErrorMessage(err, 'Enter a valid pincode or city.'))
    } finally {
      setLocating(false)
    }
  }

  function clearFilters() {
    setQuery('')
    setCategoryId('all')
    setTakingOrders(true)
    setDeliversHere(true)
    setSort('near')
  }

  return (
    <div className="market-page">
      <section className="market-hero" aria-labelledby="market-heading">
        <div className="marketing-measure marketing-gutter market-hero-layout">
          <div className="market-hero-copy">
            <p className="market-kicker">
              <MapPin className="size-3.5" aria-hidden />
              MithraDirect Neighbourhood Market
            </p>
            <h1 id="market-heading">
              Shop your street. <span className="accent">Keep money local.</span>
            </h1>
            <p className="market-lead">
              A digital bazaar for independent kitchens, farms, and makers near you — order on WhatsApp, and they keep every rupee.
            </p>
          </div>

          <div className="market-hero-art" aria-hidden="true" />

          <form className="market-search" role="search" onSubmit={(event) => void onShowShops(event)}>
            <div className="market-search-fields">
              <label className="market-field">
                <span>Near</span>
                <input
                  name="address"
                  value={areaInput}
                  onChange={(event) => setAreaInput(event.target.value)}
                  placeholder="Area, landmark, or pincode"
                  autoComplete="street-address"
                />
              </label>
              <label className="market-field">
                <span>Looking for</span>
                <input
                  type="search"
                  name="q"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Pickles, milk, home food…"
                  aria-label="Looking for"
                />
              </label>
            </div>
            <div className="market-search-actions">
              <button type="button" className="market-btn market-btn-secondary" disabled={locating} onClick={() => void onNearMe()}>
                <MapPin className="size-4" aria-hidden />
                Near me
              </button>
              <button type="submit" className="market-btn market-btn-primary" disabled={locating}>
                <Search className="size-4" aria-hidden />
                Show shops near me
              </button>
            </div>
            {keyword.length > 0 && keyword.length < minChars ? (
              <p className="market-hint">Type at least {minChars} letters to look for a shop.</p>
            ) : null}
            {areaError ? (
              <p role="alert" className="market-hint">
                {areaError}
              </p>
            ) : null}
          </form>

          <ul className="market-promises" aria-label="Why this market">
            <li>
              <span className="market-promise-icon" aria-hidden><ShopIcon className="size-4" /></span>
              <span><strong>Owners keep 100%</strong> — no commission</span>
            </li>
            <li>
              <span className="market-promise-icon" aria-hidden><Home className="size-4" /></span>
              <span><strong>Real neighbourhood shops</strong> — not warehouses</span>
            </li>
            <li>
              <span className="market-promise-icon" aria-hidden><MessageCircle className="size-4" /></span>
              <span><strong>Order on WhatsApp</strong> — talk to the owner</span>
            </li>
          </ul>
        </div>
      </section>

      <div className="marketing-measure marketing-gutter market-body">
        <div className="market-toolbar">
          <div className="market-cats" role="group" aria-label="Shop categories">
            {MARKET_CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={categoryId === item.id}
                onClick={() => setCategoryId(item.id)}
                className={categoryId === item.id ? 'market-cat is-active' : 'market-cat'}
              >
                <span className="market-cat-icon" aria-hidden>{item.icon}</span>
                {item.label}
              </button>
            ))}
          </div>
          <div className="market-filters">
            <label className="market-check">
              <input type="checkbox" checked={takingOrders} onChange={(event) => setTakingOrders(event.target.checked)} />
              <span>Taking orders</span>
            </label>
            <label className="market-check">
              <input type="checkbox" checked={deliversHere} onChange={(event) => setDeliversHere(event.target.checked)} />
              <span>Delivers here</span>
            </label>
            <label className="market-sort">
              <span className="sr-only">Sort shops</span>
              <select
                aria-label="Sort shops"
                value={sort}
                onChange={(event) => setSort(event.target.value as MarketSort)}
              >
                <option value="near">Nearest first</option>
                <option value="rating">Top rated</option>
                <option value="name">A–Z</option>
              </select>
            </label>
          </div>
        </div>

        <div className="market-results-head">
          <div>
            <h2>{resultsTitle}</h2>
            <p className="market-results-meta">{resultsMeta}</p>
          </div>
          {!loading && !error ? (
            <button type="button" className="market-view-all" onClick={() => setCategoryId('all')}>
              View all shops
              <ArrowRight className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>

        {loading ? (
          <div className="market-grid" aria-busy="true">
            <span role="status" className="sr-only">Loading shops</span>
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="market-card" aria-hidden>
                <Skeleton className="aspect-[16/10] w-full rounded-none" />
                <div className="market-card-body">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {!loading && error ? (
          <LoadError onRetry={() => setReloadKey((key) => key + 1)} />
        ) : null}

        {!loading && !error && visible.length === 0 ? (
          <div className="market-empty">
            <h3>No shops match that yet</h3>
            <p>Try another area or category — or invite a neighbourhood owner to open their digital shop.</p>
            <div className="market-empty-actions">
              <button type="button" className="market-btn market-btn-secondary" onClick={clearFilters}>
                Clear filters
              </button>
              <Link to="/onboarding" className="market-btn market-btn-primary">
                Invite a neighbourhood shop
              </Link>
            </div>
          </div>
        ) : null}

        {!loading && !error && visible.length > 0 ? (
          <div className="market-grid">
            {visible.map((store) => {
              const photo = shopPhoto(store)
              const open = shopTakesOrders(store)
              const tags = store.category.split(/[·,]/).map((part) => part.trim()).filter(Boolean).slice(0, 3)
              return (
                <Link
                  key={store.id}
                  to={`/stores/${store.id}`}
                  state={{ storeName: store.name }}
                  className="market-card"
                >
                  <div className="market-card-media" style={photo ? undefined : { background: store.image || undefined }}>
                    {photo ? <img src={photo} alt="" /> : null}
                    <span className="market-card-badge">Local owner</span>
                    <span className={open ? 'market-card-status' : 'market-card-status is-closed'}>
                      {open ? 'Taking orders' : 'Closed now'}
                    </span>
                  </div>
                  <div className="market-card-body">
                    <h3 className="market-card-name">{store.name}</h3>
                    <p className="market-card-owner">{store.location || store.category}</p>
                    <p className="market-card-meta">
                      {store.distanceKm ? (
                        <span>
                          <MapPin className="size-3.5" aria-hidden />
                          <strong>{store.distanceKm} km</strong>
                        </span>
                      ) : null}
                      <span>★ {store.rating}</span>
                      <span>
                        <MapPin className="size-3.5" aria-hidden />
                        {shopDelivers(store) ? 'Delivers here' : 'Pickup only'}
                      </span>
                    </p>
                    {tags.length > 0 ? (
                      <div className="market-card-tags">
                        {tags.map((tag) => (
                          <span key={tag} className="market-card-tag">{tag}</span>
                        ))}
                      </div>
                    ) : null}
                    <span className="market-card-cta">
                      Open shop
                      <ArrowRight className="size-3.5" aria-hidden />
                    </span>
                  </div>
                </Link>
              )
            })}
          </div>
        ) : null}

        <aside className="market-owner-banner">
          <span className="market-owner-mark" aria-hidden>
            <Home className="size-5" />
          </span>
          <div>
            <h2>Run a neighbourhood shop?</h2>
            <p>List your kitchen, farm, or shelf here. Customers find you by area — you keep 100% of sales.</p>
          </div>
          <Link to="/onboarding" className="market-btn market-btn-primary">
            List your shop free
          </Link>
        </aside>
      </div>
      <footer className="market-footer" aria-hidden="true" />
    </div>
  )
}
