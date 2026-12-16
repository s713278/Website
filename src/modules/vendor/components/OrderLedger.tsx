import { useContext, type MouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { VendorAccountContext } from '@/modules/vendor/hooks/use-vendor-account'
import { formatMobile } from '@/modules/vendor/lib/customer-contact'
import {
  presentDeliveryStatus,
  presentPaymentStatus,
  VENDOR_ORDER_WRITES_ENABLED,
} from '@/modules/vendor/lib/order-actions'
import { deliveryStatusPillClass } from '@/modules/vendor/lib/status-pill'
import { deliveryDayLabel } from '@/modules/vendor/lib/work-queue'
import type { VendorOrderSummary } from '@/modules/vendor/types/dashboard'
import { LIST_ROW_HOVER } from '@/shared/lib/list-row-ui'
import { cn, formatCurrency } from '@/shared/lib/utils'

/**
 * The console's shared five-column order ledger (Order, Mobile, Delivery, Amount, Status).
 * Overview and Orders both render it so a vendor or administrator moving between them reads
 * the exact same row layout.
 *
 * Customer outreach links (Call / WhatsApp) deliberately live on Customers and Order Detail
 * rather than on order rows so rows stay compact and scannable.
 *
 * TEMP(vendor-orders-read-only): when `VENDOR_ORDER_WRITES_ENABLED` is turned back on,
 * `renderNextStep` adds a sixth "Next step" column and the Amount cell reveals payment status
 * and payment-record controls.
 */

const FIVE_COL = {
  head: 'hidden md:table-header-group',
  row: 'grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-4 border-l-[3px] px-3 py-3 md:table-row md:px-0 md:py-0',
  order: 'col-1 row-1 block md:table-cell md:px-3 md:py-3.5 md:align-middle',
  mobile:
    'col-span-full row-2 mt-1 block sm:col-1 sm:row-2 md:table-cell md:mt-0 md:px-3 md:py-3.5 md:align-middle',
  delivery:
    'col-[1/3] row-3 mt-2 flex items-baseline gap-1.5 max-md:whitespace-nowrap sm:col-2 sm:row-2 sm:mt-1 sm:justify-self-end sm:text-right md:table-cell md:mt-0 md:px-3 md:py-3.5 md:text-start md:align-middle',
  deliveryLabel: 'text-xs text-[var(--md-muted)] md:hidden',
  amount: 'contents md:table-cell md:px-3 md:py-3.5 md:align-middle',
  amountValue:
    'col-3 row-3 mt-2 justify-self-end text-right sm:col-3 sm:row-2 sm:mt-1 md:mt-0 md:justify-self-auto md:text-start',
  amountMissing: 'max-sm:max-w-[5.5rem]',
  payment: 'col-3 row-4 justify-self-end sm:col-3 sm:row-3 md:justify-self-auto',
  paymentAction:
    'col-1 row-5 mt-2 block self-center empty:max-md:hidden sm:col-3 sm:row-4 sm:mt-1 sm:justify-self-end md:justify-self-auto',
  status:
    'col-[2/-1] row-1 block self-center justify-self-end md:table-cell md:px-3 md:py-3.5 md:align-middle',
  pill: 'max-md:whitespace-nowrap',
  srLabel: 'sr-only md:hidden',
  nextStep:
    'col-span-full row-5 block self-center justify-self-end md:table-cell md:px-3 md:py-3.5 md:align-middle',
  nextStepInner: 'mt-2 flex justify-end empty:hidden md:mt-0 md:justify-start',
}

const SIX_COL = {
  head: 'hidden xl:table-header-group',
  row: 'grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-4 border-l-[3px] px-3 py-3 xl:table-row xl:px-0 xl:py-0',
  order: 'col-1 row-1 block xl:table-cell xl:px-3 xl:py-3.5 xl:align-middle',
  mobile:
    'col-span-full row-2 mt-1 block sm:col-1 sm:row-[2/span_2] xl:table-cell xl:mt-0 xl:px-3 xl:py-3.5 xl:align-middle',
  delivery:
    'col-[1/3] row-3 mt-2 flex items-baseline gap-1.5 max-xl:whitespace-nowrap sm:col-2 sm:row-2 sm:mt-1 sm:justify-self-end sm:text-right xl:table-cell xl:mt-0 xl:px-3 xl:py-3.5 xl:text-start xl:align-middle',
  deliveryLabel: 'text-xs text-[var(--md-muted)] xl:hidden',
  amount: 'contents xl:table-cell xl:px-3 xl:py-3.5 xl:align-middle',
  amountValue:
    'col-3 row-3 mt-2 justify-self-end text-right sm:col-3 sm:row-2 sm:mt-1 xl:mt-0 xl:justify-self-auto xl:text-start',
  amountMissing: 'max-sm:max-w-[5.5rem]',
  payment: 'col-3 row-4 justify-self-end sm:col-3 sm:row-3 xl:justify-self-auto',
  paymentAction:
    'col-1 row-5 mt-2 block self-center empty:max-xl:hidden sm:col-3 sm:row-4 sm:mt-1 sm:justify-self-end xl:justify-self-auto',
  status:
    'col-[2/-1] row-1 block self-center justify-self-end xl:table-cell xl:px-3 xl:py-3.5 xl:align-middle',
  pill: 'max-xl:whitespace-nowrap',
  srLabel: 'sr-only xl:hidden',
  nextStep:
    'col-span-full row-5 block self-center justify-self-end xl:table-cell xl:px-3 xl:py-3.5 xl:align-middle',
  nextStepInner: 'mt-2 flex justify-end empty:hidden xl:mt-0 xl:justify-start',
}

const HEAD_CELL = 'vc-label px-3 py-2 text-left'

function itemCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'item' : 'items'}`
}

export type OrderLedgerProps = {
  orders: VendorOrderSummary[]
  /** Today as `YYYY-MM-DD`, from the caller, so every row on one screen agrees on "today". */
  todayIso: string
  /** Names the list for a screen reader; the visible heading lives on the panel. */
  caption: string
  /** Carried into history so the detail screen's own "Back to orders" restores this view. */
  linkState?: unknown
  /** Workspace base path for order links; defaults to active vendor account or `/vendor`. */
  basePath?: string
  /**
   * TEMP(vendor-orders-read-only): the one move the row is waiting for when order writes are
   * enabled. Left `undefined` while read-only.
   */
  renderNextStep?: (order: VendorOrderSummary) => ReactNode
  /**
   * TEMP(vendor-orders-read-only): sits under the amount when order writes are enabled.
   * Left `undefined` while read-only.
   */
  renderPaymentAction?: (order: VendorOrderSummary) => ReactNode
}

export function OrderLedger({
  orders,
  todayIso,
  caption,
  linkState,
  basePath,
  renderNextStep,
  renderPaymentAction,
}: OrderLedgerProps) {
  const navigate = useNavigate()
  const account = useContext(VendorAccountContext)
  const resolvedBasePath = basePath ?? account?.basePath ?? '/vendor'
  const style = renderNextStep ? SIX_COL : FIVE_COL

  function handleRowClick(event: MouseEvent<HTMLTableRowElement>, orderId: string) {
    if ((event.target as HTMLElement).closest('a, button, input, select, textarea')) return
    navigate(`${resolvedBasePath}/orders/${orderId}`, { state: linkState })
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>

        <thead className={style.head}>
          <tr className="border-b border-[var(--vc-edge)]">
            <th scope="col" className={cn(HEAD_CELL, 'w-[7rem]')}>
              Order
            </th>
            <th scope="col" className={cn(HEAD_CELL, 'w-[10rem]')}>
              Mobile
            </th>
            <th scope="col" className={cn(HEAD_CELL, 'w-[9rem]')}>
              Delivery
            </th>
            <th scope="col" className={cn(HEAD_CELL, 'w-[8.5rem]')}>
              Amount
            </th>
            <th scope="col" className={cn(HEAD_CELL, 'w-[9rem]')}>
              Status
            </th>
            {renderNextStep ? (
              <th scope="col" className={cn(HEAD_CELL, 'w-[13rem]')}>
                Next step
              </th>
            ) : null}
          </tr>
        </thead>

        <tbody className="vc-rows">
          {orders.map((order) => {
            const day = deliveryDayLabel(order.deliveryDate, todayIso)
            const delivery = presentDeliveryStatus(order.deliveryStatus)
            const payment = order.paymentStatus ? presentPaymentStatus(order.paymentStatus) : null
            const mobile = formatMobile(order.customerMobile)

            return (
              <tr
                key={order.id}
                onClick={(event) => handleRowClick(event, order.id)}
                className={cn(
                  LIST_ROW_HOVER,
                  'mx-0 rounded-none',
                  style.row,
                  day.overdue ? 'border-l-[var(--md-danger)]' : 'border-l-transparent',
                )}
              >
                <td className={style.order}>
                  <Link
                    to={`${resolvedBasePath}/orders/${order.id}`}
                    state={linkState}
                    aria-label={`Order #${order.id}`}
                    className="vc-num font-semibold hover:underline"
                  >
                    #{order.id}
                  </Link>
                  {order.itemCount != null ? (
                    <span className="vc-num mt-0.5 block text-xs text-[var(--md-muted)]">
                      {itemCountLabel(order.itemCount)}
                    </span>
                  ) : null}
                </td>

                <td className={style.mobile}>
                  <span className={style.srLabel}>Mobile</span>
                  {mobile ? (
                    <span className="vc-num block whitespace-nowrap text-[var(--md-ink)]">
                      {mobile}
                    </span>
                  ) : (
                    <span className="text-[var(--md-muted)]">—</span>
                  )}
                </td>

                <td className={style.delivery}>
                  <span className={style.deliveryLabel}>Delivery</span>
                  <span>
                    <span
                      className={cn(
                        'vc-num block',
                        day.overdue
                          ? 'font-medium text-[var(--md-danger)]'
                          : 'text-[var(--md-ink)]',
                      )}
                    >
                      {day.headline}
                    </span>
                    {day.detail ? (
                      <span className="vc-num block text-xs text-[var(--md-muted)]">
                        {day.detail}
                      </span>
                    ) : null}
                  </span>
                </td>

                {/*
                  Money facts stay in the Amount column: `null` is unknown and `0` is genuinely
                  free. TEMP(vendor-orders-read-only): payment badges and Mark paid controls wait
                  on `VENDOR_ORDER_WRITES_ENABLED`.
                */}
                <td className={style.amount}>
                  <span className={style.srLabel}>Amount</span>
                  {order.total != null ? (
                    <span
                      className={cn(
                        style.amountValue,
                        'vc-num block font-semibold whitespace-nowrap text-[var(--md-ink)]',
                      )}
                    >
                      {formatCurrency(order.total)}
                    </span>
                  ) : (
                    <span
                      className={cn(style.amountValue, style.amountMissing, 'block text-slate-500')}
                    >
                      Amount not available
                    </span>
                  )}
                  {VENDOR_ORDER_WRITES_ENABLED && payment ? (
                    <span
                      className={cn(
                        style.payment,
                        'block text-xs whitespace-nowrap',
                        payment.tone === 'success'
                          ? 'font-medium text-[var(--vc-tint-ink)]'
                          : 'text-[var(--md-muted)]',
                      )}
                    >
                      {payment.label}
                    </span>
                  ) : null}
                  {renderPaymentAction ? (
                    <span className={style.paymentAction}>{renderPaymentAction(order)}</span>
                  ) : null}
                </td>

                <td className={style.status}>
                  <span className={style.srLabel}>Status</span>
                  <span className={cn(deliveryStatusPillClass(order.deliveryStatus), style.pill)}>
                    {delivery.label}
                  </span>
                </td>

                {renderNextStep ? (
                  <td className={style.nextStep}>
                    <span className={style.nextStepInner}>{renderNextStep(order)}</span>
                  </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
