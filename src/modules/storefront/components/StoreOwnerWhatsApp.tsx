import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject,
  type RefObject,
} from 'react'
import { useLocation } from 'react-router-dom'
import {
  ChevronLeft,
  ChevronRight,
  Package,
  ShoppingBag,
  Truck,
  MessageCircleQuestion,
  X,
  type LucideIcon,
} from 'lucide-react'
import { visibleCartCount } from '@/modules/storefront/lib/cart-nav'
import {
  getStoreCartBarVisibilitySnapshot,
  isStoreCartBarDismissed,
  subscribeStoreCartBarVisibility,
} from '@/modules/storefront/lib/store-cart-bar-visibility'
import {
  STORE_OWNER_ENQUIRIES,
  formatStoreOwnerWhatsAppDisplay,
  storeOwnerEnquiry,
  storeOwnerWhatsAppDockClearance,
  storeOwnerWhatsAppHref,
  type StoreOwnerEnquiry,
  type StoreOwnerEnquiryId,
} from '@/modules/storefront/lib/store-owner-whatsapp'
import { useCartStore } from '@/modules/storefront/store/cart-store'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { Button } from '@/shared/components'
import { cn } from '@/shared/lib/utils'
import { WhatsAppIcon } from './WhatsAppIcon'

const ENQUIRY_ICONS: Record<StoreOwnerEnquiryId, LucideIcon> = {
  product: Package,
  order: ShoppingBag,
  delivery: Truck,
  other: MessageCircleQuestion,
}

const focusRing =
  'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600'

type StoreOwnerWhatsAppProps = {
  /** Digits-only WhatsApp number with country code. */
  phoneDigits: string
  storeName: string
  /** Used to lift the dock above Go to Cart when this shop has cart items (mobile only). */
  storeId?: string
}

/**
 * Floating WhatsApp control for chatting with the store owner.
 * Shows enquiry options, lets the customer edit the prefill, then opens WhatsApp.
 * Hidden by the caller when the owner has not set a WhatsApp number.
 */
