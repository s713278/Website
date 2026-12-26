import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Clock3,
  Repeat,
  Search,
  ShoppingBag,
  Store,
  Truck,
  type LucideIcon,
} from 'lucide-react'
import demoHero from '@/assets/marketing/demo-stores-hero.png'
import demoCta from '@/assets/marketing/demo-stores-cta.png'
import { MarketingFooter } from '@/modules/marketing/components/MarketingFooter'
import { VendorSupport } from '@/modules/marketing/components/VendorSupport'
import {
  DEMO_BUSINESS_TYPES,
  DEMO_SELLING_MODELS,
  DEMO_STORES,
  demoStoreCountLabel,
  demoStorePreviewUrl,
  demoStoreUrl,
  demoStoresEmptyMessage,
  filterDemoStores,
  isDemoBusinessType,
  isDemoSellingModel,
  type DemoStore,
} from '@/modules/marketing/lib/demo-stores'
import { vendorSupportWhatsAppHref } from '@/modules/marketing/lib/vendor-support'
import { cn } from '@/shared/lib/utils'

const primaryButton =
  'inline-flex min-h-11 items-center justify-center rounded-full bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600'
const secondaryButton =
  'inline-flex min-h-11 items-center justify-center rounded-full border border-emerald-600 bg-white px-5 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600'
const chipClass =
  'min-h-11 shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600'
const sectionTitle = 'font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-[1.75rem]'

const SELLING_MODEL_CARDS: readonly {
  model: string
  title: string
  copy: string
  icon: LucideIcon
}[] = [
  {
    model: 'Store website',
    title: 'Your own store link',
    copy: 'Get a ready store website in minutes. Share it on Instagram and WhatsApp. No coding, no separate site to build.',
    icon: Store,
  },
  {
    model: 'Pre-order',
    title: 'Take orders before you make',
    copy: 'Useful for cakes, party food, and fresh batches. Customers order ahead, and you prepare for that date.',
    icon: Clock3,
  },
  {
    model: 'Subscription',
    title: 'Repeat daily or weekly orders',
    copy: 'Useful for milk, tiffin, and staples. Customers can commit to a repeating delivery plan for the sizes they need.',
    icon: Repeat,
  },
  {
    model: 'Home delivery',
    title: 'Drop to the customer',
    copy: 'Set your delivery area and charge. Nearby customers order, and you fulfil from your shop or kitchen.',
    icon: Truck,
  },
  {
    model: 'Store pickup',
    title: 'Customer collects from you',
    copy: 'Offer pickup, delivery, or both. Pickup suits bakeries, tiffin, and shops where buyers already walk in.',
    icon: ShoppingBag,
  },
]

const CHECK_STEPS = [
  'Preview the store that matches your business on a phone.',
  'Tap a product and check size and price.',
  'See how your customer would order on WhatsApp.',
]

const HELP_HREF = vendorSupportWhatsAppHref('Demo - I sell ')
const CLOSING_HREF = vendorSupportWhatsAppHref('I saw the demo stores')

function PhonePreview({
  src,
  title,
  large = false,
  load = true,
  interactive = false,
}: {
  src: string
  title: string
  large?: boolean
  load?: boolean
  interactive?: boolean
}) {
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    setLoaded(false)
  }, [src, load])

  return (
    <div
      className={cn(
        large
          ? 'flex h-full min-h-0 w-full flex-col sm:max-w-[24.5rem] sm:rounded-[1.45rem] sm:bg-slate-900 sm:p-[0.38rem] sm:shadow-[0_16px_32px_rgba(17,24,39,0.18)]'
          : 'w-full sm:w-[min(24.5rem,100%)] sm:rounded-[1.45rem] sm:bg-slate-900 sm:p-[0.38rem] sm:shadow-[0_16px_32px_rgba(17,24,39,0.18)]',
      )}
    >
      <div
        className={cn(
          'relative overflow-hidden bg-white',
          large
            ? 'h-full min-h-0 w-full flex-1 rounded-2xl border border-slate-200 sm:rounded-[1.15rem] sm:border-0'
            : 'h-[min(42rem,82dvh)] w-full rounded-2xl border border-slate-200 sm:h-[min(40rem,78dvh)] sm:rounded-[1.15rem] sm:border-0',
        )}
      >
        {!loaded ? (
          <p className="absolute inset-0 z-[1] m-0 grid place-items-center bg-emerald-50 p-3 text-center text-[0.75rem] font-semibold text-emerald-800">
            Loading store…
          </p>
        ) : null}
        {load ? (
          <iframe
            className={cn(
              'absolute inset-0 h-full w-full max-w-none border-0 bg-white',
              !interactive && 'pointer-events-none',
            )}
            title={title}
            src={src}
            tabIndex={interactive ? undefined : -1}
            onLoad={() => setLoaded(true)}
          />
        ) : null}
      </div>
    </div>
  )
}

