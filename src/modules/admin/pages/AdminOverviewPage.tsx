import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DashboardPanel } from '@/modules/vendor/components/DashboardPanel'
import {
  platformCategoriesService,
  platformProductsService,
  platformVendorsService,
  type PlatformProductStats,
} from '@/shared/api'
import { LoadingSkeleton } from '@/shared/components'

/** A read in flight, its answer, or its failure. Each tile's read settles on its own. */
type Read<T> = { state: 'loading' } | { state: 'done'; value: T } | { state: 'failed' }

function useRead<T>(read: (config: { signal: AbortSignal }) => Promise<T>): Read<T> {
  const [result, setResult] = useState<Read<T>>({ state: 'loading' })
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
  }, [read])
  return result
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

/**
 * One count. `value` is `undefined` while loading and `null` when unavailable: a count the
 * backend did not give is never shown as 0. The space between label and value keeps a linked
 * tile's accessible name from running them together.
 */
function CountTile({ label, value, loadingLabel, to }: {
  label: string
  value: number | null | undefined
  /** Announced while this tile's read is in flight; tiles sharing a read announce it once. */
  loadingLabel?: string
  to?: string
}) {
  const body = (
    <>
      <span className="vc-label block">{label}</span>{' '}
      {value === undefined ? (
        <>
          {loadingLabel ? <span role="status" aria-label={loadingLabel} className="sr-only" /> : null}
          <LoadingSkeleton className="mt-1.5 h-8 w-12" />
        </>
      ) : value === null ? (
        <span className="mt-1.5 block text-sm font-semibold text-[var(--md-muted)]">Unavailable</span>
      ) : (
        <span className="font-display vc-num mt-1.5 block text-2xl font-bold">{value}</span>
      )}
    </>
  )
  return to ? (
    <Link to={to} data-tile className={`${tileClass} transition hover:border-[var(--vc-tint-line)]`}>
      {body}
    </Link>
  ) : (
    <div data-tile className={tileClass}>
      {body}
    </div>
  )
}

/**
 * The platform at a glance: only the counts a backend read answers. Each read loads on its
 * own, so one failure marks only its tiles unavailable. The two "need" tiles open Products
 * with that filter on; Products shows one category at a time, so it opens on its first
 * category while the counts here are platform-wide.
 */
export function AdminOverviewPage() {
  const vendors = useRead(readVendorTotal)
  const categories = useRead(readCategoryTotal)
  const stats = useRead(readProductStats)
  const productFigure = (pick: (value: PlatformProductStats) => number | null) => figure(stats, pick)

  return (
    <DashboardPanel title="Platform overview">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <CountTile label="Vendors" value={figure(vendors, (total) => total)} loadingLabel="Loading the vendor count" />
        <CountTile label="Categories" value={figure(categories, (total) => total)} loadingLabel="Loading the category count" />
        <CountTile label="Products" value={productFigure((s) => s.total)} loadingLabel="Loading the product counts" />
        <CountTile label="Need a photo" value={productFigure((s) => s.needsPhoto)} to="/admin/products?needsPhoto=1" />
        <CountTile label="Need features" value={productFigure((s) => s.needsFeatures)} to="/admin/products?needsFeatures=1" />
      </div>
    </DashboardPanel>
  )
}