export function StoreOwnerWhatsApp({ phoneDigits, storeName, storeId }: StoreOwnerWhatsAppProps) {
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const cartCount = useCartStore((s) => (storeId ? s.itemCount(storeId) : 0))
  useSyncExternalStore(subscribeStoreCartBarVisibility, getStoreCartBarVisibilitySnapshot)
  const eligibleCartCount = storeId ? visibleCartCount(user, cartCount) : 0
  /** Lift for Go to Cart only while that bar is actually on screen. */
  const cartBarVisible = Boolean(
    storeId && eligibleCartCount > 0 && !isStoreCartBarDismissed(storeId, eligibleCartCount),
  )
  const dockClearance = storeOwnerWhatsAppDockClearance({
    pathname: location.pathname,
    cartBarVisible,
  })
  const dockRef = useRef<HTMLDivElement>(null)
  const fabRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const openRef = useRef(false)
  const wasOpen = useRef(false)
  const returnFocusId = useRef<StoreOwnerEnquiryId | null>(null)
  const topicButtons = useRef(new Map<string, HTMLButtonElement>())
  const [open, setOpen] = useState(false)
  const [enquiryId, setEnquiryId] = useState<StoreOwnerEnquiryId | null>(null)
  const [draft, setDraft] = useState('')
  const display = formatStoreOwnerWhatsAppDisplay(phoneDigits)
  const enquiry = enquiryId ? storeOwnerEnquiry(enquiryId) : null
  const titleId = useId()

  const close = useCallback(() => {
    openRef.current = false
    setOpen(false)
  }, [])

  const reveal = useCallback((opener: HTMLElement) => {
    openerRef.current = opener
    if (openRef.current) {
      closeRef.current?.focus()
      return
    }
    openRef.current = true
    returnFocusId.current = null
    setEnquiryId(null)
    setDraft('')
    setOpen(true)
  }, [])

  function showList(focusId?: StoreOwnerEnquiryId) {
    returnFocusId.current = focusId ?? null
    setEnquiryId(null)
    setDraft('')
  }

  function selectEnquiry(id: StoreOwnerEnquiryId) {
    const next = storeOwnerEnquiry(id)
    setEnquiryId(id)
    setDraft(next.message)
  }

  useEffect(() => {
    if (enquiryId || !returnFocusId.current) return
    const id = returnFocusId.current
    returnFocusId.current = null
    topicButtons.current.get(id)?.focus()
  }, [enquiryId])

  useEffect(() => {
    if (!open) {
      if (wasOpen.current) openerRef.current?.focus()
      wasOpen.current = false
      return
    }
    wasOpen.current = true

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    function onFocusIn(event: FocusEvent) {
      if (dockRef.current?.contains(event.target as Node)) return
      closeRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('focusin', onFocusIn)
    closeRef.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('focusin', onFocusIn)
    }
  }, [open, close])

  const chatHref = storeOwnerWhatsAppHref(phoneDigits, draft.trim() || (enquiry?.message ?? ''))

  return (
    <>
      {open ? <div className="fixed inset-0 z-[44]" onClick={close} aria-hidden /> : null}
      <div
        ref={dockRef}
        className={cn(
          'pointer-events-none fixed z-[45] flex w-[min(17.5rem,calc(100%-1rem))] flex-col items-end gap-2 sm:w-[min(20.5rem,calc(100%-1.5rem))] md:w-[min(22.5rem,calc(100%-2rem))]',
          /* Catalog keeps the resting spot on wide screens. Sticky CTA pages lift higher. */
          'bottom-[max(1rem,env(safe-area-inset-bottom,0px))]',
          /* Thinner Go to Cart pill on catalog. */
          dockClearance === 'cart-bar' &&
            'max-lg:bottom-[max(5.75rem,calc(env(safe-area-inset-bottom,0px)+4.75rem))]',
          /* Tall Total + primary CTA strip on cart / checkout / order detail. */
          dockClearance === 'action-bar' &&
            'max-lg:bottom-[max(11.25rem,calc(env(safe-area-inset-bottom,0px)+10.25rem))] lg:bottom-20',
        )}
        style={{
          right: 'max(0.75rem,env(safe-area-inset-right,0px))',
        }}
      >
        {open ? (
          <section
            id="store-owner-whatsapp-panel"
            role="dialog"
            aria-labelledby={titleId}
            aria-modal="false"
            className="store-owner-whatsapp-panel pointer-events-auto flex w-full min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_14px_36px_rgba(6,78,59,0.18)] sm:rounded-[1.75rem] sm:shadow-[0_18px_50px_rgba(6,78,59,0.2)] motion-safe:animate-[vendor-support-in_0.18s_ease]"
          >
            <PanelHeader
              titleId={titleId}
              storeName={storeName}
              display={display}
              phoneDigits={phoneDigits}
              closeRef={closeRef}
              onClose={close}
            />
            <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-2.5 pt-2 pb-1.5 sm:px-3.5 sm:pt-3 sm:pb-2">
              {enquiry ? (
                <EnquiryDetail
                  enquiry={enquiry}
                  draft={draft}
                  onDraft={setDraft}
                  onBack={() => showList(enquiry.id)}
                />
              ) : (
                <EnquiryList topicButtons={topicButtons} onSelect={selectEnquiry} />
              )}
            </div>
            {enquiry ? (
              <EnquiryActions href={chatHref} display={display} />
            ) : (
              <p className="mx-2.5 mb-2 rounded-full bg-emerald-50 px-2.5 py-1 text-center text-[10px] font-semibold text-emerald-700 sm:mx-3.5 sm:mb-3 sm:px-3 sm:py-1.5 sm:text-xs">
                Pick a topic, then send on WhatsApp
              </p>
            )}
          </section>
        ) : null}

        <button
          ref={fabRef}
          type="button"
          className={cn(
            'pointer-events-auto flex min-h-11 items-center gap-2 self-end rounded-full border border-slate-200 bg-white py-1 pl-1 text-left text-slate-950 shadow-[0_14px_36px_rgba(6,78,59,0.16)] hover:border-emerald-400',
            dockClearance === 'action-bar' ? 'pr-1 xl:pr-3.5' : 'pr-1 sm:pr-3.5',
            focusRing,
            open && 'ring-2 ring-emerald-500/40',
          )}
          aria-expanded={open}
          aria-controls="store-owner-whatsapp-panel"
          aria-label={`Chat with ${storeName} on WhatsApp`}
          onClick={(event) => (openRef.current ? close() : reveal(event.currentTarget))}
        >
          <span className="grid size-9 place-items-center rounded-full bg-emerald-600 text-white" aria-hidden>
            <WhatsAppIcon className="size-5" />
          </span>
          {/* Icon-only on narrow screens, and on sticky CTA pages until desktop. */}
          <span
            className={cn(
              'mr-2.5 hidden gap-px sm:mr-0',
              dockClearance === 'action-bar' ? 'xl:grid' : 'sm:grid',
            )}
          >
            <span className="font-display text-sm font-bold tracking-wide whitespace-nowrap">WhatsApp</span>
            <span className="text-[11px] font-semibold text-slate-500">Chat with owner</span>
          </span>
        </button>
      </div>
    </>
  )
}