function DemoCard({
  store,
  onPreview,
  onCopy,
}: {
  store: DemoStore
  onPreview: (store: DemoStore, trigger: HTMLElement) => void
  onCopy: (url: string) => void
}) {
  const url = demoStoreUrl(store)
  const cardRef = useRef<HTMLElement>(null)
  const [nearViewport, setNearViewport] = useState(() => typeof IntersectionObserver !== 'function')

  useEffect(() => {
    const card = cardRef.current
    if (!card || nearViewport || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true)
          observer.disconnect()
        }
      },
      { rootMargin: '240px' },
    )
    observer.observe(card)
    return () => observer.disconnect()
  }, [nearViewport])

  return (
    <article
      ref={cardRef}
      data-demo-card={store.id}
      className="flex h-full flex-col rounded-[1.35rem] border border-slate-200 bg-white p-3 shadow-[0_10px_28px_rgba(15,23,42,0.05)] sm:p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.68rem] font-bold tracking-wide text-slate-600 uppercase">
          Demo
        </span>
        <span className="text-[0.68rem] font-bold tracking-wide text-emerald-700 uppercase">{store.businessType}</span>
      </div>

      <div className="flex flex-1 flex-col gap-3">
        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            className="flex w-full cursor-pointer justify-center rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:max-w-[24.5rem] sm:rounded-[1.45rem]"
            aria-label={`Preview ${store.name} on phone`}
            onClick={(event) => onPreview(store, event.currentTarget)}
          >
            <PhonePreview src={demoStorePreviewUrl(store)} title={`${store.name} mobile preview`} load={nearViewport} />
          </button>
          <button
            type="button"
            className="min-h-11 whitespace-nowrap rounded-full px-1 text-sm font-semibold text-emerald-800 transition hover:text-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            onClick={(event) => onPreview(store, event.currentTarget)}
          >
            Preview on phone
          </button>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <h3 className="font-display text-[1.05rem] leading-snug font-semibold break-words text-slate-900">{store.name}</h3>
          <p className="text-sm text-slate-500">{store.city}</p>
          <p className="text-sm leading-5 text-slate-500">{store.pitch}</p>
          <ul className="flex flex-wrap gap-1.5" aria-label="Selling models">
            {store.tags.map((tag) => (
              <li key={tag} className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                {tag}
              </li>
            ))}
          </ul>
          <div>
            <p className="text-sm font-semibold text-slate-800">What to look at in 60 seconds</p>
            <ul className="mt-1 list-disc pl-4 text-sm leading-5 text-slate-700">
              {store.lookAt.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-auto grid grid-cols-1 gap-2 min-[420px]:grid-cols-[minmax(0,1fr)_auto]">
          <a
            className={cn(primaryButton, 'min-h-10 w-full px-3.5')}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open store
            <span className="sr-only">: {store.name}</span>
          </a>
          <button
            type="button"
            className={cn(secondaryButton, 'min-h-10 w-full px-3.5 min-[420px]:w-auto')}
            onClick={() => onCopy(url)}
            aria-label={`Copy link for ${store.name}`}
          >
            Copy link
          </button>
        </div>
      </div>
    </article>
  )
}

