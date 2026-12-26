import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronLeft, ChevronRight, MapPin } from 'lucide-react'
import { catalogService, getErrorMessage, isLiveApi } from '@/shared/api'
import type { Store } from '@/modules/storefront/types'
import { clearSavedLocation, getSavedLocation, saveLocation, type CustomerLocation } from '@/shared/lib/customer-location'
import {
  createLandingLocationSearch,
  type LandingLocationSuggestion,
} from '@/modules/marketing/lib/landing-location'
import { storePath } from '@/modules/storefront/lib/store-paths'
import { MarketingFooter } from '@/modules/marketing/components/MarketingFooter'
import { VendorSupport } from '@/modules/marketing/components/VendorSupport'
import { LoadError } from '@/shared/components'
import { isSearchApiReady, searchUiMinChars } from '@/shared/lib/search-query'
import { Skeleton } from '@/components/ui/skeleton'
import imagePlaceholder from '@/assets/image-placeholder.svg'
import {
  filterMarketShops,
  sortMarketShops,
  type MarketSort,
} from '@/modules/storefront/lib/market-discovery'
import {
  clearMarketShopSearch,
  readMarketListFilters,
  readMarketShopSearch,
  saveMarketListFilters,
  saveMarketShopSearch,
} from '@/modules/storefront/lib/market-list-filters'
import '@/styles/market.css'

