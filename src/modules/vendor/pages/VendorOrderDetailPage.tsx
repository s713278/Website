import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { CustomerContact } from '@/modules/vendor/components/CustomerContact'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import {
  canCancel,
  canRecordPayment,
  forwardActionLabel,
  forwardRefusalMessage,
  nextVendorDeliveryStatus,
  presentDeliveryStatus,
  presentPaymentStatus,
  VENDOR_ORDER_WRITES_ENABLED,
} from '@/modules/vendor/lib/order-actions'
import { chargeLines, chargesReconcile } from '@/modules/vendor/lib/order-charges'
import {
  deliveryMethodLabel,
  deliverySlotLabel,
  resolveOrderBackPath,
} from '@/modules/vendor/lib/order-detail'
import { deliveryStatusPillClass } from '@/modules/vendor/lib/status-pill'
import type {
  DeliveryStatus,
  PaymentStatus,
  VendorOrderDetail,
} from '@/modules/vendor/types/dashboard'
import { getErrorMessage, isOrderAdvancePartial, isOrderTransitionRefused, vendorOrdersService } from '@/shared/api'
import { Badge, Button, Card, EmptyState, Input, LoadError, Skeleton, Spinner } from '@/shared/components'
import { cn, formatCurrency } from '@/shared/lib/utils'

/**
 * The first read's placeholder: the order panel and the bill at their real sizes, so the
 * page does not jump when the order lands. Payment and cancel blocks depend on the status
 * and are left out.
 *
 * TEMP(vendor-orders-read-only): the payment-badge pill and the action row follow the
 * order-writes switch, so a read-only page does not jump either.
 */
function OrderDetailSkeleton() {
  return (
    <div aria-busy="true">
      <span role="status" aria-label="Loading order" className="sr-only">
        Loading order
      </span>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <DashboardPanel>
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-5 w-20 rounded-full" />
            {VENDOR_ORDER_WRITES_ENABLED ? <Skeleton className="h-5 w-20 rounded-full" /> : null}
          </div>
          <div className="mt-4">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="mt-1 h-5 w-44" />
          </div>
          <div className="mt-5 grid gap-4 border-t border-[var(--vc-rule)] pt-4 sm:grid-cols-2">
            <div>
              <Skeleton className="h-5 w-20" />
              <Skeleton className="mt-0.5 h-5 w-32" />
            </div>
            <div>
              <Skeleton className="h-5 w-20" />
              <Skeleton className="mt-0.5 h-5 w-24" />
            </div>
            <div className="sm:col-span-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="mt-0.5 h-5 w-64 max-w-full" />
            </div>
          </div>
          {VENDOR_ORDER_WRITES_ENABLED ? (
            <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--vc-rule)] pt-5">
              <Skeleton className="h-8 w-32 rounded-full" />
              <Skeleton className="h-8 w-28 rounded-full" />
            </div>
          ) : null}
        </DashboardPanel>

        <Card className="p-0">
          <div className="border-b border-[var(--vc-edge)] px-5 py-3.5">
            <Skeleton className="h-6 w-20" />
          </div>
          <ul className="vc-rows">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="flex items-start justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <Skeleton className="h-5 w-36" />
                  <Skeleton className="mt-0.5 h-4 w-24" />
                </div>
                <Skeleton className="h-5 w-14" />
              </li>
            ))}
          </ul>
          <div className="space-y-1.5 border-t border-[var(--vc-rule)] px-5 py-4">
            <div className="flex justify-between gap-4">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-5 w-14" />
            </div>
            <div className="flex justify-between gap-4">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-12" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-[var(--vc-edge)] px-5 py-4">
            <Skeleton className="h-5 w-12" />
            <Skeleton className="h-7 w-20" />
          </div>
        </Card>
      </div>
    </div>
  )
}

/**
 * One order, with its lines.
 *
 * A route rather than an inline expand on the list: line items come from a second
 * endpoint (`/orders/{id}/items`), so expanding rows in place would cost one request per
 * expand. This way a vendor pays for detail only when they ask for it, and the URL is
 * shareable.
 *
 * Three failures are told apart deliberately — still loading, the request failed, and there
 * is no such order. They need different words and only one of them is worth a retry; the
 * previous version collapsed all three into "Order not found".
 */
