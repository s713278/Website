import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { ManagedStoreStateNotice } from '@/modules/vendor/components/ManagedStoreStateNotice'
import { OrderLedger } from '@/modules/vendor/components/OrderLedger'
import { RowSkeleton } from '@/shared/components/RowSkeleton'
import { StoreStatusScreen } from '@/modules/vendor/components/StoreStatusScreen'
import { ManagedShellNoticeContext, useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { groupByProduct } from '@/modules/vendor/lib/product-groups'
import { isoDay } from '@/modules/vendor/lib/work-queue'
import type { VendorOrderPage } from '@/modules/vendor/types/dashboard'
import { getErrorMessage, vendorOrdersService, vendorProductsService } from '@/shared/api'
import { LoadError, LoadingSkeleton } from '@/shared/components'

/**
 * One figure and what it counts, as the shared design draws it: the label small and
 * tracked out above, the number large below.
 *
 * The space between them is load-bearing. Both spans are inline, so without it the tile's
 * accessible name runs the two together as "Orders37".
 */
function MetricTile({ to, label, value }: { to: string; label: string; value: ReactNode }) {
  return (
    <Link
      to={to}
      className="rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-[var(--vc-panel)] px-4 py-3.5 shadow-[var(--vc-shadow)] transition hover:border-[var(--vc-tint-line)]"
    >
      <span className="vc-label block">{label}</span>{' '}
      <span className="font-display vc-num mt-1.5 block text-2xl font-bold">{value}</span>
    </Link>
  )
}

/**
 * A `MetricTile`'s frame with its two lines drawn as skeletons, so it holds the same space.
 * With a `label` it announces its own load; without one it is hidden, for tiles whose load
 * another status already announces.
 */
function MetricTilePlaceholder({ label }: { label?: string }) {
  return (
    <div
      aria-hidden={label ? undefined : 'true'}
      className="rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-[var(--vc-panel)] px-4 py-3.5 shadow-[var(--vc-shadow)]"
    >
      {label ? (
        <span role="status" aria-label={label} className="sr-only">
          {label}
        </span>
      ) : null}
      <LoadingSkeleton className="h-[0.84rem] w-16" />
      <LoadingSkeleton className="mt-1.5 h-8 w-10" />
    </div>
  )
}

/**
 * Products counted the way the Products page groups them, so the two never disagree. Loads on
 * its own so a slow catalog read never holds back the order counts; a failed read shows a dash.
 */
function ProductCountTile({ vendorId, basePath }: { vendorId: string; basePath: string }) {
  const [count, setCount] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setCount(null)
    setFailed(false)

    // Started a tick late so StrictMode's development mount-unmount-remount clears the first
    // timer before it fires, keeping the throwaway mount from starting a read only to abort it.
    const start = window.setTimeout(() => {
      void vendorProductsService
        .listSizes(vendorId, controller.signal)
        .then((sizes) => {
          if (!cancelled) setCount(groupByProduct(sizes).length)
        })
        .catch(() => {
          if (!cancelled) setFailed(true)
        })
    }, 0)

    return () => {
      cancelled = true
      window.clearTimeout(start)
      controller.abort()
    }
  }, [vendorId])

  if (count === null && !failed) return <MetricTilePlaceholder label="Loading your product count" />
  return <MetricTile to={`${basePath}/products`} label="Products" value={failed ? '—' : count} />
}

/**
 * The one orders read Overview makes — strictly keyed by store `vendorId`, never the
 * user-ID-keyed dashboard endpoint. Both the Orders tile and the Latest orders panel render
 * from it, so the total costs no request of its own.
 */
type LatestOrdersRead = {
  result: VendorOrderPage | null
  loading: boolean
  error: string
  reload: () => void
}

