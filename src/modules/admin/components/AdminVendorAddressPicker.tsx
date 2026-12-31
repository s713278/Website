import { useEffect, useRef, useState } from 'react'
import { Loader2, Navigation } from 'lucide-react'
import {
  completeVendorPlace,
  currentVendorPlace,
  reverseVendorPlace,
  searchVendorPlaces,
  type VendorAddressPlace,
  type VendorAddressSuggestion,
} from '@/modules/admin/lib/vendor-address-location'
import { FALLBACK_LOCATION } from '@/shared/lib/customer-location'
import { Input } from '@/shared/components'
import { cn } from '@/shared/lib/utils'

const TILE = 256
const ZOOM = 14

function lngToTile(lng: number, zoom: number) {
  return ((lng + 180) / 360) * 2 ** zoom
}

function latToTile(lat: number, zoom: number) {
  const rad = (lat * Math.PI) / 180
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom
}

function tileToLng(x: number, zoom: number) {
  return (x / 2 ** zoom) * 360 - 180
}

function tileToLat(y: number, zoom: number) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom
  return (180 / Math.PI) * Math.atan(Math.sinh(n))
}

function AddressMap({
  latitude,
  longitude,
  onPick,
}: {
  latitude: number
  longitude: number
  onPick: (latitude: number, longitude: number) => void
}) {
  const frameRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 160 })

  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const update = () => setSize({ width: frame.clientWidth, height: frame.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])

  const centerX = lngToTile(longitude, ZOOM)
  const centerY = latToTile(latitude, ZOOM)
  const tiles: Array<{ key: string; src: string; left: number; top: number }> = []
  if (size.width > 0) {
    const left = centerX * TILE - size.width / 2
    const top = centerY * TILE - size.height / 2
    const startX = Math.floor(left / TILE)
    const startY = Math.floor(top / TILE)
    const endX = Math.floor((left + size.width) / TILE)
    const endY = Math.floor((top + size.height) / TILE)
    const limit = 2 ** ZOOM
    for (let x = startX; x <= endX; x += 1) {
      for (let y = startY; y <= endY; y += 1) {
        if (y < 0 || y >= limit) continue
        const wrappedX = ((x % limit) + limit) % limit
        tiles.push({
          key: `${wrappedX}-${y}`,
          src: `https://tile.openstreetmap.org/${ZOOM}/${wrappedX}/${y}.png`,
          left: x * TILE - left,
          top: y * TILE - top,
        })
      }
    }
  }

  return (
    <div
      ref={frameRef}
      role="application"
      aria-label="Map for choosing the business address"
      className="relative h-40 overflow-hidden rounded-lg border border-[var(--vc-edge)] bg-slate-100"
      onClick={(event) => {
        const frame = frameRef.current
        if (!frame || size.width === 0) return
        const rect = frame.getBoundingClientRect()
        const worldX = centerX + (event.clientX - rect.left - size.width / 2) / TILE
        const worldY = centerY + (event.clientY - rect.top - size.height / 2) / TILE
        onPick(tileToLat(worldY, ZOOM), tileToLng(worldX, ZOOM))
      }}
    >
      {tiles.map((tile) => (
        <img
          key={tile.key}
          src={tile.src}
          alt=""
          draggable={false}
          className="pointer-events-none absolute max-w-none"
          style={{ left: tile.left, top: tile.top, width: TILE, height: TILE }}
        />
      ))}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-full rounded-full bg-[var(--md-green-700)] ring-2 ring-white"
      />
      <p className="pointer-events-none absolute bottom-1 right-1 rounded bg-white/90 px-1 text-[10px] text-slate-600">
        © OpenStreetMap
      </p>
    </div>
  )
}