export function VendorOrderDetailPage() {
  const { orderId = '' } = useParams()
  const { state } = useLocation()
  const { vendorId, mode, basePath } = useVendorAccount()
  const [order, setOrder] = useState<VendorOrderDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  // Loading is set here as well as in the effect, so an action's `setBusy(false)` lands in the
  // same commit and its buttons are never briefly enabled before the re-read starts.
  const reload = useCallback(() => {
    setLoading(true)
    setReloadToken((token) => token + 1)
  }, [])

  // The Orders list hands its filters over in history state, so this screen's own back
  // button returns to the view the vendor left rather than to an unfiltered list.
  const backTo = resolveOrderBackPath(state, basePath)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setLoadError('')

    void vendorOrdersService
      .get(vendorId, orderId, { signal: controller.signal })
      .then((data) => {
        if (!cancelled) setOrder(data)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        // `get` answers a missing order with `null`, so anything thrown here is a failure
        // of the request itself — which is the one of the two that retrying can fix.
        setOrder(null)
        setLoadError(getErrorMessage(err, 'Could not load this order'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [vendorId, orderId, reloadToken])

  /**
   * One visible step along the delivery chain, including both wire hops for legacy New.
   *
   * Separate from `run` because a refusal is not an error message to pass through: it
   * arrives as HTTP 200, and every refusal carries the same generic reason, so the vendor
   * is told what did not happen rather than handed a sentence about an input they never
   * typed.
   */
  async function advance(next: DeliveryStatus) {
    if (!order) return
    setBusy(true)
    setActionError('')
    try {
      await vendorOrdersService.advance(vendorId, orderId, order.deliveryStatus, next)
      reload()
    } catch (err) {
      setActionError(
        isOrderAdvancePartial(err) || isOrderTransitionRefused(err)
          ? forwardRefusalMessage(next, isOrderAdvancePartial(err))
          : getErrorMessage(err, 'Could not update the order'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true)
    setActionError('')
    try {
      await action()
      reload()
    } catch (err) {
      // Nothing entered is cleared here: a cancellation reason typed into a failed attempt
      // is still the reason, and retyping it is a punishment for the backend's failure.
      setActionError(getErrorMessage(err, fallback))
    } finally {
      setBusy(false)
    }
  }

  /*
   * The first thing on the screen, under the top bar that names the order. Pushed to the
   * far right as a header action it sits a screen's width from the order it returns from,
   * and a vendor reads it as unrelated chrome. Where you came from belongs before where
   * you are.
   */
  const backLink = (
    <Link
      to={backTo}
      className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--md-muted)] transition hover:text-[var(--md-ink)]"
    >
      <ChevronLeft className="size-4" aria-hidden />
      Back to orders
    </Link>
  )

  /* The not-found screen has nothing to go back above, so there the link is the action. */
  const backButton = (
    <Link to={backTo}>
      <Button size="sm" variant="secondary">
        Back to orders
      </Button>
    </Link>
  )

  /*
   * Only the first read of this order hides it. A re-read after an action keeps the order on
   * screen, dimmed; a different order (same route element, new param) is a first read again.
   */
  const firstLoad = loading && (order === null || order.id !== orderId)

  if (firstLoad) {
    return (
      <div>
        <div className="mb-4 flex">{backLink}</div>
        <OrderDetailSkeleton />
      </div>
    )
  }

  if (loadError) {
    return (
      <div>
        <div className="mb-4 flex">{backLink}</div>
        <LoadError onRetry={reload} />
      </div>
    )
  }

  if (!order) {
    return (
      <EmptyState
        title="Order not found"
        description={
          mode === 'managed'
            ? 'There is no order with this number on this store.'
            : 'There is no order with this number on your store.'
        }
        action={backButton}
      />
    )
  }

  const delivery = presentDeliveryStatus(order.deliveryStatus)
  const next = nextVendorDeliveryStatus(order.deliveryStatus)
  // Both directions live here and nowhere else. Reversal off the list keeps it off the
  // fast path, where a paid flag flipped by accident is a flag nothing else can correct.
  // Read from what is on screen, not from where the value came from: the screen cannot
  // tell a device record from a backend `PAID`, and it is the service's job to keep it
  // that way. Nothing can produce a backend `PAID` today.
  const paymentTarget: PaymentStatus = order.paymentStatus === 'PAID' ? 'DUE' : 'PAID'
  const lines = chargeLines(order.charges)
  const reconciles = chargesReconcile(order.charges, order.total)
  const deliveryMethod = deliveryMethodLabel(order.deliveryMethod)
  const deliverySlot = deliverySlotLabel(order)
  const notes = order.notes?.trim() || null
  const hasDetails = Boolean(
    order.storeName ||
      deliveryMethod ||
      order.deliveryDate ||
      deliverySlot ||
      order.deliveryAddress ||
      notes,
  )

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        {backLink}
        {loading ? <Spinner label="Updating order" /> : null}
      </div>

      <div
        aria-busy={loading || undefined}
        className={cn('transition-opacity motion-reduce:transition-none', loading && 'opacity-60')}
      >
        {actionError ? (
          <p className="mb-4 max-w-[68ch] text-sm text-[var(--md-danger)]">{actionError}</p>
        ) : null}

        {/*
          The order on the left, the bill on the right. They are two different questions — what
          do I do with this, and what does it come to — and stacking them put the second one
          below the fold on every order with more than a couple of lines.
        */}
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <DashboardPanel>
            <div className="flex flex-wrap items-center gap-2">
              <span className={deliveryStatusPillClass(order.deliveryStatus)}>{delivery.label}</span>
              {/* TEMP(vendor-orders-read-only): no payment claim while orders are read-only. */}
              {VENDOR_ORDER_WRITES_ENABLED && order.paymentStatus ? (
                <Badge tone={presentPaymentStatus(order.paymentStatus).tone}>
                  {presentPaymentStatus(order.paymentStatus).label}
                </Badge>
              ) : null}
            </div>

            {/*
              This read carries a real `customer_name`, unlike a list row — so the detail screen
              shows a person, with the number as an action beside it rather than in its place.
            */}
            <CustomerContact
              name={order.customerName}
              mobile={order.customerMobile}
              className="mt-4"
            />

            {hasDetails ? (
              <dl className="mt-5 grid gap-4 border-t border-[var(--vc-rule)] pt-4 text-sm sm:grid-cols-2">
                {order.storeName ? (
                  <div>
                    <dt className="text-[var(--md-muted)]">Store</dt>
                    <dd className="mt-0.5 font-medium">{order.storeName}</dd>
                  </div>
                ) : null}
                {deliveryMethod ? (
                  <div>
                    <dt className="text-[var(--md-muted)]">Delivery method</dt>
                    <dd className="mt-0.5 font-medium">{deliveryMethod}</dd>
                  </div>
                ) : null}
                {order.deliveryDate ? (
                  <div>
                    <dt className="text-[var(--md-muted)]">Delivery date</dt>
                    <dd className="vc-num mt-0.5 font-medium">{order.deliveryDate}</dd>
                  </div>
                ) : null}
                {deliverySlot ? (
                  <div>
                    <dt className="text-[var(--md-muted)]">Delivery slot</dt>
                    <dd className="vc-num mt-0.5 font-medium">{deliverySlot}</dd>
                  </div>
                ) : null}
                {order.deliveryAddress ? (
                  <div className="sm:col-span-2">
                    <dt className="text-[var(--md-muted)]">Delivering to</dt>
                    <dd className="mt-0.5 font-medium">{order.deliveryAddress}</dd>
                  </div>
                ) : null}
                {notes ? (
                  <div className="sm:col-span-2">
                    <dt className="text-[var(--md-muted)]">Order notes</dt>
                    <dd className="mt-0.5 whitespace-pre-line font-medium">{notes}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}

            {/* TEMP(vendor-orders-read-only): the action row waits on the order-writes switch. */}
            {VENDOR_ORDER_WRITES_ENABLED ? (
              <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--vc-rule)] pt-5">
                {next ? (
                  <Button
                    size="sm"
                    className="rounded-full"
                    pending={busy}
                    disabled={busy || loading}
                    onClick={() => void advance(next)}
                  >
                    {busy ? 'Working…' : forwardActionLabel(next)}
                  </Button>
                ) : null}
                {canCancel(order.deliveryStatus) && !cancelling ? (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setCancelling(true)}>
                    Cancel order
                  </Button>
                ) : null}
              </div>
            ) : null}

            {/*
              The vendor's own record that they were paid, kept on this device.

              The platform never handles the money — a customer pays their vendor in cash at
              the door or by UPI — so payment status is not a fact the system can observe, and
              no backend route stores one. See
              `docs/adr/0003-payment-status-is-a-device-local-vendor-record.md`.

              The control is withheld on a cancelled order, because marking one paid raises a
              refund question v1 has no answer for. **The sentence is not**: an order marked
              paid and then cancelled still shows a Paid badge, and a badge with no word about
              where it came from is exactly what that sentence exists to prevent.

              TEMP(vendor-orders-read-only): hidden, with its sentence, while orders are read-only.
            */}
            {VENDOR_ORDER_WRITES_ENABLED &&
            (canRecordPayment(order.deliveryStatus) || order.paymentStatus === 'PAID') ? (
              <div className="mt-5 border-t border-[var(--vc-rule)] pt-5">
                {canRecordPayment(order.deliveryStatus) ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy || loading}
                    onClick={() =>
                      void run(
                        () => vendorOrdersService.setPaymentStatus(vendorId, order.id, paymentTarget),
                        'Could not save the payment record',
                      )
                    }
                  >
                    {paymentTarget === 'PAID' ? 'Mark paid' : 'Mark unpaid'}
                  </Button>
                ) : null}
                {/*
                  One quiet sentence, not a banner and not a per-row footnote. It is the only
                  thing standing between a vendor and believing their accounts synced.
                */}
                <p
                  className={`max-w-[68ch] text-sm text-[var(--md-muted)] ${
                    canRecordPayment(order.deliveryStatus) ? 'mt-3' : ''
                  }`}
                >
                  This payment record is saved on this device only — it will not appear on
                  another phone or computer.
                </p>
              </div>
            ) : null}

            {/* TEMP(vendor-orders-read-only): unreachable without its button; gated to match. */}
            {VENDOR_ORDER_WRITES_ENABLED && cancelling ? (
              <div className="mt-5 rounded-lg border border-[var(--vc-edge)] bg-slate-50/60 p-4">
                <p className="text-sm font-medium">Cancel this order?</p>
                <p className="mt-1 text-sm text-[var(--md-muted)]">
                  The customer is told the order was cancelled. This cannot be undone.
                </p>
                <div className="mt-3">
                  <Input
                    label="Reason"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder="Out of stock"
                  />
                </div>
                <div className="mt-3 flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setCancelling(false)
                      setReason('')
                    }}
                  >
                    Keep order
                  </Button>
                  <Button
                    size="sm"
                    pending={busy}
                    disabled={busy || loading || !reason.trim()}
                    onClick={() =>
                      void run(async () => {
                        // Its own endpoint, never the bulk one: `CANCELLED` is in that enum but
                        // 417s through it.
                        await vendorOrdersService.cancel(vendorId, order.id, reason.trim())
                        setCancelling(false)
                        setReason('')
                      }, 'Could not cancel the order')
                    }
                  >
                    {busy ? 'Cancelling…' : 'Cancel order'}
                  </Button>
                </div>
              </div>
            ) : null}
          </DashboardPanel>

          {/*
            The bill. Every figure on it — line amounts, charges and the total — is right-aligned
            on one edge in tabular figures, so the column reads down as a column and a vendor can
            check the arithmetic the way they would on paper.
          */}
          <Card className="p-0">
            <h2 className="font-display border-b border-[var(--vc-edge)] px-5 py-3.5 text-base font-semibold">
              Items
            </h2>
            {!order.lines.length ? (
              <p className="px-5 py-4 text-sm text-[var(--md-muted)]">No items on this order.</p>
            ) : (
              <ul className="vc-rows">
                {order.lines.map((line) => (
                  <li key={line.id} className="flex items-baseline justify-between gap-4 px-5 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{line.name}</p>
                      {/*
                        Quantity and unit price are both read from the response; neither is
                        derived from the line total, so a line whose numbers disagree shows the
                        disagreement rather than a tidied version of it.
                      */}
                      <p className="vc-num mt-0.5 text-xs text-[var(--md-muted)]">
                        {line.size ? `${line.size} · ` : ''}
                        {line.quantity} ×
                        {line.unitPrice != null ? ` ${formatCurrency(line.unitPrice)}` : ''}
                      </p>
                    </div>
                    {line.amount != null ? (
                      <p className="vc-num shrink-0 text-sm font-semibold">
                        {formatCurrency(line.amount)}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            {/*
              Only the charges the response carried. Nothing here is derived from the total to
              make the column add up — a charge invented to close a gap is a charge the vendor
              would be asked to explain, and no system anywhere holds it.
            */}
            {lines.length ? (
              <dl className="space-y-1.5 border-t border-[var(--vc-rule)] px-5 py-4 text-sm">
                {lines.map((line) => (
                  <div key={line.key} className="flex items-baseline justify-between gap-4">
                    <dt className="text-[var(--md-muted)]">{line.label}</dt>
                    <dd className="vc-num">{formatCurrency(line.amount)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}

            {/*
              The total sits on the panel's own edge weight rather than a row rule: it closes the
              bill, and closing it with the same line that separates two items would let the eye
              run straight past.
            */}
            {order.total != null ? (
              <div className="flex items-baseline justify-between gap-4 border-t border-[var(--vc-edge)] px-5 py-4">
                <span className="text-sm font-medium">Total</span>
                <span className="font-display vc-num text-lg font-bold">
                  {formatCurrency(order.total)}
                </span>
              </div>
            ) : (
              <p className="border-t border-[var(--vc-edge)] px-5 py-4 text-sm text-slate-500">
                Amount not available
              </p>
            )}

            {reconciles === false ? (
              <p className="border-t border-[var(--vc-rule)] px-5 py-3 text-sm text-[var(--md-muted)]">
                These charges do not add up to the total. They are shown exactly as the store recorded
                them; nothing has been added to close the difference.
              </p>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  )
}
