import { useEffect, useMemo, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { OrderFilterBar } from '@/modules/vendor/components/OrderFilterBar'
import { OrderLedger } from '@/modules/vendor/components/OrderLedger'
import { OrdersSectionTabs } from '@/modules/vendor/components/OrdersSectionTabs'
import { useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import {
  canRecordPayment,
  forwardActionLabel,
  forwardRefusalMessage,
  nextVendorDeliveryStatus,
  VENDOR_ORDER_WRITES_ENABLED,
} from '@/modules/vendor/lib/order-actions'
import {
  hasActiveOrderFilters,
  NO_RANGE,
  ORDER_PAGE_SIZES,
  rangeError,
  readOrdersQuery,
  writeOrdersQuery,
  type DeliveryRange,
} from '@/modules/vendor/lib/order-filters'
import { isoDay } from '@/modules/vendor/lib/work-queue'
import type { DeliveryStatus, VendorOrderPage } from '@/modules/vendor/types/dashboard'
import {
  getErrorMessage,
  isOrderAdvancePartial,
  isOrderTransitionRefused,
  vendorOrdersService,
} from '@/shared/api'
import { Button, LoadError, Spinner } from '@/shared/components'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { PagingFooter } from '@/shared/components/PagingFooter'
import { RowSkeleton } from '@/shared/components/RowSkeleton'
import { cn } from '@/shared/lib/utils'

/**
 * Shared Orders ledger for both vendors and managed stores.
 *
 * The whole search/filter/paging state (`mobile`, `status`, `start`, `end`, `page`, `size`)
 * lives in the URL and rides into Order Detail in `location.state.from` so "Back to orders"
 * and browser history both restore the exact filtered view.
 */
export function VendorOrdersPage() {
  const { vendorId, mode, basePath } = useVendorAccount()
  const [searchParams, setSearchParams] = useSearchParams()
  const { search } = useLocation()

  const query = useMemo(() => readOrdersQuery(searchParams), [searchParams])
  const { mobile, status, page, size } = query
  const { startDate, endDate } = query.range
  // Fixed for the life of the screen so "Today" stays stable if midnight passes.
  const today = useMemo(() => new Date(), [])
  const todayIso = useMemo(() => isoDay(today), [today])
  const rangeIssue = rangeError(query.range)
  const hasFilters = hasActiveOrderFilters(query)

  const [result, setResult] = useState<VendorOrderPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [payingId, setPayingId] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  function handleSearch(next: {
    mobile: string
    status: DeliveryStatus | null
    range: DeliveryRange
  }) {
    // Any new search returns to the first page so the user never lands past the end.
    setSearchParams(
      writeOrdersQuery({
        mobile: next.mobile,
        status: next.status,
        range: next.range,
        page: 0,
        size,
      }),
      { replace: true },
    )
  }

  function handleClearFilters() {
    setSearchParams(
      writeOrdersQuery({
        mobile: '',
        status: null,
        range: NO_RANGE,
        page: 0,
        size,
      }),
      { replace: true },
    )
  }

  function goToPage(nextPage: number) {
    setSearchParams(writeOrdersQuery({ ...query, page: Math.max(0, nextPage) }), { replace: true })
  }

  function changePageSize(nextSize: number) {
    setSearchParams(writeOrdersQuery({ ...query, size: nextSize, page: 0 }), { replace: true })
  }

  useEffect(() => {
    if (rangeIssue) {
      setResult(null)
      setLoadError('')
      setLoading(false)
      return
    }

    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setLoadError('')

    // Filtering and paging happen on the server: one request per view.
    void vendorOrdersService
      .list(
        vendorId,
        { page, size, mobile: mobile || null, status, startDate, endDate },
        { signal: controller.signal },
      )
      .then((data) => {
        if (!cancelled) setResult(data)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setResult(null)
        setLoadError(getErrorMessage(err, 'Could not load orders'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [vendorId, page, size, mobile, status, startDate, endDate, rangeIssue, reloadToken])

  async function advance(orderId: string, current: DeliveryStatus, next: DeliveryStatus) {
    setBusyId(orderId)
    setActionError('')
    try {
      await vendorOrdersService.advance(vendorId, orderId, current, next)
      setReloadToken((token) => token + 1)
    } catch (err) {
      // A refusal arrives as HTTP 200 and its reason is the same generic sentence for every
      // illegal edge, so the vendor is told what failed rather than what the backend said.
      setActionError(
        isOrderAdvancePartial(err) || isOrderTransitionRefused(err)
          ? forwardRefusalMessage(next, isOrderAdvancePartial(err))
          : getErrorMessage(err, 'Could not update the order'),
      )
    } finally {
      setBusyId(null)
    }
  }

  /**
   * Record that this order was paid.
   *
   * Its own busy marker rather than sharing `busyId`. The two are independent actions on
   * independent axes, so neither reports the other's progress and neither blocks it.
   * Where the record is kept is the service's business — see
   * `docs/adr/0003-payment-status-is-a-device-local-vendor-record.md`.
   */
  async function recordPayment(orderId: string) {
    setPayingId(orderId)
    setActionError('')
    try {
      await vendorOrdersService.setPaymentStatus(vendorId, orderId, 'PAID')
      setReloadToken((token) => token + 1)
    } catch (err) {
      // This record is the only copy that exists anywhere: no backend route stores one. A
      // write that did not land must not pass as one that did.
      setActionError(getErrorMessage(err, 'Could not save the payment record'))
    } finally {
      setPayingId(null)
    }
  }

  const orders = result?.orders ?? []
  const firstLoad = loading && result === null
  const refetching = loading && result !== null
  const totalPages = Math.max(1, result?.totalPages ?? 1)

  return (
    <div className="grid gap-4">
      <OrdersSectionTabs />

      <DashboardPanel
        title="All orders"
        action={refetching ? <Spinner label="Updating orders" /> : null}
      >
        <OrderFilterBar
          mobile={mobile}
          status={status}
          range={query.range}
          today={today}
          onSearch={handleSearch}
          onClear={handleClearFilters}
        />

        {rangeIssue ? (
          <p className="mb-4 text-sm text-[var(--md-danger)]">{rangeIssue}</p>
        ) : null}

        {actionError ? (
          <p className="mb-4 max-w-[68ch] text-sm text-[var(--md-danger)]">{actionError}</p>
        ) : null}

        {firstLoad ? <RowSkeleton label="Loading orders" /> : null}

        {/* A failed request is not an empty list: "No orders yet." would stop a user looking. */}
        {!loading && loadError ? (
          <LoadError onRetry={() => setReloadToken((token) => token + 1)} />
        ) : null}

        {!loading && !loadError && !rangeIssue && !orders.length ? (
          <p className="px-4 py-8 text-center text-sm text-[var(--md-muted)]">
            <span className="mb-1 block font-semibold text-[var(--md-ink)]">
              {hasFilters ? 'No orders match' : 'No orders yet.'}
            </span>
            {hasFilters
              ? 'Nothing matches these filters. Adjust your search or clear filters.'
              : mode === 'managed'
                ? 'When a customer orders from this store, it will show up here.'
                : 'When a customer orders from your store, it will show up here.'}
          </p>
        ) : null}

        {!firstLoad && !loadError && orders.length ? (
          <div
            aria-busy={refetching || undefined}
            className={cn(
              'transition-opacity motion-reduce:transition-none',
              refetching && 'opacity-60',
            )}
          >
            <OrderLedger
              orders={orders}
              todayIso={todayIso}
              caption={hasFilters ? 'Orders matching the current filters' : 'All orders'}
              linkState={{ from: `${basePath}/orders${search}` }}
              basePath={basePath}
              /*
                TEMP(vendor-orders-read-only): both row controls wait on the order-writes switch.
                Without them the ledger drops its "Next step" column; the handlers stay.
              */
              renderPaymentAction={
                VENDOR_ORDER_WRITES_ENABLED
                  ? (order) => {
                      if (
                        !canRecordPayment(order.deliveryStatus) ||
                        order.paymentStatus === 'PAID'
                      ) {
                        return null
                      }

                      return (
                        <Button
                          size="sm"
                          variant="link"
                          className="h-auto p-0 text-xs"
                          disabled={payingId !== null}
                          pending={payingId === order.id}
                          onClick={() => void recordPayment(order.id)}
                        >
                          {payingId === order.id ? 'Saving…' : 'Mark paid'}
                        </Button>
                      )
                    }
                  : undefined
              }
              renderNextStep={
                VENDOR_ORDER_WRITES_ENABLED
                  ? (order) => {
                      const next = nextVendorDeliveryStatus(order.deliveryStatus)
                      if (!next) return null

                      return (
                        <Button
                          size="sm"
                          className="rounded-full"
                          disabled={busyId !== null}
                          pending={busyId === order.id}
                          onClick={() => void advance(order.id, order.deliveryStatus, next)}
                        >
                          {busyId === order.id ? 'Working…' : forwardActionLabel(next)}
                        </Button>
                      )
                    }
                  : undefined
              }
            />
          </div>
        ) : null}

        {!firstLoad && !loadError && !rangeIssue && result !== null ? (
          <PagingFooter
            page={page}
            totalPages={totalPages}
            pageSize={size}
            pageSizes={ORDER_PAGE_SIZES}
            onPage={goToPage}
            onPageSize={changePageSize}
          />
        ) : null}
      </DashboardPanel>
    </div>
  )
}