/** Address search and map. Choosing a place fills the address fields; they stay editable. */
export function AdminVendorAddressPicker({
  addressId,
  address1,
  describedBy,
  onAddress1,
  onPlace,
}: {
  addressId: string
  address1: string
  describedBy?: string
  onAddress1: (value: string) => void
  onPlace: (place: VendorAddressPlace) => void
}) {
  const [query, setQuery] = useState(address1)
  const [suggestions, setSuggestions] = useState<VendorAddressSuggestion[]>([])
  const [open, setOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [locating, setLocating] = useState(true)
  const [status, setStatus] = useState('Finding your location…')
  const [error, setError] = useState('')
  const [pin, setPin] = useState({
    latitude: FALLBACK_LOCATION.latitude,
    longitude: FALLBACK_LOCATION.longitude,
  })
  const searchSeq = useRef(0)
  const addressRef = useRef(address1)
  addressRef.current = address1

  useEffect(() => {
    setQuery(address1)
  }, [address1])

  const applyPlace = (place: VendorAddressPlace, message: string) => {
    setPin({ latitude: place.latitude, longitude: place.longitude })
    setQuery(place.address1 || addressRef.current)
    setSuggestions([])
    setOpen(false)
    setError('')
    setStatus(message)
    onPlace(place)
  }

  useEffect(() => {
    const controller = new AbortController()
    setLocating(true)
    void currentVendorPlace(controller.signal)
      .then((place) => {
        if (controller.signal.aborted) return
        if (addressRef.current.trim()) {
          setPin({ latitude: place.latitude, longitude: place.longitude })
          setStatus('Map is on your location. Address fields stay as entered.')
          return
        }
        applyPlace(place, 'Address details filled from your location. You can edit them.')
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setStatus('')
        setError(err instanceof Error ? err.message : 'Could not use your location.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLocating(false)
      })
    return () => controller.abort()
    // Fill once when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const text = query.trim()
    if (!open || text.length < 3) {
      setSuggestions([])
      setSearching(false)
      return
    }
    const requestId = ++searchSeq.current
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setSearching(true)
      void searchVendorPlaces(text, controller.signal)
        .then((next) => {
          if (requestId !== searchSeq.current) return
          setSuggestions(next)
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted || requestId !== searchSeq.current) return
          setSuggestions([])
          setError(err instanceof Error ? err.message : 'Could not search locations.')
        })
        .finally(() => {
          if (requestId === searchSeq.current) setSearching(false)
        })
    }, 300)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [open, query])

  const pickPoint = (latitude: number, longitude: number) => {
    setPin({ latitude, longitude })
    setLocating(true)
    setError('')
    void reverseVendorPlace(latitude, longitude)
      .then((place) => applyPlace(place, 'Address details filled from the selected location. You can edit them.'))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not read that location.')
      })
      .finally(() => setLocating(false))
  }

  const useCurrentLocation = () => {
    setLocating(true)
    setError('')
    void currentVendorPlace()
      .then((place) => applyPlace(place, 'Address details filled from your location. You can edit them.'))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not use your location.')
      })
      .finally(() => setLocating(false))
  }

  return (
    <div className="grid gap-2 sm:col-span-2">
      <div className="relative">
        <Input
          id={addressId}
          className="h-10 rounded-lg"
          value={query}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          aria-controls={`${addressId}-suggestions`}
          aria-describedby={describedBy}
          placeholder="Search an address or choose a point on the map"
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            const value = event.target.value
            setQuery(value)
            setOpen(true)
            onAddress1(value)
          }}
        />
        {open && (searching || suggestions.length > 0) ? (
          <ul
            id={`${addressId}-suggestions`}
            role="listbox"
            aria-label="Address suggestions"
            className="absolute z-20 mt-1 max-h-40 w-full overflow-auto rounded-lg border border-[var(--vc-edge)] bg-white shadow-sm"
          >
            {searching && suggestions.length === 0 ? (
              <li className="flex items-center gap-2 px-3 py-2 text-sm text-[var(--md-muted)]">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                Searching…
              </li>
            ) : null}
            {suggestions.map((suggestion) => (
              <li key={suggestion.id} role="option">
                <button
                  type="button"
                  className="w-full px-3 py-2 text-left hover:bg-slate-50"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setLocating(true)
                    void completeVendorPlace(suggestion.place)
                      .then((place) => applyPlace(place, 'Address details filled from the selected location. You can edit them.'))
                      .catch((err: unknown) => {
                        setError(err instanceof Error ? err.message : 'Could not read that location.')
                      })
                      .finally(() => setLocating(false))
                  }}
                >
                  <span className="block truncate text-sm font-medium text-foreground">{suggestion.label}</span>
                  {suggestion.detail ? (
                    <span className="block truncate text-xs text-[var(--md-muted)]">{suggestion.detail}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <AddressMap latitude={pin.latitude} longitude={pin.longitude} onPick={pickPoint} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={cn(
            'inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--vc-edge)] bg-white px-3 text-sm font-medium text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          disabled={locating}
          onClick={useCurrentLocation}
        >
          {locating ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Navigation className="size-4" aria-hidden />}
          Use current location
        </button>
        {status ? <p role="status" className="text-xs text-[var(--md-muted)]">{status}</p> : null}
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <p className="text-xs text-[var(--md-muted)]">
        Type an address and choose a suggestion, or select a point on the map. City, district, state, PIN code and country fill in from it.
      </p>
    </div>
  )
}
