import type { ComponentType, FormEvent, KeyboardEvent, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Beef,
  Check,
  Clock,
  Croissant,
  Flower2,
  Gem,
  Leaf,
  LocateFixed,
  MapPin,
  MessageCircle,
  Milk,
  Package,
  Palette,
  QrCode,
  Scissors,
  Search,
  Shirt,
  ShoppingBasket,
  Sparkles,
  Sprout,
  Star,
  Store,
  UtensilsCrossed,
  Wheat,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Skeleton } from '@/components/ui/skeleton'
import { Button, ShadcnInput } from '@/shared/components'
import { LoadError } from '@/shared/components/LoadError'
import {
  catalogService,
  getErrorMessage,
  isLiveApi,
  resolveLandingStoreArtwork,
  type LandingStore,
} from '@/shared/api'
import { DEMO_STORES } from '@/modules/marketing/lib/demo-stores'
import {
  createLandingLocationSearch,
  detectLandingLocation,
  getConfirmedLandingLocation,
  saveConfirmedLandingLocation,
  type LandingLocationSearch,
  type LandingLocationSuggestion,
} from '@/modules/marketing/lib/landing-location'
import { marketingFaqs } from '@/modules/marketing/lib/marketing-faqs'
import {
  FALLBACK_LOCATION,
  getSavedLocation,
  type CustomerLocation,
} from '@/shared/lib/customer-location'

type Icon = ComponentType<{ className?: string; 'aria-hidden'?: boolean }>

const helpBenefits = [
  {
    icon: Store,
    title: 'Your own online store',
    copy: 'Give customers a branded storefront with your business name, products, prices and a link you can share.',
    points: [
      'Branded storefront with your business details',
      'Product catalogue with photos, descriptions, prices and sizes',
      'Share store and product links on WhatsApp, Instagram and Facebook',
      'Customer enquiries and orders through WhatsApp',
      'Store QR code for easy customer access',
      'See products and incoming orders in one place',
    ],
  },
  {
    icon: MapPin,
    title: 'MithraDirect local marketplace',
    copy: 'Help nearby customers find your business by location and category, beyond your own social media.',
    points: [
      'Customers can search local businesses near them',
      'Your store can appear by location and category',
      'Extra visibility beyond WhatsApp, Instagram and Facebook',
      'A marketplace listing does not guarantee orders or sales',
    ],
  },
]

const features: Array<{
  icon: Icon
  title: string
  copy: string
  tone: string
}> = [
  {
    icon: Palette,
    title: 'Branded storefront',
    copy: 'Show your business name, logo, banner and details on a mobile-friendly store page.',
    tone: 'bg-amber-100 text-amber-600',
  },
  {
    icon: Package,
    title: 'Product catalogue',
    copy: 'Add photos, descriptions, prices and sizes so customers can browse what you sell.',
    tone: 'bg-orange-100 text-orange-600',
  },
  {
    icon: MessageCircle,
    title: 'WhatsApp enquiries and orders',
    copy: 'Customers place orders from your store and continue the conversation with you on WhatsApp.',
    tone: 'bg-emerald-100 text-emerald-700',
  },
  {
    icon: QrCode,
    title: 'Store link and QR code',
    copy: 'Share your store link, or print a QR code so nearby customers can open your shop quickly.',
    tone: 'bg-sky-100 text-sky-700',
  },
  {
    icon: Store,
    title: 'Social sharing',
    copy: 'Share your store and products on WhatsApp, Instagram and Facebook from the links you already use.',
    tone: 'bg-pink-100 text-pink-600',
  },
  {
    icon: ShoppingBasket,
    title: 'Products and orders',
    copy: 'Update your catalogue, show or hide sizes, and see incoming orders from your vendor dashboard.',
    tone: 'bg-indigo-100 text-indigo-600',
  },
]

const extraFeatures = [
  {
    title: 'WhatsApp customer communication',
    copy: 'Orders open a WhatsApp message to your shop, so you can confirm details with the customer.',
  },
  {
    title: 'Catalogue updates',
    copy: 'Keep photos, prices and sizes current, and hide a size when you are not selling it.',
  },
  {
    title: 'Delivery and pickup',
    copy: 'Offer home delivery, store pickup, or both, where your shop supports those options.',
  },
  {
    title: 'Instagram and social sharing',
    copy: 'Copy a product or store link and share it on Instagram, WhatsApp or Facebook.',
  },
]

