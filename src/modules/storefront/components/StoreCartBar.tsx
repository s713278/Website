import { useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, X } from 'lucide-react'
import { visibleCartCount } from '@/modules/storefront/lib/cart-nav'
import {
  dismissStoreCartBar,
  getStoreCartBarVisibilitySnapshot,
  isStoreCartBarDismissed,
  subscribeStoreCartBarVisibility,
} from '@/modules/storefront/lib/store-cart-bar-visibility'
import { storeCartPath } from '@/modules/storefront/lib/store-paths'
import { formatCurrency } from '@/shared/lib/utils'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { cn } from '@/lib/utils'

type StoreCartBarProps = {
  storeId: string
  itemCount: number
  /** Line items subtotal (before delivery / packaging). */
  subtotal: number
  className?: string
}

/**
 * Sticky catalog CTA — count + total + Go to Cart.
 * Hidden for live guests and vendor sessions, who cannot hold a customer cart.
 */
export function StoreCartBar({ storeId, itemCount, subtotal, className }: StoreCartBarProps) {
  const user = useAuthStore((s) => s.user)
  const count = visibleCartCount(user, itemCount)
  useSyncExternalStore(subscribeStoreCartBarVisibility, getStoreCartBarVisibilitySnapshot)

  if (count <= 0 || isStoreCartBarDismissed(storeId, count)) return null

  return (
    <div
      className={cn(
        'pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(0.85rem,env(safe-area-inset-bottom))]',
        className,
      )}
    >
      <div
        className="pointer-events-auto relative flex w-full max-w-md items-center justify-between gap-3 rounded-2xl bg-[var(--store-theme,var(--md-green-700))] px-4 py-3 pr-11 text-white shadow-[0_14px_30px_rgba(6,95,70,0.35)]"
        role="status"
        aria-live="polite"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-white/90">
            {count} {count === 1 ? 'Item' : 'Items'}
          </p>
          <p className="text-sm font-bold tabular-nums">{formatCurrency(subtotal)}</p>
        </div>
        <Link
          to={storeCartPath(storeId)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-[var(--store-theme,var(--md-green-800))] transition hover:bg-white/95 active:scale-[0.98]"
        >
          Go to Cart
          <ArrowRight className="size-3.5" strokeWidth={2.5} aria-hidden />
        </Link>
        <button
          type="button"
          onClick={() => dismissStoreCartBar(storeId, count)}
          aria-label="Dismiss cart bar"
          className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15 hover:text-white"
        >
          <X className="size-3.5" strokeWidth={2.5} aria-hidden />
        </button>
      </div>
    </div>
  )
}

/** Spacer so page content is not hidden behind StoreCartBar. */
export const STORE_CART_BAR_PAD = 'pb-24'