function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        chipClass,
        pressed
          ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
          : 'border-slate-200 bg-white text-slate-900 hover:border-emerald-300',
      )}
    >
      {children}
    </button>
  )
}

export function DemoStoresPage() {
  const [params, setParams] = useSearchParams()
  const typeParam = params.get('type')
  const sellParam = params.get('sell')
  const activeType = isDemoBusinessType(typeParam) ? typeParam : 'all'
  const activeSell = isDemoSellingModel(sellParam) ? sellParam : 'all'
  const [query, setQuery] = useState('')
  const [toast, setToast] = useState('')
  const [preview, setPreview] = useState<DemoStore | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const openSupport = useRef<(opener: HTMLElement) => void>(() => {})

  const visible = filterDemoStores(DEMO_STORES, { type: activeType, sellingModel: activeSell, query })
  const empty = demoStoresEmptyMessage(activeSell, query)

  useEffect(() => {
    const previous = document.title
    document.title = 'Demo Stores — See a store like yours | MithraDirect'
    const target = window.location.hash ? document.getElementById(decodeURIComponent(window.location.hash.slice(1))) : null
    if (target) target.scrollIntoView({ block: 'start' })
    else window.scrollTo(0, 0)
    return () => {
      document.title = previous
    }
  }, [])

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
  }, [])

  const updateParam = (key: 'type' | 'sell', value: string) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value === 'all') next.delete(key)
        else next.set(key, value)
        return next
      },
      { replace: true },
    )
  }

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2800)
  }, [])

  const copyLink = useCallback(
    async (url: string) => {
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
        await navigator.clipboard.writeText(url)
        showToast('Store link copied')
      } catch {
        showToast(`Copy this link: ${url}`)
      }
    },
    [showToast],
  )

  const openPreview = (store: DemoStore, trigger: HTMLElement) => {
    returnFocus.current = trigger
    setPreview(store)
  }

  const closePreview = useCallback(() => {
    setPreview(null)
    returnFocus.current?.focus()
  }, [])

  useEffect(() => {
    if (!preview) return
    closeButton.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closePreview()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('a[href], button, iframe')]
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [preview, closePreview])

  return (
    <div className="overflow-x-clip bg-white">
      <section className="overflow-hidden bg-[radial-gradient(ellipse_70%_110%_at_88%_42%,rgba(16,185,129,0.24),transparent_66%),linear-gradient(180deg,#eefaf4_0%,#f7fdf9_55%,#ffffff_100%)] py-8 sm:py-12 lg:py-14">
        <div className="marketing-gutter">
          <div className="marketing-measure grid items-center gap-6 lg:grid-cols-[minmax(34rem,1fr)_minmax(0,1fr)] lg:gap-4">
            <div className="min-w-0">
              <p className="mb-2 font-display text-xs font-bold tracking-[0.08em] text-emerald-700 uppercase">Live demo stores</p>
              <h1 className="font-display text-[2rem] leading-tight font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-5xl">
                See a store <span className="text-emerald-700">like yours</span>
              </h1>
              <p className="mt-4 max-w-2xl text-base text-slate-500 sm:text-lg">
                Open a real MithraDirect store. Browse as your customer would. No login needed. Built for small vendors who sell in more than one way.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <a
                  href="#live-stores"
                  className={cn(primaryButton, 'w-full sm:w-auto')}
                  onClick={(event) => {
                    event.preventDefault()
                    document.getElementById('live-stores')?.scrollIntoView({ block: 'start' })
                    window.history.replaceState(null, '', '#live-stores')
                  }}
                >
                  Preview live stores
                </a>
                <a
                  href="#what-you-sell"
                  className={cn(secondaryButton, 'w-full sm:w-auto')}
                  onClick={(event) => {
                    event.preventDefault()
                    document.getElementById('what-you-sell')?.scrollIntoView({ block: 'start' })
                    window.history.replaceState(null, '', '#what-you-sell')
                  }}
                >
                  What do you sell?
                </a>
                <Link to="/onboarding" className={cn(secondaryButton, 'w-full sm:w-auto')}>
                  Start Your Store Free
                </Link>
              </div>
            </div>
            <img
              src={demoHero}
              alt=""
              width={704}
              height={360}
              className="mx-auto h-auto w-full max-w-[22rem] object-contain sm:max-w-[30rem] lg:max-w-none lg:justify-self-end"
            />
          </div>
        </div>
      </section>

      <section className="py-12" id="how-you-sell">
        <div className="marketing-gutter">
          <div className="marketing-measure">
            <h2 className={sectionTitle}>How small vendors can sell</h2>
            <p className="mt-2 max-w-3xl text-slate-500">
              A neighbourhood shop can take orders the way its customers already buy. These models are for small vendors setting up their own store.
            </p>
            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {SELLING_MODEL_CARDS.map((card) => {
                const Icon = card.icon
                return (
                  <article key={card.model} className="flex min-w-0 gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold tracking-wide text-emerald-700 uppercase">{card.model}</p>
                      <h3 className="mt-1 font-display text-lg font-semibold text-slate-900">{card.title}</h3>
                      <p className="mt-1.5 text-sm leading-6 text-slate-500">{card.copy}</p>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="scroll-mt-24 py-10" id="what-you-sell">
        <div className="marketing-gutter">
          <div className="marketing-measure">
            <h2 className={sectionTitle}>What do you sell?</h2>
            <p className="mt-2 text-slate-500">Pick your business type. We will show a live store that looks like yours.</p>
            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Business type">
              {DEMO_BUSINESS_TYPES.map((type) => (
                <Chip key={type.id} pressed={activeType === type.id} onClick={() => updateParam('type', type.id)}>
                  {type.label}
                </Chip>
              ))}
            </div>
            <label className="relative mt-4 block w-full sm:max-w-sm">
              <span className="sr-only">Search demo stores</span>
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search bakery, dairy, store name…"
                autoComplete="off"
                className="min-h-11 w-full rounded-full border border-slate-200 py-3 pr-4 pl-10 text-base outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />
            </label>
            <h2 className="mt-6 font-display text-xl font-bold tracking-tight text-slate-900">How do you sell?</h2>
            <p className="mt-2 text-slate-500">
              Filter by the selling model closest to your shop. Live demos currently show a store website and home delivery. Home bakery and cloud kitchen are the closest fits for pre-order. Subscription and store pickup are available when you set up your own store.
            </p>
            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Selling model">
              {DEMO_SELLING_MODELS.map((model) => (
                <Chip key={model.id} pressed={activeSell === model.id} onClick={() => updateParam('sell', model.id)}>
                  {model.label}
                </Chip>
              ))}
            </div>
            <p className="mt-3 text-sm font-semibold text-emerald-700" aria-live="polite">
              {demoStoreCountLabel(visible.length)}
            </p>
          </div>
        </div>
      </section>

      <section className="scroll-mt-24 py-10" id="live-stores">
        <div className="marketing-gutter">
          <div className="marketing-measure">
            <h2 className={sectionTitle}>Open a live store</h2>
            <p className="mt-2 text-slate-500">
              Each card shows a phone preview of the live shop. Open the preview, check sizes and prices, then copy the link for WhatsApp.
            </p>

            {visible.length > 0 ? (
              <div className="mt-6 grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
                {visible.map((store) => (
                  <DemoCard key={store.id} store={store} onPreview={openPreview} onCopy={copyLink} />
                ))}
              </div>
            ) : (
              <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4" role="status">
                <strong className="text-slate-900">{empty.title}</strong>
                <p className="mt-1 text-slate-600">{empty.copy}</p>
                <a className={cn(primaryButton, 'mt-4')} href={HELP_HREF} target="_blank" rel="noopener noreferrer">
                  WhatsApp us
                </a>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="py-10">
        <div className="marketing-gutter">
          <div className="marketing-measure">
            <h2 className={sectionTitle}>Check a demo in 60 seconds</h2>
            <ol className="mt-5 grid list-none gap-3 p-0 md:grid-cols-3">
              {CHECK_STEPS.map((step, index) => (
                <li key={step} className="grid grid-cols-[auto_1fr] items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-4 text-sm text-slate-700">
                  <span className="grid size-8 place-items-center rounded-full bg-emerald-50 font-bold text-emerald-800">{index + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <div className="marketing-gutter pb-10">
        <section className="marketing-measure mb-5 rounded-[1.75rem] border border-emerald-100 bg-[#f3fbf6] px-6 py-7 sm:px-8">
          <h2 className="font-display text-2xl font-bold text-slate-900">Don’t see your business?</h2>
          <p className="mt-2 text-slate-600">
            Tell us what you sell. We will show you the closest live store. This also tells us which demo to add next.
          </p>
          <div className="mt-4">
            <a className={primaryButton} href={HELP_HREF} target="_blank" rel="noopener noreferrer">
              WhatsApp us
            </a>
          </div>
        </section>

        <section className="marketing-measure relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-emerald-800 to-emerald-700 px-6 pt-7 pb-24 text-white sm:px-8 sm:pt-8 sm:pb-28">
          <div className="relative z-[1] max-w-xl">
            <h2 className="font-display text-2xl font-bold">Liked what you saw?</h2>
            <p className="mt-2">Start your own store. 14-day free trial. Your customers, zero commission.</p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link to="/onboarding" className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-white px-5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 sm:w-auto">
                Start Your Store Free
              </Link>
              <a
                href={CLOSING_HREF}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-white/60 px-5 text-sm font-semibold text-white transition hover:bg-white/10 sm:w-auto"
              >
                WhatsApp us
              </a>
            </div>
          </div>
          <img
            src={demoCta}
            alt=""
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full object-cover object-right-bottom sm:h-36"
          />
        </section>
      </div>

      <MarketingFooter onOpenSupport={(opener) => openSupport.current(opener)} />
      <VendorSupport openSupport={openSupport} />

      {preview ? (
        <div className="fixed inset-0 z-[80] flex items-stretch justify-center sm:items-center sm:p-4">
          <div className="absolute inset-0 bg-slate-900/55" onClick={closePreview} aria-hidden />
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="demo-preview-title"
            className="relative z-[1] flex h-[100dvh] w-full max-w-none flex-col gap-2 overflow-hidden bg-white px-0 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-xl sm:h-[min(52rem,calc(100dvh-2rem))] sm:max-w-[28rem] sm:gap-3 sm:rounded-3xl sm:p-4"
          >
            <div className="flex w-full shrink-0 items-center justify-between gap-3 px-3 sm:px-0">
              <h2 id="demo-preview-title" className="min-w-0 truncate font-display text-base font-semibold text-slate-900">
                {preview.name}
              </h2>
              <button ref={closeButton} type="button" className={cn(secondaryButton, 'min-h-10 shrink-0 px-4')} onClick={closePreview}>
                Close
              </button>
            </div>
            <div className="flex min-h-0 flex-1 justify-center overflow-hidden">
              <PhonePreview src={demoStorePreviewUrl(preview)} title={`${preview.name} mobile preview`} large interactive />
            </div>
            <div className="grid w-full shrink-0 grid-cols-[minmax(0,1fr)_auto] gap-2 px-3 sm:px-0">
              <a className={primaryButton} href={demoStoreUrl(preview)} target="_blank" rel="noopener noreferrer">
                Open store
              </a>
              <button type="button" className={secondaryButton} onClick={() => copyLink(demoStoreUrl(preview))}>
                Copy link
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div
        role="status"
        aria-live="polite"
        className={cn(
          'pointer-events-none fixed bottom-24 left-1/2 z-[90] max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-center text-sm text-white shadow-lg transition-opacity lg:bottom-6',
          toast ? 'opacity-100' : 'opacity-0',
        )}
      >
        {toast}
      </div>
    </div>
  )
}