const setupSteps = [
  {
    title: 'Create your account',
    copy: 'Sign up with your mobile number and verify it with OTP.',
  },
  {
    title: 'Create your store',
    copy: 'Add your business details, logo, banner and store information.',
  },
  {
    title: 'Add products',
    copy: 'Upload photos, set prices and sizes, then choose delivery, pickup and payment options.',
  },
  {
    title: 'Share your store',
    copy: 'After your store is approved, share the link or QR code and receive WhatsApp orders.',
  },
]

const businessCategories: Array<{ icon: Icon; label: string }> = [
  { icon: UtensilsCrossed, label: 'Cloud kitchens and home food businesses' },
  { icon: ShoppingBasket, label: 'Grocery and general stores' },
  { icon: Leaf, label: 'Fruits, vegetables and organic products' },
  { icon: Milk, label: 'Dairy and milk vendors' },
  { icon: Beef, label: 'Chicken, meat and fish shops' },
  { icon: Croissant, label: 'Bakeries, cakes and homemade snacks' },
  { icon: Shirt, label: 'Clothing, sarees and fashion boutiques' },
  { icon: Scissors, label: 'Handlooms and handicrafts' },
  { icon: Wheat, label: 'Millets, rice, pulses and farm products' },
  { icon: Sprout, label: 'Pickles, spices and traditional foods' },
  { icon: Gem, label: 'Jewellery, gifts and accessories' },
  { icon: Sparkles, label: 'Beauty and personal care' },
  { icon: Flower2, label: 'Plants, nursery and home products' },
]

const SAMPLE_STORE_IDS = [
  'tulasi_industries',
  'butcher_cloud_kitchen',
  'mishi_chocos',
  'swara_enterprises',
  'snr_vegetable_cuts',
] as const

const sampleStores = SAMPLE_STORE_IDS.map((id) => {
  const store = DEMO_STORES.find((item) => item.id === id)
  if (!store) throw new Error(`Missing sample store ${id}`)
  return store
})

const faqs = marketingFaqs

const MAX_LANDING_STORE_CARDS = 6

export function SectionHeader({ title, copy }: { title: ReactNode; copy: ReactNode }) {
  return (
    <header className="mx-auto max-w-3xl text-center">
      <h2 className="text-balance font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl lg:text-[2.65rem]">
        {title}
      </h2>
      <p className="mt-3 text-balance text-base leading-7 text-slate-600 sm:text-lg">{copy}</p>
    </header>
  )
}

export function SectionShell({
  children,
  className = '',
  id,
}: {
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section id={id} className={`scroll-mt-24 marketing-gutter py-16 sm:py-24 ${className}`}>
      <div className="marketing-measure">{children}</div>
    </section>
  )
}

