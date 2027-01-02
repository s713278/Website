import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { LayoutGridIcon, MapPinIcon, MessageCircleIcon, PlusIcon, SearchIcon, ShoppingBagIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { resolveTrustIcon } from '@/modules/storefront/lib/trust-icons'
import type { ProductReference } from '@/shared/api'
import { applyStoreTheme, clearStoreTheme, normalizeHex } from '@/shared/lib/theme'
import {
  peekReferenceItems,
  productReferenceCacheKey,
  referenceCacheRevision,
  subscribeReferenceCache,
} from '../../lib/onboarding-catalog-cache'
import { bestContrastText, validateDraftSku } from '../../lib/onboarding-validation'
import type { PhonePreviewAccountParts } from '../../lib/phone-preview-catalog'
import { mixHex, previewInk, readableOn } from '../../lib/preview-colors'
import type { VendorOnboardingDraftV1 } from '../../types/onboarding'

type StorefrontPreviewProps = {
  draft: VendorOnboardingDraftV1
  logoUrl: string | null
  bannerUrl: string | null
  fullPage?: boolean
  /** The setup wizard's live stage: the screen follows the vendor's step. */
  onboardingBranding?: boolean
  /** Catalog parts shown from the account summary instead of the draft. */
  accountParts?: PhonePreviewAccountParts
}

type PreviewProduct = {
  id: number
  name: string
  categoryId: number | null
  imageUrl: string | null
  price?: number
  listPrice?: number
  sizeLabel?: string
}

/** The one elevated surface inside the shop: cards, notes and the store details. */
const PANEL = 'rounded-2xl border border-[var(--store-border)] bg-[var(--store-panel)]'
const HIDE_SCROLLBAR = '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden'

function rupees(amount: number) {
  return `₹${amount.toLocaleString('en-IN')}`
}

/**
 * Each product at its first saleable size, with how many more there are. A photo a saved
 * product came back without is taken from its category's loaded catalog page, if any.
 * Photos only: the customer storefront shows no catalog icons.
 */
function draftProducts(draft: VendorOnboardingDraftV1): PreviewProduct[] {
  return draft.products.map((product) => {
    const imageUrl = product.imageUrl
      ?? peekReferenceItems<ProductReference>(
        productReferenceCacheKey(draft.catalogSource, product.categoryId),
      ).find((item) => item.id === product.id)?.imageUrl
      ?? null
    const siblings = draft.skus.filter((sku) => sku.productId === product.id)
    const sellable = siblings.filter((sku) => sku.active && validateDraftSku(sku, siblings).length === 0)
    const first = sellable[0]
    const more = sellable.length - 1
    return {
      id: product.id,
      name: product.name,
      categoryId: product.categoryId,
      imageUrl,
      price: first?.salePrice ?? undefined,
      listPrice: first && (first.listPrice ?? 0) > (first.salePrice ?? 0) ? (first.listPrice ?? undefined) : undefined,
      sizeLabel: first
        ? `${first.quantity} ${first.unit}${more > 0 ? ` · +${more} ${more === 1 ? 'size' : 'sizes'}` : ''}`
        : undefined,
    }
  })
}

function PreviewImage({ src, alt, className, fallback }: { src: string | null; alt: string; className?: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  if (!src || failed) return fallback
  return <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />
}

function StoreHeader({ storeName, location, logoUrl, large }: {
  storeName: string
  location: string
  logoUrl: string | null
  large: boolean
}) {
  const initials = storeName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  return (
    <header className={cn('border-b border-[var(--store-border)] bg-[var(--store-panel)]', !large && 'sticky top-0 z-10')}>
      <div className={cn('flex items-center', large ? 'mx-auto max-w-6xl gap-3 px-4 py-3 sm:px-6' : 'gap-2.5 px-3 py-2')}>
        <div className={cn('shrink-0 overflow-hidden rounded-xl ring-1 ring-[var(--store-border)]', large ? 'size-11' : 'size-9')}>
          <PreviewImage
            src={logoUrl}
            alt="Store logo preview"
            className="block size-full object-cover"
            fallback={(
              <span aria-hidden="true" className={cn('grid size-full place-items-center bg-[var(--store-theme)] font-display font-bold text-[var(--primary-foreground)]', large ? 'text-sm' : 'text-xs')}>
                {initials}
              </span>
            )}
          />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className={cn('truncate font-display leading-tight font-bold', large ? 'text-lg' : 'text-[13px]')}>{storeName}</h2>
          <p className={cn('mt-0.5 flex items-center gap-0.5 text-[var(--store-muted)]', large ? 'text-xs' : 'text-[11px]')}>
            <MapPinIcon className="size-2.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{location || 'Your business location'}</span>
          </p>
        </div>
        <span aria-hidden="true" className={cn('flex shrink-0 items-center', large ? 'gap-5' : 'gap-3')}>
          <SearchIcon className={large ? 'size-5' : 'size-4'} />
          <ShoppingBagIcon className={large ? 'size-5' : 'size-4'} />
        </span>
      </div>
    </header>
  )
}

/** The banner photo, or a deep shade of the vendor's own colour until there is one. */
function Hero({ bannerUrl, eyebrow, headline, badges, large }: {
  bannerUrl: string | null
  eyebrow: string | null
  headline: string
  badges: string[]
  large: boolean
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [bannerUrl])
  const photo = bannerUrl && !failed ? bannerUrl : null

  return (
    <div className={cn('relative isolate flex flex-col justify-end overflow-hidden rounded-2xl text-white', large ? 'min-h-56 p-6 sm:min-h-72' : 'min-h-28 p-3')}>
      {photo ? (
        <>
          <img src={photo} alt="Store banner preview" className="absolute inset-0 -z-20 size-full object-cover" onError={() => setFailed(true)} />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-slate-950/85 via-slate-950/50 to-slate-950/10" />
        </>
      ) : (
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(150deg,var(--preview-hero),var(--preview-hero-deep))]">
          <span className={cn('absolute rounded-full border border-white/15', large ? '-top-24 -right-16 size-80' : '-top-12 -right-8 size-36')} />
          <span className={cn('absolute rounded-full border border-white/15', large ? '-top-12 -right-4 size-56' : '-top-6 -right-2 size-24')} />
          <span className={cn('absolute rounded-full bg-white/10', large ? 'top-0 right-8 size-32' : 'top-0 right-4 size-12')} />
        </div>
      )}
      {eyebrow ? (
        <p className={cn('truncate font-semibold tracking-[0.12em] uppercase', large ? 'text-xs' : 'text-[10px]')}>{eyebrow}</p>
      ) : null}
      <p className={cn('mt-1 font-display leading-snug font-semibold text-balance break-words', large ? 'max-w-xl text-2xl sm:text-3xl' : 'line-clamp-2 text-[15px]')}>
        {headline}
      </p>
      {badges.length ? (
        <ul aria-label="Store badges" className="mt-2 flex flex-wrap gap-1">
          {badges.map((badge, index) => (
            <li key={`${index}-${badge}`} className={cn('max-w-full truncate rounded-full bg-white/95 font-semibold text-slate-900', large ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[10px]')}>
              {badge}
            </li>
          ))}
        </ul>
      ) : null}
      <span aria-hidden="true" className="mt-2 h-[3px] w-8 rounded-full bg-[var(--store-accent)]" />
    </div>
  )
}

/** The trust items the vendor switched on in Step 9. */
function TrustStrip({ items, large }: { items: VendorOnboardingDraftV1['storefront']['trustStrip']; large: boolean }) {
  const enabled = items.filter((item) => item.enabled)
  if (!enabled.length) return null
  return (
    <ul className={cn(PANEL, 'grid grid-cols-2 gap-2.5 p-3', large && 'md:grid-cols-4')}>
      {enabled.map((item) => {
        const Icon = resolveTrustIcon(item.icon)
        return (
          <li key={item.id} className="flex min-w-0 items-start gap-1.5">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--store-theme-soft)] text-[var(--preview-theme-ink)]">
              <Icon className="size-3" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <strong className={cn('block leading-tight font-semibold', large ? 'text-xs' : 'text-[11px]')}>{item.title}</strong>
              <span className={cn('block leading-tight text-[var(--store-muted)]', large ? 'text-[11px]' : 'text-[10px]')}>{item.subtitle}</span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Categories({ categories, activeId, onSelect, large }: {
  categories: { id: number; name: string }[]
  /** `null` shows every product. */
  activeId: number | null
  onSelect: (id: number | null) => void
  large: boolean
}) {
  const headingId = useId()
  const pill = (active: boolean) => cn(
    'flex cursor-pointer items-center gap-1 rounded-full border whitespace-nowrap outline-none transition-colors focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-[var(--preview-theme-ink)] motion-reduce:transition-none',
    large ? 'px-4 py-2 text-sm' : 'px-2.5 py-1 text-[11px]',
    active
      ? 'border-[var(--store-accent)] bg-[var(--store-accent-soft)] font-semibold text-[var(--preview-pill-ink)]'
      : 'border-[var(--store-border)] bg-[var(--store-panel)] font-medium hover:border-[var(--store-theme)] hover:bg-[var(--store-theme-soft)]',
  )
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="sr-only">Browse categories</h3>
      {/* The padding keeps the focus ring inside the rail's scroll box. */}
      <ul className={cn('-m-1 flex gap-1.5 overflow-x-auto p-1', HIDE_SCROLLBAR, large && 'flex-wrap gap-2')}>
        <li className="shrink-0">
          <button type="button" aria-pressed={activeId === null} className={pill(activeId === null)} onClick={() => onSelect(null)}>
            <LayoutGridIcon className="size-3" aria-hidden="true" />
            All
          </button>
        </li>
        {categories.map((category) => (
          <li key={category.id} className="shrink-0">
            <button type="button" aria-pressed={activeId === category.id} className={pill(activeId === category.id)} onClick={() => onSelect(category.id)}>
              {category.name}
            </button>
          </li>
        ))}
        {categories.length ? null : ['w-16', 'w-12', 'w-14'].map((width) => (
          <li key={width} aria-hidden="true" className={cn('shrink-0 rounded-full bg-[var(--store-theme-soft)]', width)} />
        ))}
      </ul>
      {categories.length ? null : (
        <p className={cn('mt-1.5 text-[var(--store-muted)]', large ? 'text-xs' : 'text-[11px]')}>Your categories show here</p>
      )}
    </section>
  )
}

function ProductCard({ product, cardStyle, large }: { product: PreviewProduct; cardStyle: VendorOnboardingDraftV1['storefront']['cardStyle']; large: boolean }) {
  const flat = cardStyle === 'FLAT'
  return (
    <article
      className={cn(
        'flex min-w-0 flex-col',
        !flat && 'overflow-hidden rounded-2xl border bg-[var(--store-panel)]',
        cardStyle === 'BORDER' && 'border-[var(--store-border)]',
        cardStyle === 'SHADOW' && 'border-transparent shadow-[var(--store-card-shadow)]',
      )}
    >
      <div className={cn('relative aspect-[5/4] overflow-hidden', flat && 'rounded-2xl')}>
        <PreviewImage
          src={product.imageUrl}
          alt={product.name}
          className="size-full object-cover"
          fallback={(
            <span
              role="img"
              aria-label={`${product.name} image unavailable`}
              className={cn('grid size-full place-items-center bg-[var(--store-theme-soft)] font-display font-bold text-[var(--preview-theme-ink)]', large ? 'text-4xl' : 'text-2xl')}
            >
              {product.name.trim().charAt(0).toUpperCase()}
            </span>
          )}
        />
        <span
          aria-hidden="true"
          className={cn('absolute right-1.5 bottom-1.5 grid place-items-center rounded-[var(--store-button-radius)] bg-[var(--store-theme)] text-[var(--primary-foreground)] shadow-sm', large ? 'size-9' : 'size-6')}
        >
          <PlusIcon className={large ? 'size-4' : 'size-3.5'} />
        </span>
      </div>
      <div className={cn('flex flex-1 flex-col', flat ? 'px-0.5 pt-1.5' : large ? 'p-3' : 'p-2')}>
        <h4 className={cn('line-clamp-2 leading-snug font-semibold break-words', large ? 'text-sm' : 'text-[11.5px]')}>{product.name}</h4>
        {product.sizeLabel ? (
          <p className={cn('mt-0.5 truncate text-[var(--store-muted)]', large ? 'text-xs' : 'text-[10px]')}>{product.sizeLabel}</p>
        ) : null}
        <p className="mt-auto flex flex-wrap items-baseline gap-x-1 pt-1 tabular-nums">
          {product.price ? (
            <span className={cn('font-bold text-[var(--preview-accent-ink)]', large ? 'text-base' : 'text-xs')}>{rupees(product.price)}</span>
          ) : (
            <span className={cn('text-[var(--store-muted)]', large ? 'text-xs' : 'text-[10px]')}>Price coming soon</span>
          )}
          {product.listPrice ? (
            <s className={cn('text-[var(--store-muted)]', large ? 'text-xs' : 'text-[10px]')}>{rupees(product.listPrice)}</s>
          ) : null}
        </p>
      </div>
    </article>
  )
}

function Products({ products, category, cardStyle, large }: {
  products: PreviewProduct[]
  /** The picked category's name; `null` under All. */
  category: string | null
  cardStyle: VendorOnboardingDraftV1['storefront']['cardStyle']
  large: boolean
}) {
  const headingId = useId()
  const grid = cn('grid grid-cols-2', large ? 'gap-4 md:grid-cols-3 lg:grid-cols-4' : 'gap-2')
  return (
    <section aria-labelledby={headingId}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 id={headingId} className={cn('font-display font-bold', large ? 'text-lg' : 'text-[13px]')}>Our products</h3>
        {products.length ? (
          <span className={cn('text-[var(--store-muted)] tabular-nums', large ? 'text-xs' : 'text-[10px]')}>{products.length} listed</span>
        ) : null}
      </div>
      {products.length ? (
        <div className={grid}>
          {products.map((product) => <ProductCard key={product.id} product={product} cardStyle={cardStyle} large={large} />)}
        </div>
      ) : category ? (
        <p className={cn(PANEL, 'px-4 py-6 text-center break-words text-[var(--store-muted)]', large ? 'text-sm' : 'text-xs')}>
          No products in {category} yet
        </p>
      ) : (
        <>
          <div aria-hidden="true" className={grid}>
            {[0, 1].map((ghost) => (
              <div key={ghost} className={cn(PANEL, 'overflow-hidden')}>
                <div className="grid aspect-[5/4] place-items-center bg-[var(--store-theme-soft)]">
                  <ShoppingBagIcon className="size-5 text-[var(--preview-theme-ink)] opacity-40" />
                </div>
                <div className="space-y-1.5 p-2">
                  <div className="h-2 w-3/4 rounded-full bg-[var(--store-border)]" />
                  <div className="h-2 w-2/5 rounded-full bg-[var(--store-border)]" />
                </div>
              </div>
            ))}
          </div>
          <p className={cn('mt-2 text-center text-[var(--store-muted)]', large ? 'text-xs' : 'text-[11px]')}>
            Products and prices appear as you add them
          </p>
        </>
      )}
    </section>
  )
}

/** Shows the button shape and brand colour the vendor chose. Not clickable: this is a preview. */
function OrderButton({ large }: { large: boolean }) {
  return (
    <div className={cn('flex items-center justify-center gap-1.5 rounded-[var(--store-button-radius)] bg-[var(--store-theme)] font-semibold text-[var(--primary-foreground)]', large ? 'h-12 text-sm' : 'h-9 text-[12px]')}>
      <MessageCircleIcon className={large ? 'size-4' : 'size-3.5'} aria-hidden="true" />
      Order on WhatsApp
    </div>
  )
}

export function StorefrontPreview({ draft, logoUrl, bannerUrl, fullPage = false, onboardingBranding = false, accountParts }: StorefrontPreviewProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const store = draft.storefront
  const storeName = store.storeName.trim() || draft.business.businessName.trim() || 'Your local store'
  // Redraws when a catalog page arrives, so a saved product's photo shows without an edit.
  useSyncExternalStore(subscribeReferenceCache, referenceCacheRevision)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    applyStoreTheme(
      {
        primaryColor: store.primaryColor,
        accentColor: store.accentColor,
        backgroundColor: store.backgroundColor,
        fontFamily: store.fontFamily,
        buttonShape: store.buttonShape,
        cardStyle: store.cardStyle,
      },
      root,
    )
    // The draft may hold a colour outside the curated backgrounds, so the canvas, its mode and
    // every text colour are worked out from the value itself.
    const background = normalizeHex(store.backgroundColor, '#f9fafb')
    const mode = bestContrastText(background) === '#ffffff' ? 'dark' : 'light'
    const panel = mode === 'dark' ? '#1f2937' : '#ffffff'
    /** The harder of the two grounds for text to read on. */
    const surface = mode === 'dark' ? panel : background
    const primary = normalizeHex(store.primaryColor)
    const hero = readableOn(primary, '#ffffff')
    const accent = normalizeHex(store.accentColor, '#f97316')
    const derived: Record<string, string> = {
      '--store-bg': background,
      '--store-ink': previewInk(store.textColor, [background, panel]),
      '--store-muted': readableOn(mode === 'dark' ? '#9ca3af' : '#6b7280', surface),
      '--primary-foreground': bestContrastText(primary),
      '--preview-theme-ink': readableOn(primary, surface),
      '--preview-accent-ink': readableOn(accent, surface),
      // The selected pill is the accent at 16% (`--store-accent-soft`) over the canvas.
      '--preview-pill-ink': readableOn(accent, mixHex(background, accent, 0.16)),
      '--preview-hero': hero,
      '--preview-hero-deep': mixHex(hero, '#020617', 0.45),
    }
    for (const [property, value] of Object.entries(derived)) root.style.setProperty(property, value)
    root.setAttribute('data-store-mode', mode)
    return () => {
      clearStoreTheme(root)
      for (const property of Object.keys(derived)) root.style.removeProperty(property)
    }
  }, [store.accentColor, store.backgroundColor, store.buttonShape, store.cardStyle, store.fontFamily, store.primaryColor, store.textColor])

  // Every selected product, always: the screen scrolls, so there is nothing to cap.
  const categories = accountParts?.categories ?? draft.categories
  const products: PreviewProduct[] = accountParts?.products ?? draftProducts(draft)

  const [pickedCategoryId, setPickedCategoryId] = useState<number | null>(null)
  const pickedCategory = categories.find((category) => category.id === pickedCategoryId)
  // A category that was removed drops back to All for good, even if it returns later.
  if (pickedCategoryId !== null && !pickedCategory) setPickedCategoryId(null)
  const shownProducts = pickedCategory ? products.filter((product) => product.categoryId === pickedCategory.id) : products

  // A product added outside the picked category drops back to All, so it is not silently hidden.
  const productIds = products.map((product) => product.id).join()
  const [seenProductIds, setSeenProductIds] = useState(productIds)
  if (productIds !== seenProductIds) {
    setSeenProductIds(productIds)
    const seen = new Set(seenProductIds.split(','))
    const hidden = (product: PreviewProduct) => !seen.has(String(product.id)) && product.categoryId !== pickedCategory?.id
    if (pickedCategory && products.some(hidden)) setPickedCategoryId(null)
  }

  // The product and price steps bring the categories and products to the top, again as the
  // list grows. Elsewhere only a change of step moves the screen; typing never does.
  const catalogStep = draft.currentStep === 5 || draft.currentStep === 6
  const catalogSize = catalogStep ? products.length : 0
  useEffect(() => {
    const scroller = scrollRef.current
    if (!onboardingBranding || !scroller) return
    const catalog = catalogStep ? scroller.querySelector<HTMLElement>('[data-preview-catalog]') : null
    const header = scroller.querySelector('header')
    const top = catalog ? catalog.offsetTop - (header?.offsetHeight ?? 0) - 8 : 0
    const smooth = window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches
    scroller.scrollTo?.({ top, behavior: smooth ? 'smooth' : 'auto' })
  }, [draft.currentStep, catalogStep, catalogSize, onboardingBranding])

  const typeName = draft.business.businessType?.name.trim()
  const announcement = store.announcementBar.trim()
  const welcome = store.welcomeMessage.trim()
  const large = fullPage

  const content = (
    <>
      {announcement ? (
        <p className={cn('line-clamp-2 bg-[var(--store-theme)] text-center font-semibold break-words text-[var(--primary-foreground)]', large ? 'px-4 py-2 text-xs' : 'px-6 pt-2 pb-1.5 text-[11px] leading-4')}>
          {announcement}
        </p>
      ) : null}
      <StoreHeader storeName={storeName} location={store.businessLocation.trim()} logoUrl={logoUrl} large={large} />
      <div className={large ? 'mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6' : 'space-y-3 p-3'}>
        <Hero
          bannerUrl={bannerUrl}
          // "Others" is the catch-all type, which says nothing about the shop.
          eyebrow={typeName && !/^others?$/i.test(typeName) ? typeName : null}
          headline={store.tagline.trim() || 'Your neighbourhood shop, ready for orders'}
          badges={store.heroBadges.map((badge) => badge.trim()).filter(Boolean)}
          large={large}
        />
        <div data-preview-catalog="" className={large ? 'space-y-6' : 'space-y-3'}>
          <Categories categories={categories} activeId={pickedCategory?.id ?? null} onSelect={setPickedCategoryId} large={large} />
          <Products products={shownProducts} category={pickedCategory?.name ?? null} cardStyle={store.cardStyle} large={large} />
        </div>
        {welcome ? (
          <p className={cn(PANEL, 'text-center break-words', large ? 'p-4 text-sm' : 'p-3 text-xs leading-5')}>{welcome}</p>
        ) : null}
        <TrustStrip items={store.trustStrip} large={large} />
        {large ? <div className="mx-auto max-w-sm"><OrderButton large /></div> : null}
        <p className={cn('border-t border-[var(--store-border)] pt-3 text-center text-[var(--store-muted)]', large ? 'text-xs' : 'text-[10px]')}>
          Powered by MithraDirect
        </p>
      </div>
    </>
  )

  if (fullPage) {
    return (
      <div className="mx-auto min-h-[100dvh] w-full">
        <div ref={rootRef} aria-label="Storefront preview" className="min-h-[100dvh] bg-[var(--store-bg)] font-sans text-[var(--store-ink)]">
          {content}
        </div>
      </div>
    )
  }

  // The frame owns the hardware and shadow; the screen owns the vendor's theme.
  return (
    <div className="onboarding-phone mx-auto">
      <span aria-hidden="true" className="onboarding-phone__button top-[17%] -left-[3px] h-7" />
      <span aria-hidden="true" className="onboarding-phone__button top-[25%] -left-[3px] h-11" />
      <span aria-hidden="true" className="onboarding-phone__button top-[23%] -right-[3px] h-14" />
      <div ref={rootRef} aria-label="Storefront preview" className="onboarding-phone__screen flex flex-col bg-[var(--store-bg)] font-sans text-[var(--store-ink)]">
        <div ref={scrollRef} className={cn('relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain', HIDE_SCROLLBAR)}>
          {content}
        </div>
        <div className="shrink-0 border-t border-[var(--store-border)] bg-[var(--store-panel)] px-3 py-2">
          <OrderButton large={false} />
        </div>
      </div>
    </div>
  )
}
