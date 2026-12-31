import { ShieldCheck, ShoppingBag } from 'lucide-react'
import type { StorefrontCheckoutOptions, StorefrontCheckoutPayment } from '@/shared/api'
import { ProductImage } from '@/modules/storefront/components/ProductImage'
import { ProductPrice } from '@/modules/storefront/components/ProductPrice'
import { lineAmount, type priceDetailsFromSummary } from '@/modules/storefront/lib/cart-utils'
import type { CartLine } from '@/modules/storefront/types'
import { formatCurrency } from '@/shared/lib/utils'
import { cn } from '@/lib/utils'

function SummaryRow({
  label,
  value,
  hint,
  emphasize,
}: {
  label: string
  value: string
  hint?: string
  emphasize?: boolean
}) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="min-w-0 text-slate-600">
        <span className="block">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs font-normal text-slate-400">{hint}</span> : null}
      </dt>
      <dd
        className={cn(
          'shrink-0 font-semibold',
          emphasize ? 'text-[var(--store-theme,var(--md-green-700))]' : 'text-slate-900',
        )}
      >
        {value}
      </dd>
    </div>
  )
}

export function OrderSummaryCard({
  lines,
  totals,
  isStorePickup,
  checkoutOptions,
  selectedPayment,
  selectedPaymentLabel,
}: {
  lines: CartLine[]
  totals: ReturnType<typeof priceDetailsFromSummary>
  isStorePickup: boolean
  checkoutOptions: StorefrontCheckoutOptions | null
  selectedPayment: StorefrontCheckoutPayment | undefined
  selectedPaymentLabel: string
}) {
  const itemLabel = `${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'} in your cart`
  // CALCULATED_AFTER_ORDER: charge is decided by the vendor after the order — it is
  // "to be confirmed", not free.
  const chargeAfterOrder = checkoutOptions?.shippingStrategyType === 'CALCULATED_AFTER_ORDER'

  return (
    <div className="overflow-hidden rounded-3xl border border-slate-100 bg-white p-4 shadow-[0_10px_40px_rgba(15,23,42,0.04)] sm:p-5">
      <div className="flex items-start gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--store-theme-soft,rgba(16,185,129,0.14))] text-[var(--store-theme,var(--md-green-700))] sm:size-10">
          <ShoppingBag className="size-4 sm:size-5" strokeWidth={1.75} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold text-slate-900">Order summary</h2>
          <p className="mt-0.5 text-sm text-slate-500">{itemLabel}</p>
        </div>
      </div>

      <div className="mt-4 divide-y divide-slate-100">
        {lines.map((line) => {
          return (
            <div key={line.itemId} className="flex gap-3 py-3 first:pt-0 last:pb-0">
              <ProductImage
                src={line.imageUrl}
                alt=""
                className="size-12 shrink-0 rounded-xl sm:size-14"
              />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-semibold text-slate-900">
                  {line.name}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">Qty {line.qty}</p>
              </div>
              <ProductPrice
                price={lineAmount(line)}
                listPrice={
                  line.listPrice != null && line.listPrice > line.price
                    ? line.listPrice * line.qty
                    : undefined
                }
                size="sm"
                className="shrink-0 flex-col items-end gap-0"
              />
            </div>
          )
        })}
      </div>

      <dl className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-sm">
        <SummaryRow label="Item total (MRP)" value={formatCurrency(totals.subtotal)} />
        {totals.discount > 0 ? (
          <SummaryRow
            label="Product discount"
            value={`−${formatCurrency(totals.discount)}`}
            emphasize
          />
        ) : null}
        {totals.itemsSubTotal > 0 &&
        (totals.discount > 0 || totals.itemsSubTotal !== totals.subtotal) ? (
          <SummaryRow
            label="Subtotal after discount"
            value={formatCurrency(totals.itemsSubTotal)}
          />
        ) : null}
        <SummaryRow
          label={isStorePickup ? 'Store pickup' : 'Home delivery'}
          value={
            isStorePickup
              ? 'Free'
              : chargeAfterOrder
                ? 'To be confirmed'
                : totals.delivery > 0
                  ? formatCurrency(totals.delivery)
                  : 'Free'
          }
          hint={
            !isStorePickup && chargeAfterOrder
              ? (checkoutOptions?.deliveryMessage ?? undefined)
              : !isStorePickup &&
                  (checkoutOptions?.shipping.freeDeliveryThreshold ?? 0) > 0
                ? `Free above ${formatCurrency(checkoutOptions!.shipping.freeDeliveryThreshold!)}`
                : undefined
          }
          emphasize={!chargeAfterOrder && (totals.delivery === 0 || isStorePickup)}
        />
        {totals.service > 0 ? (
          <SummaryRow label="Service charge" value={formatCurrency(totals.service)} />
        ) : null}
      </dl>
      <div className="mt-3 border-t border-slate-200" />
      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[var(--store-theme-soft,rgba(16,185,129,0.12))] px-3.5 py-3">
        <span className="text-sm font-bold text-[var(--store-theme,var(--md-green-800))]">
          Estimated Total
        </span>
        <p className="text-lg font-bold tabular-nums text-[var(--store-theme,var(--md-green-800))]">
          {formatCurrency(totals.total)}
        </p>
      </div>

      {selectedPayment ? (
        <p className="mt-3 flex items-start gap-2 rounded-2xl bg-[var(--store-theme-soft,rgba(16,185,129,0.1))] px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
          <ShieldCheck
            className="mt-0.5 size-3.5 shrink-0 text-[var(--store-theme,var(--md-green-700))]"
            aria-hidden
          />
          <span>{selectedPaymentLabel}</span>
        </p>
      ) : null}
    </div>
  )
}