export function HowHelpsSection() {
  return (
    <SectionShell id="about" className="bg-white">
      <SectionHeader
        title="How MithraDirect helps local businesses"
        copy="Get your own online store, then help nearby customers discover your business."
      />
      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        {helpBenefits.map((benefit) => {
          const BenefitIcon = benefit.icon
          return (
            <article
              key={benefit.title}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
            >
              <span className="flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                <BenefitIcon className="size-6" aria-hidden />
              </span>
              <h3 className="font-display mt-5 text-2xl font-bold text-slate-950">{benefit.title}</h3>
              <p className="mt-2 text-pretty leading-7 text-slate-600">{benefit.copy}</p>
              <ul className="mt-5 grid gap-2.5">
                {benefit.points.map((point) => (
                  <li key={point} className="flex items-start gap-2.5 text-sm leading-6 text-slate-700">
                    <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </article>
          )
        })}
      </div>
    </SectionShell>
  )
}

export function FeaturesSection() {
  return (
    <SectionShell id="features" className="bg-slate-50">
      <SectionHeader
        title="Your storefront features"
        copy="Everything you need to show your products and take WhatsApp orders from one store link."
      />
      <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {features.map((feature) => {
          const FeatureIcon = feature.icon
          return (
            <article
              key={feature.title}
              className="rounded-2xl border border-slate-200 bg-white p-6 transition duration-200 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-lg"
            >
              <span className={`flex size-14 items-center justify-center rounded-2xl ${feature.tone}`}>
                <FeatureIcon className="size-6" aria-hidden />
              </span>
              <h3 className="font-display mt-5 text-xl font-bold text-slate-950">{feature.title}</h3>
              <p className="mt-2 text-pretty leading-7 text-slate-600">{feature.copy}</p>
            </article>
          )
        })}
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {extraFeatures.map((feature) => (
          <article key={feature.title} className="rounded-2xl border border-slate-200 bg-white px-5 py-4">
            <h3 className="font-display text-base font-bold text-slate-950">{feature.title}</h3>
            <p className="mt-1 text-pretty text-sm leading-6 text-slate-600">{feature.copy}</p>
          </article>
        ))}
      </div>
    </SectionShell>
  )
}

export function HowItWorksSection() {
  return (
    <SectionShell id="how-it-works" className="bg-white">
      <SectionHeader
        title="How it works"
        copy="Four simple steps to open your online store."
      />
      <div className="relative mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
        <div className="absolute left-[12.5%] right-[12.5%] top-[1.45rem] hidden border-t-2 border-dashed border-emerald-200 lg:block" />
        {setupSteps.map((step, index) => (
          <article
            key={step.title}
            className="relative rounded-2xl border border-slate-200 bg-white px-6 pb-7 pt-7 text-center"
          >
            <span className="relative z-10 mx-auto flex size-11 items-center justify-center rounded-full bg-emerald-600 text-lg font-bold text-white ring-8 ring-white">
              {index + 1}
            </span>
            <h3 className="font-display mt-5 text-lg font-bold text-slate-950">{step.title}</h3>
            <p className="mt-2 text-balance text-sm leading-6 text-slate-600">{step.copy}</p>
          </article>
        ))}
      </div>
      <div className="mt-9 text-center">
        <Link
          to="/onboarding"
          className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-7 py-3.5 font-semibold text-white shadow-lg shadow-emerald-200 transition hover:bg-emerald-700"
        >
          Start Your Free Store <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </SectionShell>
  )
}

function LandingStoreCard({ store }: { store: LandingStore }) {
  const [failedArtwork, setFailedArtwork] = useState<string[]>([])
  const artwork = resolveLandingStoreArtwork(store, failedArtwork)

  return (
    <Link
      to={`/stores/${encodeURIComponent(store.id)}`}
      className="group flex w-[84%] min-w-0 shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition duration-200 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 sm:w-auto sm:shrink"
    >
      <article className="flex h-full flex-col">
        <div className="relative flex h-40 items-center justify-center overflow-hidden bg-gradient-to-br from-emerald-700 to-teal-900">
          {artwork.kind === 'image' ? (
            <img
              src={artwork.url}
              alt=""
              className="size-full object-cover transition duration-300 group-hover:scale-105"
              onError={() =>
                setFailedArtwork((failed) =>
                  failed.includes(artwork.url) ? failed : [...failed, artwork.url],
                )
              }
            />
          ) : (
            <span className="max-w-[18rem] px-8 text-center font-display text-2xl font-extrabold leading-tight text-white [text-wrap:balance]">
              {artwork.text}
            </span>
          )}
          <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[0.7rem] font-bold text-emerald-800">
            Local owner
          </span>
          {store.offer ? (
            <span className="absolute right-3 top-3 rounded-full bg-slate-950/85 px-2.5 py-1 text-[0.7rem] font-semibold text-white">
              {store.offer}
            </span>
          ) : null}
        </div>
        <div className="flex flex-1 flex-col p-5">
          <div className="flex items-start justify-between gap-3">
            <h4 className="font-display text-lg font-bold leading-6 text-slate-950">{store.name}</h4>
            {store.rating !== undefined ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-xs font-bold tabular-nums text-slate-900">
                <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden />
                {store.rating}
              </span>
            ) : null}
          </div>
          {store.category ? <p className="mt-2 text-sm text-slate-600">{store.category}</p> : null}
          {store.etaMins !== undefined || store.distanceKm !== undefined ? (
            <p className="mt-3 flex flex-wrap gap-3 text-sm tabular-nums text-slate-500">
              {store.etaMins !== undefined ? (
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-4" aria-hidden /> {store.etaMins} min
                </span>
              ) : null}
              {store.distanceKm !== undefined ? <span>{store.distanceKm} km away</span> : null}
            </p>
          ) : null}
          <span className="mt-auto inline-flex items-center gap-2 pt-5 text-sm font-bold text-emerald-700 group-hover:text-emerald-800">
            Open shop <ArrowRight className="size-4" aria-hidden />
          </span>
        </div>
      </article>
    </Link>
  )
}

/** Same outline and height as a loaded `LandingStoreCard`, so the row does not move when stores arrive. */
function LandingStoreCardSkeleton() {
  return (
    <div className="flex w-[84%] min-w-0 shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm sm:w-auto sm:shrink">
      <Skeleton className="h-40 w-full rounded-none" />
      <div className="flex flex-1 flex-col p-5">
        <Skeleton className="h-6 w-3/5" />
        <Skeleton className="mt-2 h-5 w-2/5" />
        <Skeleton className="mt-3 h-5 w-1/2" />
        <div className="mt-auto pt-5">
          <Skeleton className="h-5 w-24" />
        </div>
      </div>
    </div>
  )
}

function initialLandingLocation(liveApi: boolean) {
  if (liveApi) return getConfirmedLandingLocation()
  return getSavedLocation() ?? FALLBACK_LOCATION
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

export function ExploreStoresSection() {
  const liveApi = isLiveApi()
  const [location, setLocation] = useState<CustomerLocation | null>(() =>
    initialLandingLocation(liveApi),
  )
  const [areaInput, setAreaInput] = useState(() => initialLandingLocation(liveApi)?.label ?? '')
  const [selectedLocation, setSelectedLocation] = useState<CustomerLocation | null>(null)
  const [suggestions, setSuggestions] = useState<LandingLocationSuggestion[]>([])
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const [suggestionStatus, setSuggestionStatus] = useState('')
  const [locating, setLocating] = useState(liveApi && !location)
  const [locationError, setLocationError] = useState('')
  const [stores, setStores] = useState<LandingStore[]>([])
  const [storesLoading, setStoresLoading] = useState(Boolean(location))
  const [storesError, setStoresError] = useState('')
  const [retryKey, setRetryKey] = useState(0)
  const searchRef = useRef<Promise<LandingLocationSearch> | null>(null)
  const suggestionRequest = useRef(0)
  const locationRequest = useRef(0)

  function applyConfirmedLocation(next: CustomerLocation) {
    saveConfirmedLandingLocation(next)
    setLocation(next)
    setAreaInput(next.label)
    setSelectedLocation(null)
    setSuggestions([])
    setActiveSuggestion(-1)
    setLocationError('')
  }

  useEffect(() => {
    if (!liveApi || location) return
    const requestId = ++locationRequest.current
    let cancelled = false
    setLocating(true)
    void detectLandingLocation()
      .then((next) => {
        if (!cancelled && requestId === locationRequest.current) applyConfirmedLocation(next)
      })
      .catch((error) => {
        if (!cancelled && requestId === locationRequest.current) {
          setLocationError(getErrorMessage(error, 'Could not resolve your location.'))
        }
      })
      .finally(() => {
        if (!cancelled && requestId === locationRequest.current) setLocating(false)
      })
    return () => {
      cancelled = true
    }
  }, [liveApi, location])

  useEffect(() => {
    if (
      !liveApi ||
      selectedLocation ||
      areaInput === location?.label ||
      areaInput.trim().length < 2
    ) {
      setSuggestions([])
      setActiveSuggestion(-1)
      return
    }

    const requestId = ++suggestionRequest.current
    const timer = window.setTimeout(() => {
      setSuggestionStatus('Searching for locations…')
      searchRef.current ??= createLandingLocationSearch()
      void searchRef.current
        .then((search) => search.suggestions(areaInput))
        .then((next) => {
          if (requestId !== suggestionRequest.current) return
          setSuggestions(next)
          setActiveSuggestion(next.length ? 0 : -1)
          setSuggestionStatus(
            next.length
              ? `${next.length} location suggestion${next.length === 1 ? '' : 's'} available.`
              : 'No location suggestions found.',
          )
        })
        .catch((error) => {
          if (requestId !== suggestionRequest.current) return
          setSuggestions([])
          setSuggestionStatus('Location suggestions are unavailable.')
          setLocationError(getErrorMessage(error, 'Location suggestions are unavailable.'))
        })
    }, 250)

    return () => {
      suggestionRequest.current += 1
      window.clearTimeout(timer)
    }
  }, [areaInput, liveApi, location?.label, selectedLocation])

  useEffect(() => {
    if (!location) {
      setStores([])
      setStoresLoading(false)
      return
    }

    const controller = new AbortController()
    setStoresLoading(true)
    setStoresError('')
    void catalogService
      .listLandingStores(location, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setStores(next.slice(0, MAX_LANDING_STORE_CARDS))
      })
      .catch((error) => {
        if (!controller.signal.aborted && !isAbortError(error)) {
          setStoresError(getErrorMessage(error, 'Could not load stores for this delivery location.'))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setStoresLoading(false)
      })
    return () => controller.abort()
  }, [location, retryKey])

  async function chooseSuggestion(suggestion: LandingLocationSuggestion) {
    const requestId = ++locationRequest.current
    const selectionId = ++suggestionRequest.current
    setLocating(false)
    setSuggestionStatus('Validating the selected location…')
    setLocationError('')
    try {
      searchRef.current ??= createLandingLocationSearch()
      const next = await (await searchRef.current).select(suggestion.id)
      if (
        requestId !== locationRequest.current ||
        selectionId !== suggestionRequest.current
      ) {
        return
      }
      setSelectedLocation(next)
      setAreaInput(next.label)
      setSuggestions([])
      setActiveSuggestion(-1)
      setSuggestionStatus('Location selected. Choose Find shops near me to confirm it.')
    } catch (error) {
      if (
        requestId !== locationRequest.current ||
        selectionId !== suggestionRequest.current
      ) {
        return
      }
      setSelectedLocation(null)
      setSuggestions([])
      setActiveSuggestion(-1)
      setLocationError(getErrorMessage(error, 'Choose another location suggestion.'))
      setSuggestionStatus('Try a nearby address or search by pincode.')
    }
  }

  function dismissSuggestions() {
    suggestionRequest.current += 1
    setSuggestions([])
    setActiveSuggestion(-1)
    const search = searchRef.current
    if (search) void search.then((adapter) => adapter.reset()).catch(() => undefined)
  }

  function onLocationKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      dismissSuggestions()
      return
    }
    if (!suggestions.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveSuggestion((current) => (current + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveSuggestion((current) =>
        current <= 0 ? suggestions.length - 1 : current - 1,
      )
    } else if (event.key === 'Enter' && activeSuggestion >= 0) {
      event.preventDefault()
      void chooseSuggestion(suggestions[activeSuggestion])
    }
  }

  function onSearchStores(event: FormEvent) {
    event.preventDefault()
    if (selectedLocation) {
      locationRequest.current += 1
      applyConfirmedLocation(selectedLocation)
    }
  }

  async function onUseMyLocation() {
    const requestId = ++locationRequest.current
    setLocating(true)
    setLocationError('')
    setSuggestionStatus('')
    try {
      const next = await detectLandingLocation()
      if (requestId === locationRequest.current) applyConfirmedLocation(next)
    } catch (error) {
      if (requestId === locationRequest.current) {
        setLocationError(getErrorMessage(error, 'Could not resolve your location.'))
      }
    } finally {
      if (requestId === locationRequest.current) setLocating(false)
    }
  }

  return (
    <section id="explore" className="relative isolate overflow-hidden scroll-mt-24 marketing-gutter py-16 sm:py-24">
      <div
        className="pointer-events-none absolute inset-0 -z-10"
        aria-hidden
        style={{
          background:
            'radial-gradient(90% 60% at 50% -10%, #ecfdf5, transparent 60%), linear-gradient(#f8fafc, #ffffff)',
        }}
      />
      <div className="marketing-measure">
        <header className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-600 sm:text-sm">
            Local marketplace
          </p>
          <h2 className="mt-3 text-balance font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl lg:text-[2.65rem]">
            Help nearby customers discover your business
          </h2>
          <p className="mt-3 text-balance text-base leading-7 text-slate-600 sm:text-lg">
            Customers can search local businesses by location and category. A marketplace listing gives extra visibility. It does not guarantee orders or sales.
          </p>
        </header>

        <div className="mx-auto mt-10 w-full max-w-3xl rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center gap-3.5">
            <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-emerald-600 text-white ring-4 ring-emerald-50">
              <MapPin className="size-5" aria-hidden />
              {location ? (
                <span
                  className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-white bg-orange-500"
                  aria-hidden
                />
              ) : null}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[0.7rem] font-bold uppercase tracking-[0.14em] text-emerald-700">
                {location ? 'Delivering to' : 'Set your delivery point'}
              </p>
              <p className="line-clamp-2 font-display text-base leading-snug font-bold text-slate-950 sm:text-lg">
                {location?.label ??
                  (locating
                    ? 'Finding your location…'
                    : 'Search an area or use your current location')}
              </p>
            </div>
            {location ? (
              <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold tabular-nums text-emerald-700">
                {location.serviceArea}
              </span>
            ) : null}
          </div>

          {liveApi ? (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <form onSubmit={onSearchStores} className="flex flex-col gap-2 sm:flex-row">
                <div className="relative min-w-0 flex-1">
                  <label className="sr-only" htmlFor="explore-area">
                    {location ? 'Search for another area' : 'Search your delivery area'}
                  </label>
                  <div className="flex min-h-12 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3 transition focus-within:border-emerald-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-100">
                    <Search className="size-4 shrink-0 text-slate-400" aria-hidden />
                    <ShadcnInput
                      id="explore-area"
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={suggestions.length > 0}
                      aria-controls="explore-area-suggestions"
                      aria-activedescendant={
                        activeSuggestion >= 0
                          ? `explore-area-suggestion-${activeSuggestion}`
                          : undefined
                      }
                      aria-describedby="explore-area-status"
                      aria-busy={suggestionStatus === 'Searching for locations…'}
                      autoComplete="off"
                      value={areaInput}
                      onFocus={(event) => {
                        if (areaInput === location?.label) event.currentTarget.select()
                      }}
                      onChange={(event) => {
                        locationRequest.current += 1
                        setLocating(false)
                        setLocationError('')
                        setAreaInput(event.target.value)
                        setSelectedLocation(null)
                      }}
                      onKeyDown={onLocationKeyDown}
                      onBlur={() => window.setTimeout(dismissSuggestions, 120)}
                      placeholder="Search area, landmark, or pincode"
                      className="h-auto min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 py-2.5 text-sm shadow-none placeholder:text-slate-400 focus-visible:border-0 focus-visible:ring-0"
                    />
                    {selectedLocation ? (
                      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
                        <Check className="size-3" aria-hidden />
                      </span>
                    ) : null}
                  </div>

                  {suggestions.length ? (
                    <div className="absolute z-30 mt-2 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                      <ul
                        id="explore-area-suggestions"
                        role="listbox"
                        className="max-h-64 overflow-y-auto p-1"
                      >
                        {suggestions.map((suggestion, index) => (
                          <li
                            id={`explore-area-suggestion-${index}`}
                            key={suggestion.id}
                            role="option"
                            aria-selected={index === activeSuggestion}
                          >
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => void chooseSuggestion(suggestion)}
                              className={`h-auto w-full justify-start gap-2.5 whitespace-normal rounded-lg px-3 py-2.5 text-left ${
                                index === activeSuggestion
                                  ? 'bg-emerald-50 text-emerald-950'
                                  : 'text-slate-800 hover:bg-slate-50'
                              }`}
                            >
                              <span
                                className="grid size-7 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-600"
                              >
                                <MapPin className="size-3.5" aria-hidden />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold leading-5">
                                  {suggestion.label}
                                </span>
                                {suggestion.secondaryLabel ? (
                                  <span className="block text-xs font-normal leading-5 text-slate-500">
                                    {suggestion.secondaryLabel}
                                  </span>
                                ) : null}
                              </span>
                            </Button>
                          </li>
                        ))}
                      </ul>
                      <p className="border-t border-slate-100 px-3 py-1.5 text-right text-[0.65rem] text-slate-400">
                        Powered by{' '}
                        <a
                          href="https://photon.komoot.io/"
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-slate-500 hover:underline"
                        >
                          Photon
                        </a>{' '}
                        · ©{' '}
                        <a
                          href="https://www.openstreetmap.org/copyright"
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-slate-500 hover:underline"
                        >
                          OpenStreetMap
                        </a>
                      </p>
                    </div>
                  ) : null}
                </div>

                <Button
                  type="submit"
                  disabled={!selectedLocation}
                  className="min-h-12 shrink-0 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 sm:min-w-32"
                >
                  Find shops near me
                </Button>
              </form>

              <div className="mt-2.5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void onUseMyLocation()}
                  disabled={locating}
                  className="h-8 justify-start px-1 text-xs font-semibold text-emerald-700 hover:bg-transparent hover:text-emerald-800 disabled:opacity-60"
                >
                  <LocateFixed className={`size-4 ${locating ? 'animate-pulse' : ''}`} aria-hidden />
                  {locating ? 'Finding location…' : 'Near me'}
                </Button>
                <p
                  id="explore-area-status"
                  role="status"
                  aria-live="polite"
                  className="min-h-4 text-xs text-slate-500 sm:text-right"
                >
                  {suggestionStatus}
                </p>
              </div>

              {locationError ? (
                <p role="alert" className="mt-2 text-xs font-medium text-rose-600">
                  {locationError}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-2 text-xs text-slate-500">
                <span className="inline-block size-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden />
                Demo mode — showing a sample delivery area. Live search finds real neighbourhoods.
              </p>
              <Link to="/stores" className="text-sm font-bold text-emerald-700 hover:text-emerald-800">
                Find shops near me
              </Link>
            </div>
          )}
        </div>

        <div className="mt-8 flex items-end justify-between gap-4">
          <h3 className="min-w-0 font-display text-lg font-bold text-slate-950 sm:text-xl">
            {location ? `Shops near ${location.label}` : 'Shops near you'}
          </h3>
          {location ? (
            <Link
              to="/stores"
              className="inline-flex shrink-0 items-center gap-1.5 text-sm font-bold text-emerald-700 transition hover:text-emerald-800"
            >
              Neighbourhood Market <ArrowRight className="size-4" aria-hidden />
            </Link>
          ) : null}
        </div>

        {storesLoading ? (
          <div aria-busy="true" className="-mx-(--marketing-gutter) mt-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-(--marketing-gutter) pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3">
            <span role="status" className="sr-only">Loading stores</span>
            {Array.from({ length: 3 }, (_, index) => (
              <LandingStoreCardSkeleton key={index} />
            ))}
          </div>
        ) : null}
        {!storesLoading && storesError ? (
          <LoadError className="mt-4" onRetry={() => setRetryKey((key) => key + 1)} />
        ) : null}
        {!storesLoading && !storesError && location && stores.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-slate-200 bg-white px-5 py-10 text-center">
            <h4 className="font-display text-lg font-bold text-slate-950">No shops match that yet</h4>
            <p className="mt-2 text-sm text-slate-600">Invite a neighbourhood shop to open here.</p>
            <Link to="/onboarding" className="mt-4 inline-flex text-sm font-bold text-emerald-700 hover:text-emerald-800">
              Invite a neighbourhood shop
            </Link>
          </div>
        ) : null}
        {!storesLoading && !storesError && stores.length ? (
          <div className="-mx-(--marketing-gutter) mt-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-(--marketing-gutter) pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3">
            {stores.map((store) => (
              <LandingStoreCard key={store.id} store={store} />
            ))}
          </div>
        ) : null}

        <p className="mt-8 text-center">
          <Link
            to="/stores"
            className="inline-flex items-center gap-2 text-sm font-bold text-emerald-700 hover:text-emerald-800"
          >
            Search shops by location and category <ArrowRight className="size-4" aria-hidden />
          </Link>
        </p>
      </div>
    </section>
  )
}

export function CategoriesSection() {
  return (
    <SectionShell id="categories" className="bg-white">
      <SectionHeader
        title="Suitable for local businesses like yours"
        copy="MithraDirect works for food, grocery, fashion, handmade goods and other neighbourhood businesses."
      />
      <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {businessCategories.map(({ icon: CategoryIcon, label }) => (
          <article
            key={label}
            className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-4"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <CategoryIcon className="size-5" aria-hidden />
            </span>
            <h3 className="text-sm font-semibold text-slate-800">{label}</h3>
          </article>
        ))}
      </div>
    </SectionShell>
  )
}

export function SampleStoresSection() {
  return (
    <SectionShell id="sample-stores" className="bg-slate-50">
      <SectionHeader
        title="Sample vendor storefronts"
        copy="Open a live sample store and see how a local business can look on MithraDirect."
      />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sampleStores.map((store) => (
          <Link
            key={store.id}
            to={store.path}
            className="rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
          >
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-700">{store.businessType}</p>
            <h3 className="font-display mt-2 text-lg font-bold text-slate-950">{store.name}</h3>
            <p className="mt-1 text-sm text-slate-500">{store.city}</p>
            <p className="mt-3 text-pretty text-sm leading-6 text-slate-600">{store.pitch}</p>
            <span className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-emerald-700">
              Open store <ArrowRight className="size-4" aria-hidden />
            </span>
          </Link>
        ))}
      </div>
      <div className="mt-8 text-center">
        <Link
          to="/demo-stores"
          className="inline-flex items-center gap-2 rounded-full border-2 border-emerald-600 bg-white px-6 py-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50"
        >
          Explore Sample Stores <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </SectionShell>
  )
}

export function FaqSection() {
  return (
    <SectionShell id="faq" className="bg-white">
      <SectionHeader
        title="Frequently asked questions"
        copy="Simple answers for local business owners who want to sell online."
      />
      <div className="mx-auto mt-10 grid max-w-3xl gap-3">
        {faqs.map((item) => (
          <details
            key={item.question}
            className="rounded-2xl border border-slate-200 bg-white px-5 py-4 open:border-emerald-200"
          >
            <summary className="cursor-pointer font-display text-base font-bold text-slate-950">
              {item.question}
            </summary>
            <p className="mt-3 text-pretty text-sm leading-6 text-slate-600">{item.answer}</p>
          </details>
        ))}
      </div>
      <p className="mt-6 text-center text-sm text-slate-600">
        <Link to="/faq" className="font-semibold text-emerald-700 hover:underline">
          Read the full FAQ
        </Link>
        {' · '}
        <Link to="/about" className="font-semibold text-emerald-700 hover:underline">
          About MithraDirect
        </Link>
      </p>
    </SectionShell>
  )
}

export function InvitationSection() {
  return (
    <section className="marketing-gutter bg-white py-16 sm:py-20">
      <div className="marketing-measure overflow-hidden rounded-3xl bg-gradient-to-r from-emerald-800 via-emerald-700 to-emerald-600 px-6 py-12 text-center text-white sm:px-12">
        <h2 className="text-balance font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
          Start your own online store
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-balance text-base leading-7 text-emerald-50 sm:text-lg">
          Create your branded storefront, share it with customers, and join the local marketplace.
          Shop local. Support local. Grow together.
        </p>
        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            to="/onboarding"
            className="rounded-full bg-emerald-500 px-7 py-3 font-bold text-white transition hover:bg-emerald-400"
          >
            Start Your Free Store
          </Link>
          <a
            href="#sample-stores"
            className="inline-flex items-center justify-center gap-2 rounded-full border-2 border-white/60 px-7 py-3 font-bold text-white transition hover:bg-white/10"
          >
            Explore Sample Stores
          </a>
        </div>
      </div>
    </section>
  )
}
