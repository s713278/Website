import { useCallback, useEffect, useState } from 'react'
import { RetryButton } from '@/modules/admin/components/RetryButton'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { platformCategoriesService, platformProductsService, platformVendorsService } from '@/shared/api'
import { LoadingSkeleton } from '@/shared/components'

/** A read in flight, its answer, or its failure. Each tile's read settles on its own. */
type Read<T> = { state: 'loading' } | { state: 'done'; value: T } | { state: 'failed' }

function useRead<T>(read: (config: { signal: AbortSignal }) => Promise<T>): [Read<T>, () => void] {
  const [result, setResult] = useState<Read<T>>({ state: 'loading' })
  const [retryToken, setRetryToken] = useState(0)
  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setResult({ state: 'loading' })
    read({ signal: controller.signal })
      .then((value) => {
        if (!cancelled) setResult({ state: 'done', value })
      })
      .catch(() => {
        if (!cancelled) setResult({ state: 'failed' })
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [read, retryToken])
  const retry = useCallback(() => setRetryToken((token) => token + 1), [])
  return [result, retry]
}

const readVendorTotal = (config: { signal: AbortSignal }) => platformVendorsService.getTotal(config)
const readCategoryTotal = (config: { signal: AbortSignal }) => platformCategoriesService.getTotal(config)
const readProductStats = (config: { signal: AbortSignal }) => platformProductsService.getStats({}, config)

/** A figure from a read: the number, or `null` when the read failed or did not carry it. */
function figure<T>(read: Read<T>, pick: (value: T) => number | null): number | null | undefined {
  if (read.state === 'loading') return undefined
  return read.state === 'done' ? pick(read.value) : null
}

const tileClass =
  'block rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-[var(--vc-panel)] px-4 py-3.5 shadow-[var(--vc-shadow)]'

/** Retries a failed read from its tile. */
type TileRetry = { label: string; onRetry: () => void }

/**
 * One count. `value` is `undefined` while loading and `null` when unavailable: a count the
 * backend did not give is never shown as 0. The space between label and value keeps a linked
 * tile's accessible name from running them together.
 */
function CountTile({ label, value, loadingLabel, retry }: {
  label: string
  value: number | null | undefined
  /** Announced while this tile's read is in flight. */
  loadingLabel: string
  retry: TileRetry | null
}) {
  return (
    <div data-tile className={tileClass}>
      <span className="vc-label block">{label}</span>{' '}
      {value === undefined ? (
        <>
          <span role="status" aria-label={loadingLabel} className="sr-only" />
          <LoadingSkeleton className="mt-1.5 h-8 w-12" />
        </>
      ) : value === null ? (
        <span className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-[var(--md-muted)]">
          Unavailable
          {retry ? <RetryButton label={retry.label} onRetry={retry.onRetry} /> : null}
        </span>
      ) : (
        <span className="font-display vc-num mt-1.5 block text-2xl font-bold">{value}</span>
      )}
    </div>
  )
}

/**
 * The platform at a glance: only the counts a backend read answers, one read each. Each loads
 * on its own, so one failure marks only its tile unavailable, with a Retry. Vendor counts by
 * store state and orders today have no backing read (API_GAPS.md), so they are not shown.
 */
export function AdminOverviewPage() {
  const [vendors, retryVendors] = useRead(readVendorTotal)
  const [categories, retryCategories] = useRead(readCategoryTotal)
  const [stats, retryStats] = useRead(readProductStats)
  const retryIfFailed = (read: Read<unknown>, label: string, onRetry: () => void): TileRetry | null =>
    read.state === 'failed' ? { label, onRetry } : null

  return (
    <div className="grid gap-4">
      <DashboardPanel>
        <h2 className="vc-label">Admin</h2>
        <p className="mt-1 text-sm text-[var(--md-muted)]">
          The marketplace at a glance: vendors on the platform, and the size of the shared catalog.
        </p>
      </DashboardPanel>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CountTile
          label="Vendors"
          value={figure(vendors, (total) => total)}
          loadingLabel="Loading the vendor count"
          retry={retryIfFailed(vendors, 'Retry the vendor count', retryVendors)}
        />
        <CountTile
          label="Categories"
          value={figure(categories, (total) => total)}
          loadingLabel="Loading the category count"
          retry={retryIfFailed(categories, 'Retry the category count', retryCategories)}
        />
        <CountTile
          label="Products"
          value={figure(stats, (s) => s.total)}
          loadingLabel="Loading the product count"
          retry={retryIfFailed(stats, 'Retry the product count', retryStats)}
        />
      </div>
    </div>
  )
}
