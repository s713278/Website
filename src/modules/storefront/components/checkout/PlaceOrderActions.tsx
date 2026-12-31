import { ChevronRight, ShieldCheck } from 'lucide-react'
import { StorefrontMobileActionBar } from '@/modules/storefront/components/StorefrontMobileActionBar'
import { PLACE_ORDER_LABEL } from '@/modules/storefront/components/checkout/checkout-helpers'
import { Button } from '@/shared/components'
import { formatCurrency } from '@/shared/lib/utils'
import { cn } from '@/lib/utils'

export function PlaceOrderCta({ placing }: { placing: boolean }) {
  return (
    <>
      <ShieldCheck className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 text-left text-sm font-semibold leading-snug">
        {placing ? 'Creating order…' : PLACE_ORDER_LABEL}
      </span>
      <ChevronRight className="size-4 shrink-0" aria-hidden />
    </>
  )
}

export function CheckoutMobileActions({
  error,
  requiresConsent,
  consentAccepted,
  total,
  canPlace,
  placing,
  onPlaceOrder,
}: {
  error: string
  requiresConsent: boolean
  consentAccepted: boolean
  total: number
  canPlace: boolean
  placing: boolean
  onPlaceOrder: () => void
}) {
  return (
    <StorefrontMobileActionBar>
      <p
        className={cn(
          'mb-2 min-h-4 text-center text-xs',
          error ? 'text-[var(--md-danger)]' : 'text-slate-500',
          error || (requiresConsent && !consentAccepted) ? 'visible' : 'invisible',
        )}
        aria-live="polite"
      >
        {error
          ? error
          : requiresConsent && !consentAccepted
            ? 'Accept the store terms above to continue'
            : ' '}
      </p>
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-slate-600">Total</span>
        <span className="text-lg font-bold tabular-nums text-slate-900">
          {formatCurrency(total)}
        </span>
      </div>
      <Button
        type="button"
        fullWidth
        size="lg"
        className="h-auto min-h-12 justify-center gap-2 rounded-full bg-[var(--store-theme,var(--md-green-700))] px-4 py-2.5 text-base font-semibold text-white shadow-sm hover:opacity-90 disabled:bg-slate-300 disabled:text-slate-600 disabled:opacity-100 disabled:shadow-none"
        disabled={!canPlace}
        onClick={onPlaceOrder}
      >
        <ShieldCheck className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 text-balance text-center text-sm font-semibold leading-snug">
          {placing ? 'Creating order…' : PLACE_ORDER_LABEL}
        </span>
        <ChevronRight className="size-4 shrink-0" aria-hidden />
      </Button>
    </StorefrontMobileActionBar>
  )
}