function PanelHeader({
  titleId,
  storeName,
  display,
  phoneDigits,
  closeRef,
  onClose,
}: {
  titleId: string
  storeName: string
  display: string
  phoneDigits: string
  closeRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  return (
    <header className="store-owner-whatsapp-head relative shrink-0 overflow-hidden bg-gradient-to-br from-emerald-600 to-emerald-800 px-3 pt-2.5 pb-5 text-white sm:px-4 sm:pt-3 sm:pb-7">
      <div className="pointer-events-none absolute -top-8 -right-6 size-24 rounded-full bg-white/10 sm:size-32" aria-hidden />
      <div className="relative z-10 flex items-start justify-between gap-2 sm:gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="font-display text-base leading-none font-bold sm:text-xl">
            Chat with owner
          </h2>
          <p className="mt-1 truncate text-xs font-semibold text-white/95 sm:mt-1.5 sm:text-sm">{storeName}</p>
          <a
            href={storeOwnerWhatsAppHref(phoneDigits, '')}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`WhatsApp ${display}`}
            className={`mt-0.5 inline-flex max-w-full items-center gap-1 font-display text-xs font-bold tracking-wide sm:mt-1 sm:gap-1.5 sm:text-sm ${focusRing}`}
          >
            <WhatsAppIcon className="size-3 shrink-0 sm:size-3.5" />
            <span className="truncate">{display}</span>
          </a>
        </div>
        <button
          ref={closeRef}
          type="button"
          aria-label="Close WhatsApp options"
          className={`grid size-8 shrink-0 place-items-center rounded-full bg-white/20 text-white hover:bg-white/30 sm:size-9 ${focusRing}`}
          onClick={onClose}
        >
          <X className="size-3.5 sm:size-4" />
        </button>
      </div>
      <svg
        viewBox="0 0 400 32"
        preserveAspectRatio="none"
        className="absolute inset-x-0 bottom-0 h-4 w-full text-white sm:h-6"
        aria-hidden
      >
        <path fill="currentColor" d="M0 32V16c48 14 88 16 132 4s88-22 132-10 88 16 136 8v14H0z" />
      </svg>
    </header>
  )
}

function EnquiryList({
  topicButtons,
  onSelect,
}: {
  topicButtons: MutableRefObject<Map<string, HTMLButtonElement>>
  onSelect: (id: StoreOwnerEnquiryId) => void
}) {
  return (
    <>
      <h3 className="mb-1.5 flex items-center gap-1.5 px-0.5 text-xs font-bold text-slate-950 sm:mb-2.5 sm:gap-2 sm:px-1 sm:text-sm">
        <span className="h-4 w-0.5 rounded-full bg-emerald-600 sm:h-5 sm:w-1" aria-hidden />
        How can we help?
      </h3>
      <ul className="grid gap-1.5 sm:gap-2">
        {STORE_OWNER_ENQUIRIES.map((item) => {
          const Icon = ENQUIRY_ICONS[item.id]
          return (
            <li key={item.id}>
              <button
                type="button"
                ref={(node) => {
                  if (node) topicButtons.current.set(item.id, node)
                  else topicButtons.current.delete(item.id)
                }}
                className={`flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-left hover:border-emerald-300 hover:bg-emerald-50/70 sm:gap-3 sm:rounded-2xl sm:px-2.5 sm:py-2 ${focusRing}`}
                onClick={() => onSelect(item.id)}
              >
                <span
                  className="grid size-7 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-700 sm:size-8 sm:rounded-lg"
                  aria-hidden
                >
                  <Icon className="size-3.5 sm:size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-slate-950 sm:text-sm">{item.label}</span>
                  <span className="mt-0.5 block text-[10px] leading-snug text-slate-500 sm:text-xs">{item.summary}</span>
                </span>
                <ChevronRight className="size-3.5 shrink-0 text-slate-400 sm:size-4" aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}

function EnquiryDetail({
  enquiry,
  draft,
  onDraft,
  onBack,
}: {
  enquiry: StoreOwnerEnquiry
  draft: string
  onDraft: (value: string) => void
  onBack: () => void
}) {
  return (
    <>
      <button
        type="button"
        className={`inline-flex min-h-8 items-center gap-1 text-[11px] font-semibold text-emerald-700 sm:min-h-9 sm:text-xs ${focusRing}`}
        onClick={onBack}
      >
        <ChevronLeft className="size-3 sm:size-3.5" aria-hidden />
        All topics
      </button>
      <h3 className="mt-0.5 font-display text-sm font-bold text-slate-950 sm:text-lg">{enquiry.label}</h3>
      <label className="mt-2 block text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase sm:mt-2.5 sm:text-[11px]" htmlFor="store-owner-wa-draft">
        WhatsApp message
      </label>
      <textarea
        id="store-owner-wa-draft"
        value={draft}
        onChange={(event) => onDraft(event.target.value)}
        rows={3}
        className="mt-1 w-full resize-y rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-emerald-950 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 sm:rounded-xl sm:px-3 sm:py-2 sm:text-xs"
      />
      <p className="mt-1.5 text-[10px] leading-snug text-slate-600 sm:mt-2 sm:text-xs sm:leading-relaxed">
        You can edit this before sending. WhatsApp will open with this text filled in.
      </p>
    </>
  )
}

function EnquiryActions({ href, display }: { href: string; display: string }) {
  return (
    <div className="flex shrink-0 flex-col gap-1.5 border-t border-slate-200 px-2.5 py-2.5 sm:gap-2 sm:px-3.5 sm:py-3">
      <Button asChild fullWidth size="sm" variant="primary" className="rounded-full text-xs font-semibold sm:text-sm">
        <a href={href} target="_blank" rel="noopener noreferrer">
          <WhatsAppIcon className="size-3.5 sm:size-4" />
          Continue on WhatsApp
        </a>
      </Button>
      <p className="text-center text-[10px] text-slate-500 sm:text-[11px]">Opens a chat with {display}.</p>
    </div>
  )
}