function shopPhoto(store: Store): string | undefined {
  if (store.heroImage && /^https?:\/\//.test(store.heroImage)) return store.heroImage
  const painted = store.image.match(/url\("?(https?:\/\/[^")]+)"?\)/)
  if (painted) return painted[1]
  if (/^https?:\/\//.test(store.image)) return store.image
  return undefined
}

function FallbackImage({ src, className }: { src?: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  const shown = !failed && src ? src : imagePlaceholder
  return (
    <img
      src={shown}
      alt=""
      className={[className, shown === imagePlaceholder ? 'is-fallback' : ''].filter(Boolean).join(' ')}
      onError={() => {
        if (shown !== imagePlaceholder) setFailed(true)
      }}
    />
  )
}

function savedZip(): CustomerLocation | null {
  const saved = getSavedLocation()
  return saved && /^\d{6}$/.test(saved.serviceArea) ? saved : null
}

/** City name for the address field. A bare pincode is not used as the shop heading. */
function shortPlace(location: CustomerLocation): string {
  const city = location.label
    .split(',')
    .map((part) => part.trim())
    .find((part) => part && part !== 'India' && !/\d{6}/.test(part) && !/taluka|district/i.test(part))
  return city || 'This area'
}

/** The address box shows the suggestion line that matches what was typed. */
function addressFromSuggestion(typed: string, item: LandingLocationSuggestion): string {
  const query = typed.trim().toLowerCase()
  const detail = item.secondaryLabel?.split(',')[0]?.trim()
  const labelMatches = item.label.toLowerCase().includes(query)
  const detailMatches = Boolean(detail && detail.toLowerCase().includes(query))
  if (detail && detailMatches && !labelMatches) return detail
  return item.label
}

function withShownPlace(location: CustomerLocation, shown: string): CustomerLocation {
  const parts = location.label.split(',').map((part) => part.trim()).filter(Boolean)
  if (parts[0]?.toLowerCase() === shown.toLowerCase()) return location
  const rest = parts.filter((part) => part.toLowerCase() !== shown.toLowerCase())
  return { ...location, label: [shown, ...rest].join(', ') }
}

type ShopSearch = { location: CustomerLocation; keyword: string }

function restoredShopSearch(): ShopSearch | null {
  const place = savedZip()
  const keyword = readMarketShopSearch()
  if (!place || keyword == null) return null
  return { location: place, keyword }
}

export function StoreListPage() {
  const [query, setQuery] = useState(() => restoredShopSearch()?.keyword ?? '')
  const [areaInput, setAreaInput] = useState(() => {
    const saved = savedZip()
    return saved ? shortPlace(saved) : ''
  })
  const [stores, setStores] = useState<Store[]>([])
  const [loading, setLoading] = useState(false)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')
  const [areaError, setAreaError] = useState('')
  const [categoryId, setCategoryId] = useState<number | 'all'>('all')
  const [areaCategories, setAreaCategories] = useState<{ id: number; label: string; icon?: string }[]>([])
  const [takingOrders, setTakingOrders] = useState(() => readMarketListFilters().takingOrders)
  const [deliversHere, setDeliversHere] = useState(() => readMarketListFilters().deliversHere)
  const [sort, setSort] = useState<MarketSort>(() => readMarketListFilters().sort)
  const [reloadKey, setReloadKey] = useState(0)
  const openSupport = useRef<(opener: HTMLElement) => void>(() => {})
  const [picked, setPicked] = useState<CustomerLocation | null>(savedZip)
  const [pickedText, setPickedText] = useState(() => {
    const saved = savedZip()
    return saved ? shortPlace(saved) : ''
  })
  const [search, setSearch] = useState<ShopSearch | null>(restoredShopSearch)
  const [suggestions, setSuggestions] = useState<LandingLocationSuggestion[]>([])
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const searchRef = useRef<Promise<Awaited<ReturnType<typeof createLandingLocationSearch>>> | null>(null)
  const suggestionRequest = useRef(0)
  const suggestionQuery = useRef('')
  const shopsRequestKey = useRef('')
  const categoriesRequestKey = useRef('')
  const categoryRow = useRef<HTMLDivElement>(null)

  const keyword = query.trim()
  const minChars = searchUiMinChars(isLiveApi())

  // The market is often the first page in the tab, so the browser Back button leaves the site.
  // Put the homepage behind this page. These history edits do not notify the router, so the list stays up.
  useLayoutEffect(() => {
    if (window.location.pathname !== '/stores') return
    const current = window.history.state as { idx?: number } | null
    if (current?.idx !== 0) return
    const here = `${window.location.pathname}${window.location.search}${window.location.hash}`
    window.history.replaceState(
      { usr: null, key: Math.random().toString(36).slice(2, 10), idx: 0 },
      '',
      '/',
    )
    window.history.pushState({ ...current, idx: 1 }, '', here)
  }, [])

  useEffect(() => {
    const previous = document.title
    document.title = 'Find shops by address — MithraDirect Neighbourhood Market'
    return () => {
      document.title = previous
    }
  }, [])

  useEffect(() => {
    if (!search) {
      shopsRequestKey.current = ''
      setStores([])
      setLoading(false)
      setError('')
      return
    }
    const requested = search
    const keyword = isSearchApiReady(requested.keyword) ? requested.keyword : ''
    const key = [
      requested.location.serviceArea,
      requested.location.latitude,
      requested.location.longitude,
      keyword,
      categoryId,
      takingOrders,
      deliversHere,
      sort,
      reloadKey,
    ].join('|')
    if (shopsRequestKey.current === key) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (shopsRequestKey.current === key) return
      shopsRequestKey.current = key
      setLoading(true)
      setError('')
      void catalogService
        .listNeighbourhoodShops({
          location: requested.location,
          keyword,
          categoryId,
          takingOrders,
          deliversHere,
          sort,
          exploreAll: false,
        })
        .then((data) => {
          if (!cancelled) setStores(data)
        })
        .catch((err) => {
          if (!cancelled) setError(getErrorMessage(err, 'Could not load shops'))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 0)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [search, categoryId, takingOrders, deliversHere, sort, reloadKey])

  useEffect(() => {
    if (!isLiveApi() || !search) {
      categoriesRequestKey.current = ''
      setAreaCategories([])
      return
    }
    const location = search.location
    const key = [location.serviceArea, location.latitude, location.longitude].join('|')
    if (categoriesRequestKey.current === key) return
    let cancelled = false
    const start = window.setTimeout(() => {
      if (categoriesRequestKey.current === key) return
      categoriesRequestKey.current = key
      void catalogService
        .listAreaCategories(location)
        .then((categories) => {
          if (cancelled) return
          setAreaCategories(categories)
          setCategoryId((current) =>
            current === 'all' || categories.some((item) => item.id === current) ? current : 'all',
          )
        })
        .catch(() => {
          if (!cancelled) setAreaCategories([])
        })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(start)
    }
  }, [search])

  useEffect(() => {
    saveMarketListFilters({ takingOrders, deliversHere, sort })
  }, [takingOrders, deliversHere, sort])

  const ordered = isLiveApi()
    ? sort === 'rating'
      ? sortMarketShops(stores, 'rating')
      : stores
    : sortMarketShops(filterMarketShops(stores, { categoryId: 'all', takingOrders, deliversHere }), sort)
  const visible = ordered
  const typedAddress = areaInput.trim()
  const searchedKeyword = search?.keyword.trim() ?? ''
  const resultsTitle = searchedKeyword ? `Shops for ${searchedKeyword}` : 'Shops'
  const resultsMeta = loading
      ? 'Looking for neighbourhood shops'
      : `${visible.length} neighbourhood ${visible.length === 1 ? 'shop' : 'shops'}`
  const emptyTitle = !search ? (typedAddress ? 'Find shops' : 'Enter your address') : 'No shops match that yet'
  const emptyCopy = !search
    ? typedAddress
      ? 'Click Find shops to load shops for this address. A shop name is optional.'
      : 'Start typing and choose your address from the suggestions. Add a category or shop name only if you want a shorter list.'
    : 'Try another shop name, or clear the filters.'

  function commitSearch(location: CustomerLocation, keyword: string) {
    saveMarketShopSearch(keyword)
    setSearch({ location, keyword })
  }

  function rememberPlace(next: CustomerLocation) {
    const shown = shortPlace(next)
    saveLocation(next)
    setPicked(next)
    setPickedText(shown)
    setAreaInput(shown)
    setSuggestions([])
    setAreaError('')
    return shown
  }

  function onFindShops(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const typed = areaInput.trim()
    if (!typed) {
      setAreaError('Enter your address')
      return
    }
    if (!picked || typed !== pickedText) {
      setAreaError('Choose your address from the suggestions.')
      return
    }
    rememberPlace(picked)
    commitSearch(picked, query.trim())
  }

  async function chooseSuggestion(item: LandingLocationSuggestion) {
    setLocating(true)
    setAreaError('')
    try {
      searchRef.current ??= createLandingLocationSearch()
      const next = await (await searchRef.current).select(item.id)
      setActiveSuggestion(-1)
      rememberPlace(withShownPlace(next, addressFromSuggestion(areaInput, item)))
    } catch (err) {
      setAreaError(getErrorMessage(err, 'Choose your address from the suggestions.'))
    } finally {
      setLocating(false)
    }
  }

  function onAddressKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!suggestions.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveSuggestion((index) => (index + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveSuggestion((index) => (index <= 0 ? suggestions.length - 1 : index - 1))
    } else if (event.key === 'Enter' && activeSuggestion >= 0) {
      event.preventDefault()
      void chooseSuggestion(suggestions[activeSuggestion])
    } else if (event.key === 'Escape') {
      setSuggestions([])
      setActiveSuggestion(-1)
    }
  }

  useEffect(() => {
    const typed = areaInput.trim()
    if (typed.length < 2 || (picked && typed === pickedText)) {
      suggestionQuery.current = ''
      setSuggestions([])
      setActiveSuggestion(-1)
      return
    }
    if (suggestionQuery.current === typed) return
    const requestId = ++suggestionRequest.current
    const timer = window.setTimeout(() => {
      searchRef.current ??= createLandingLocationSearch()
      void searchRef.current
        .then((search) => search.suggestions(typed))
        .then((next) => {
          if (requestId !== suggestionRequest.current) return
          suggestionQuery.current = typed
          const seen = new Set<string>()
          const withPin = next.filter((item) => {
            const text = `${item.label} ${item.secondaryLabel ?? ''}`.replace(/\s+/g, ' ').trim().toLowerCase()
            if (!/\d{6}/.test(text) || seen.has(text)) return false
            seen.add(text)
            return true
          })
          setSuggestions(withPin)
          setActiveSuggestion(withPin.length ? 0 : -1)
        })
        .catch(() => {
          if (requestId !== suggestionRequest.current) return
          setSuggestions([])
          setActiveSuggestion(-1)
        })
    }, 300)
    return () => {
      window.clearTimeout(timer)
    }
  }, [areaInput, picked, pickedText])

  function scrollCategories(direction: -1 | 1) {
    categoryRow.current?.scrollBy({ left: direction * 240, behavior: 'smooth' })
  }

  function selectCategory(next: number | 'all') {
    setCategoryId(next)
  }

  function clearFilters() {
    setQuery('')
    setAreaInput('')
    setPicked(null)
    setPickedText('')
    setSuggestions([])
    setAreaError('')
    setCategoryId('all')
    setTakingOrders(true)
    setDeliversHere(true)
    setSort('near')
    clearMarketShopSearch()
    clearSavedLocation()
    setSearch(null)
  }

  return (
    <div className="market-page">
      <section className="market-hero" aria-labelledby="market-heading">
        <div className="marketing-measure marketing-gutter market-hero-layout">
            <div className="market-hero-copy">
            <p className="market-kicker">MithraDirect Neighbourhood Market</p>
            <h1 id="market-heading">
              Shop your street.<span className="accent"> Keep money local.</span>
            </h1>
            <p className="market-lead">
              A digital bazaar for independent kitchens, farms, and makers — order on WhatsApp, and they keep every rupee.
            </p>
            </div>

            <div className="market-hero-art" aria-hidden="true" />

          <form className="market-search" role="search" onSubmit={onFindShops}>
            <div className="market-search-fields">
              <div className="market-field market-field--place">
                <label htmlFor="market-address">Address</label>
                <input
                  id="market-address"
                  name="address"
                  value={areaInput}
                  role="combobox"
                  aria-expanded={suggestions.length > 0}
                  aria-controls="market-address-suggestions"
                  aria-autocomplete="list"
                  onChange={(event) => {
                    const value = event.target.value
                    setAreaInput(value)
                    setAreaError('')
                    if (value.trim() !== pickedText) {
                      setPicked(null)
                      setPickedText('')
                      clearMarketShopSearch()
                      setSearch(null)
                    }
                  }}
                  onKeyDown={onAddressKeyDown}
                  placeholder="Start typing your address"
                  autoComplete="off"
                />
                {suggestions.length > 0 ? (
                  <ul id="market-address-suggestions" className="market-suggestions" role="listbox">
                    {suggestions.map((item, index) => (
                      <li key={item.id} role="presentation">
                        <button
                          type="button"
                          role="option"
                          aria-selected={index === activeSuggestion}
                          className={index === activeSuggestion ? 'market-suggestion is-active' : 'market-suggestion'}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => void chooseSuggestion(item)}
                        >
                          <span className="market-suggestion-label">{item.label}</span>
                          {item.secondaryLabel ? <span className="market-suggestion-detail">{item.secondaryLabel}</span> : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <label className="market-field">
                <span>
                  Category or shop <span className="market-optional">optional</span>
                </span>
                <input
                  type="search"
                  name="q"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Pickles, dairy, a shop name…"
                  aria-label="Category or shop"
                />
              </label>
            </div>
            {areaError ? (
              <p role="alert" className="market-field-error">
                {areaError}
              </p>
            ) : null}
            {keyword.length > 0 && keyword.length < minChars ? (
              <p className="market-hint">Type at least {minChars} letters to look for a shop.</p>
            ) : null}
            <div className="market-search-actions">
              <button type="submit" className="market-btn market-btn-primary" disabled={locating}>
                Find shops
              </button>
            </div>
          </form>

          <ul className="market-promises" aria-label="Why this market">
            <li><strong>Owners keep 100%</strong> — no marketplace cut</li>
            <li><strong>Real neighbourhood shops</strong> — not warehouses</li>
            <li><strong>Order on WhatsApp</strong> — talk to the owner</li>
          </ul>
        </div>
      </section>

      <div className="marketing-measure marketing-gutter market-body">
        {areaCategories.length > 0 ? (
        <section className="market-cat-card" aria-labelledby="market-categories-heading">
          <div className="market-cat-head">
            <h2 id="market-categories-heading">Categories</h2>
          </div>
          <div className="market-cat-row">
            <button type="button" className="market-cat-arrow" aria-label="Previous categories" onClick={() => scrollCategories(-1)}>
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <div className="market-cats" role="group" aria-label="Shop categories" ref={categoryRow}>
              <button
                type="button"
                aria-pressed={categoryId === 'all'}
                onClick={() => selectCategory('all')}
                className={categoryId === 'all' ? 'market-cat is-active' : 'market-cat'}
              >
                All
              </button>
              {areaCategories.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={categoryId === item.id}
                  onClick={() => selectCategory(item.id)}
                  className={categoryId === item.id ? 'market-cat is-active' : 'market-cat'}
                >
                  <FallbackImage src={item.icon} className="market-cat-icon" />
                  {item.label}
                </button>
              ))}
            </div>
            <button type="button" className="market-cat-arrow" aria-label="Next categories" onClick={() => scrollCategories(1)}>
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        </section>
        ) : null}
        <div className="market-filters">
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
            <div className="market-checks">
              <label className="market-check">
                <input type="checkbox" checked={takingOrders} onChange={(event) => setTakingOrders(event.target.checked)} />
                <span>Taking orders</span>
              </label>
              <label className="market-check">
                <input type="checkbox" checked={deliversHere} onChange={(event) => setDeliversHere(event.target.checked)} />
                <span>Delivers here</span>
              </label>
            </div>
          </div>

        {search ? (
          <div className="market-results-head">
            {loading || visible.length > 0 ? (
              <div>
                <h2>{resultsTitle}</h2>
                <p className="market-results-meta">{resultsMeta}</p>
              </div>
            ) : null}
            <button type="button" className="market-btn market-btn-secondary" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        ) : null}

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
            <h3>{emptyTitle}</h3>
            <p>{emptyCopy}</p>
            {search ? (
              <div className="market-empty-actions">
                <Link to="/onboarding" className="market-btn market-btn-primary">
                  Invite a neighbourhood shop
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}

        {!loading && !error && visible.length > 0 ? (
          <div className="market-grid">
            {visible.map((store) => {
              const photo = shopPhoto(store)
              const delivers = store.fulfillment?.homeDeliveryAvailable === true
              const tags = store.category.split(/[·,]/).map((part) => part.trim()).filter(Boolean).slice(0, 3)
              return (
                <Link
                  key={store.id}
                  to={storePath(store.slug || store.id)}
                  state={{ storeName: store.name }}
                  className="market-card"
                >
                  <div className="market-card-media">
                    <FallbackImage src={photo} />
                    <span className="market-card-badge">Local owner</span>
                    {store.takingOrders === true ? <span className="market-card-status">Taking orders</span> : null}
                  </div>
                  <div className="market-card-body">
                    <h3 className="market-card-name">{store.name}</h3>
                    {store.location ? <p className="market-card-owner">{store.location}</p> : null}
                    {store.distanceKm || store.rating || delivers ? (
                      <p className="market-card-meta">
                        {store.distanceKm ? (
                          <span>
                            <MapPin className="size-3.5" aria-hidden />
                            <strong>{store.distanceKm} km</strong>
                          </span>
                        ) : null}
                        {store.rating ? <span>★ {store.rating}</span> : null}
                        {delivers ? (
                          <span>
                            <MapPin className="size-3.5" aria-hidden />
                            Delivers here
                          </span>
                        ) : null}
                      </p>
                    ) : null}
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
          <div>
            <h2>Run a neighbourhood shop?</h2>
            <p>List your kitchen, farm, or shelf here. Customers find you by address — you keep 100% of sales.</p>
          </div>
          <Link to="/onboarding" className="market-btn market-btn-primary">
            List your shop free
          </Link>
        </aside>
      </div>
      <MarketingFooter onOpenSupport={(opener) => openSupport.current(opener)} />
      <VendorSupport openSupport={openSupport} />
    </div>
  )
}