function useLatestOrders(vendorId: string): LatestOrdersRead {
  const [result, setResult] = useState<VendorOrderPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setResult(null)
    setLoading(true)
    setError('')

    // Started a tick late so StrictMode's development mount-unmount-remount clears the first
    // timer before it fires and the read is sent once.
    const start = window.setTimeout(() => {
      void vendorOrdersService
        .list(vendorId, { page: 0 }, { signal: controller.signal })
        .then((data) => {
          if (!cancelled) setResult(data)
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(getErrorMessage(err, 'Could not load your latest orders'))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 0)

    return () => {
      cancelled = true
      window.clearTimeout(start)
      controller.abort()
    }
  }, [vendorId, reloadToken])

  return { result, loading, error, reload: () => setReloadToken((token) => token + 1) }
}

/**
 * How many orders there are, and how much of the catalog is built. The total is the
 * latest-orders read's own count; that panel announces its load and its failure, so the tile
 * only holds its place and then shows a dash.
 */
function OverviewMetrics({
  vendorId,
  basePath,
  latest,
}: {
  vendorId: string
  basePath: string
  latest: LatestOrdersRead
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {latest.loading ? (
        <MetricTilePlaceholder />
      ) : (
        <MetricTile
          to={`${basePath}/orders`}
          label="Orders"
          value={latest.error || !latest.result ? '—' : latest.result.totalElements}
        />
      )}
      <ProductCountTile vendorId={vendorId} basePath={basePath} />
    </div>
  )
}

/** The first page of orders; paging and filtering live on Orders, one "See all" away. */
function LatestOrders({ basePath, latest }: { basePath: string; latest: LatestOrdersRead }) {
  const todayIso = useMemo(() => isoDay(new Date()), [])
  const { result, loading, error } = latest

  return (
    <DashboardPanel
      title="Latest orders"
      action={
        <Link
          to={`${basePath}/orders`}
          className="text-sm font-semibold text-[var(--md-muted)] transition hover:text-[var(--vc-tint-ink)]"
        >
          See all
        </Link>
      }
    >
      {loading ? <RowSkeleton label="Loading latest orders" /> : null}

      {!loading && error ? <LoadError onRetry={latest.reload} /> : null}

      {!loading && !error && result ? (
        result.orders.length ? (
          <OrderLedger
            orders={result.orders}
            todayIso={todayIso}
            caption="Latest orders"
            basePath={basePath}
          />
        ) : (
          <p className="px-4 py-8 text-center text-sm text-[var(--md-muted)]">
            <span className="mb-1 block font-semibold text-[var(--md-ink)]">No orders yet.</span>
            When a customer orders from your store, it will show up here.
          </p>
        )
      ) : null}
    </DashboardPanel>
  )
}

/**
 * The three jobs a vendor comes back to the console for, one tap from the first screen.
 *
 * Each says what it opens rather than selling it, and the storefront card is withheld until
 * there is a storefront to open — a card that lands on a 404 is worse than three cards.
 */
function QuickActions({
  basePath,
  storeIdentifier,
}: {
  basePath: string
  storeIdentifier: string | null
}) {
  const actions = [
    { to: `${basePath}/storefront`, title: 'Share shop link', detail: 'WhatsApp & Instagram' },
    { to: `${basePath}/products`, title: 'Manage products', detail: 'Prices & sizes' },
    ...(storeIdentifier
      ? [{ to: `/stores/${storeIdentifier}`, title: 'Open storefront', detail: 'Customer view' }]
      : []),
  ]

  return (
    <section aria-labelledby="quick-actions-heading">
      <h2 id="quick-actions-heading" className="font-display mb-2.5 text-base font-semibold">
        Quick actions
      </h2>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {actions.map(({ to, title, detail }) => (
          <Link
            key={to}
            to={to}
            className="grid gap-0.5 rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-[var(--vc-panel)] px-4 py-3.5 shadow-[var(--vc-shadow)] transition hover:border-[var(--vc-tint-line)] hover:bg-[var(--md-green-50)]/40"
          >
            <strong className="text-sm font-semibold">{title}</strong>
            <span className="text-xs text-[var(--md-muted)]">{detail}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

function OpenStoreOverview({
  vendorId,
  basePath,
  storeIdentifier,
}: {
  vendorId: string
  basePath: string
  storeIdentifier: string | null
}) {
  const latest = useLatestOrders(vendorId)

  return (
    <div className="grid gap-4">
      <OverviewMetrics vendorId={vendorId} basePath={basePath} latest={latest} />
      <LatestOrders basePath={basePath} latest={latest} />
      <QuickActions basePath={basePath} storeIdentifier={storeIdentifier} />
    </div>
  )
}

export function VendorOverviewPage() {
  const { vendorId, mode, basePath, storeState, context } = useVendorAccount()
  const shellShowsStateNotice = useContext(ManagedShellNoticeContext)

  if (mode === 'managed') {
    return (
      <div className="grid gap-4">
        {storeState !== 'OPEN' && !shellShowsStateNotice ? (
          <ManagedStoreStateNotice state={storeState} />
        ) : null}
        <OpenStoreOverview
          vendorId={vendorId}
          basePath={basePath}
          storeIdentifier={storeState === 'OPEN' ? context.storeIdentifier : null}
        />
      </div>
    )
  }

  /*
    The four non-open states share one screen and show nothing else. A vendor who cannot
    receive orders has no queue and no counts, and rendering empty ones would read as
    "no orders yet" rather than "your store is not open".
  */
  return storeState === 'OPEN' ? (
    <OpenStoreOverview
      vendorId={vendorId}
      basePath={basePath}
      storeIdentifier={context.storeIdentifier}
    />
  ) : (
    <StoreStatusScreen state={storeState} />
  )
}
