import { useCallback, useEffect, useState } from 'react'
import { PagingFooter } from '@/shared/components/PagingFooter'
import { PAGE_SIZES } from '@/shared/lib/list-paging'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { RowSkeleton } from '@/shared/components/RowSkeleton'
import { getErrorMessage, platformVendorsService, type PlatformPage, type PlatformVendorRow } from '@/shared/api'
import { LoadError, SearchField, Spinner } from '@/shared/components'
import { cn } from '@/shared/lib/utils'

const SEARCH_DELAY_MS = 300


/**
 * A store's condition, in the words the vendor dashboard uses, from the two states the vendor
 * list carries. It follows the vendor side's ranking: suspension and rejection first, then an
 * account that is not active yet is still setting up, then approval decides open or under
 * review. The list carries no setup progress, so an active store with setup steps left reads by
 * its approval. Approval is shown as recorded: `PENDING` is under review here, without the vendor
 * side's interim reading of it as approved. `null` when the response cannot decide it.
 */
function vendorStoreState(vendor: Pick<PlatformVendorRow, 'vendorStatus' | 'approvalStatus'>): string | null {
  const status = vendor.vendorStatus?.toUpperCase() ?? null
  const approval = vendor.approvalStatus?.toUpperCase() ?? null
  if (status === 'SUSPENDED') return 'Suspended'
  if (approval === 'REJECTED') return 'Rejected'
  if (status === null) return null
  if (status !== 'ACTIVE') return 'Setting up'
  if (approval === 'APPROVED' || approval === 'ACTIVE') return 'Open'
  return approval === null ? null : 'Under review'
}

const HEAD_CELL = 'px-2.5 pb-2 text-left text-xs font-bold tracking-wide text-[var(--md-muted)] uppercase first:pl-0'
const CELL = 'px-2.5 py-3 align-top first:pl-0'

/** One vendor. Read-only: the row neither opens nor offers any action. */
function VendorRow({ vendor }: { vendor: PlatformVendorRow }) {
  const [area, ...moreAreas] = vendor.areas
  return (
    <tr className="border-b border-[var(--vc-edge)]">
      <th scope="row" className={cn(CELL, 'text-left font-normal')}>
        <span className="block leading-snug font-medium [overflow-wrap:anywhere]">{vendor.name}</span>
        {vendor.phone ? <span className="vc-num block text-xs text-[var(--md-muted)]">{vendor.phone}</span> : null}
      </th>
      <td className={cn(CELL, 'vc-num whitespace-nowrap')} title={moreAreas.length ? vendor.areas.join(', ') : undefined}>
        {area ?? null}
        {moreAreas.length ? <span className="text-[var(--md-muted)]"> +{moreAreas.length}</span> : null}
      </td>
      <td className={CELL}>{vendorStoreState(vendor)}</td>
    </tr>
  )
}

/**
 * Every vendor on the platform: a read-only, paged list searchable by business name (the backend's
 * search matches nothing else; see API_GAPS.md). Rows show only what the response carried; the
 * list has no plan state, so the reference's Plan column waits on the backend (API_GAPS.md).
 */
export function AdminVendorsPage() {
  const [search, setSearch] = useState('')
  const [searchKey, setSearchKey] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0])

  const [vendors, setVendors] = useState<PlatformPage<PlatformVendorRow> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  // The search applies once typing pauses, and only when the words actually changed.
  useEffect(() => {
    const next = search.trim()
    if (next === searchKey) return
    const id = window.setTimeout(() => {
      setSearchKey(next)
      setPage(0)
    }, SEARCH_DELAY_MS)
    return () => window.clearTimeout(id)
  }, [search, searchKey])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void platformVendorsService
      .list({ page, pageSize, searchKey }, { signal: controller.signal })
      .then((read) => {
        if (!cancelled) setVendors(read)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load the vendors'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [page, pageSize, searchKey, reloadToken])

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])
  const totalPages = Math.max(1, vendors?.totalPages ?? 1)

  return (
    <DashboardPanel
      title="Platform vendors"
      action={loading && vendors !== null ? <Spinner label="Updating vendors" /> : null}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SearchField
          className="w-full sm:max-w-md"
          value={search}
          onChange={setSearch}
          placeholder="Search by business name…"
          aria-label="Search vendors"
          minChars={1}
        />
      </div>

      <div className="mt-3.5">
        {vendors === null ? (
          error ? (
            <LoadError message={error} onRetry={reload} />
          ) : (
            <RowSkeleton label="Loading vendors" rowClassName="h-[4.5rem] rounded-xl" className="gap-2.5" />
          )
        ) : (
          <>
            {error ? <LoadError message={error} onRetry={reload} className="mb-4" /> : null}
            <div
              aria-busy={loading || undefined}
              className={cn('transition-opacity motion-reduce:transition-none', loading && 'opacity-60')}
            >
              {vendors.items.length ? (
                <table className="w-full table-fixed border-collapse text-sm">
                  <colgroup>
                    <col />
                    <col className="w-24 sm:w-[28%]" />
                    <col className="w-28 sm:w-[28%]" />
                  </colgroup>
                  <thead className="border-b border-[var(--vc-edge)]">
                    <tr>
                      <th scope="col" className={HEAD_CELL}>Store</th>
                      <th scope="col" className={HEAD_CELL}>Area</th>
                      <th scope="col" className={HEAD_CELL}>Store state</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vendors.items.map((vendor) => (
                      <VendorRow key={vendor.id} vendor={vendor} />
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-[var(--md-muted)]">
                  <span className="mb-1 block font-semibold text-foreground">No vendors match</span>
                  Try another business name.
                </p>
              )}
            </div>
          </>
        )}

        <PagingFooter
          page={page}
          totalPages={totalPages}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={(size) => {
            setPageSize(size)
            setPage(0)
          }}
        />
      </div>
    </DashboardPanel>
  )
}
