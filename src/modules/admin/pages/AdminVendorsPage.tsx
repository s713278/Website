import { useCallback, useEffect, useState } from 'react'
import { DashboardPanel } from '@/modules/vendor/components/DashboardPanel'
import { RowSkeleton } from '@/modules/vendor/components/RowSkeleton'
import { getErrorMessage, platformVendorsService, type PlatformPage, type PlatformVendorRow } from '@/shared/api'
import { Badge, Button, LoadError, SearchField, Spinner } from '@/shared/components'
import { cn } from '@/shared/lib/utils'

const PAGE_SIZES = [10, 25, 50] as const
const SEARCH_DELAY_MS = 300

const selectClass =
  'h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[var(--md-ink)] outline-none focus:border-[var(--md-green-600)] focus:ring-3 focus:ring-[var(--md-green-600)]/15 max-sm:h-11'

const STATE_TONES: Record<string, 'success' | 'warning' | 'danger'> = {
  ACTIVE: 'success',
  APPROVED: 'success',
  PENDING: 'warning',
  INACTIVE: 'warning',
  SUSPENDED: 'danger',
  REJECTED: 'danger',
}

/** A wire state such as `ACTIVE` or `UNDER_REVIEW`, as words: "Active", "Under review". */
function stateLabel(value: string) {
  const words = value.replace(/_/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function StateBadge({ value }: { value: string | null }) {
  if (!value) return null
  return <Badge tone={STATE_TONES[value.toUpperCase()] ?? 'neutral'}>{stateLabel(value)}</Badge>
}

/** One vendor. Read-only: the row neither opens nor offers any action. */
function VendorRow({ vendor }: { vendor: PlatformVendorRow }) {
  return (
    <li aria-label={vendor.name} className="py-3">
      <span className="font-display block leading-snug font-semibold [overflow-wrap:anywhere]">{vendor.name}</span>
      <div className="mt-1 flex min-h-5 flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[var(--md-muted)]">
        <span className="vc-num">ID {vendor.id}</span>
        {vendor.phone ? <span className="vc-num">{vendor.phone}</span> : null}
        <StateBadge value={vendor.vendorStatus} />
        <StateBadge value={vendor.approvalStatus} />
      </div>
    </li>
  )
}

/**
 * Every vendor on the platform: a read-only, paged list searchable by business name, phone
 * number or id. Rows show only what the response carried.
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
          placeholder="Search by business name, phone or ID…"
          aria-label="Search vendors"
          minChars={1}
        />
        {vendors ? (
          <p className="text-sm text-[var(--md-muted)]">
            <strong className="vc-num font-bold text-[var(--md-ink)]">{vendors.totalElements}</strong>{' '}
            {vendors.totalElements === 1 ? 'vendor' : 'vendors'}
          </p>
        ) : null}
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
                <ul className="vc-rows border-t border-[var(--vc-edge)]">
                  {vendors.items.map((vendor) => (
                    <VendorRow key={vendor.id} vendor={vendor} />
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-[var(--md-muted)]">
                  <span className="mb-1 block font-semibold text-[var(--md-ink)]">No vendors match</span>
                  Try another name, phone number or ID.
                </p>
              )}
            </div>
          </>
        )}

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--vc-edge)] pt-3.5">
          <label className="flex items-center gap-2 text-sm text-[var(--md-muted)]">
            Rows per page
            <select
              className={selectClass}
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value))
                setPage(0)
              }}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              className="rounded-full bg-white max-sm:h-11"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </Button>
            <span className="vc-num text-sm text-[var(--md-muted)]">
              Page {page + 1} of {totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="rounded-full bg-white max-sm:h-11"
              disabled={page >= totalPages - 1}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </div>
    </DashboardPanel>
  )
}
