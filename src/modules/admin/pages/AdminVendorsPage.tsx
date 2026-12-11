import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  BILLING_STATE_FILTER_OPTIONS,
  formatVendorJoinedDate,
  formatVendorPhone,
  presentVendorBillingState,
  presentVendorStoreState,
  readAdminVendorsListState,
  STORE_STATE_FILTER_OPTIONS,
  VENDOR_PAGE_SIZES,
  type AdminVendorsListState,
} from '@/modules/admin/lib/vendor-list'
import { PagingFooter } from '@/shared/components/PagingFooter'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import {
  DIRECTORY_CELL,
  DIRECTORY_FIELD_LABEL,
  DIRECTORY_HEAD_CELL,
  QuietDash,
} from '@/shared/components/DirectoryTable'
import { RowSkeleton } from '@/shared/components/RowSkeleton'
import { getErrorMessage, platformVendorsService, type PlatformPage, type PlatformVendorRow } from '@/shared/api'
import { Badge, Button, LoadError, SearchField, Spinner } from '@/shared/components'
import { LIST_SELECT_CLASS } from '@/shared/lib/list-paging'
import { cn } from '@/shared/lib/utils'

const FIELD_LABEL = DIRECTORY_FIELD_LABEL
const HEAD_CELL = DIRECTORY_HEAD_CELL
const CELL = DIRECTORY_CELL

/** One vendor row in the 6-column platform directory. */
function VendorRow({ vendor, listState }: { vendor: PlatformVendorRow; listState: AdminVendorsListState }) {
  const phone = formatVendorPhone(vendor.phone)
  const storeState = presentVendorStoreState(vendor)
  const billingState = presentVendorBillingState(vendor.subscriptionStatus)
  const joined = formatVendorJoinedDate(vendor.createdAt)

  return (
    <tr className="border-b border-[var(--vc-edge)]">
      <th scope="row" className={cn(CELL, 'text-left font-normal')}>
        <Link
          to={`/admin/stores/${vendor.id}/overview`}
          state={{ vendorsList: listState }}
          className="block leading-snug font-medium text-foreground underline decoration-[var(--vc-tint-line)] underline-offset-4 transition hover:text-[var(--vc-tint-ink)] hover:decoration-[var(--vc-tint-ink)] [overflow-wrap:anywhere]"
        >
          {vendor.name}
        </Link>
        {phone ? <span className="vc-num block text-xs text-[var(--md-muted)]">{phone}</span> : null}
      </th>
      <td className={cn(CELL, '[overflow-wrap:anywhere]')}>
        {vendor.ownerName ?? <QuietDash />}
      </td>
      <td className={cn(CELL, '[overflow-wrap:anywhere]')}>
        {vendor.businessType ?? <QuietDash />}
      </td>
      <td className={cn(CELL, 'whitespace-nowrap')}>
        {storeState ? <Badge tone={storeState.tone}>{storeState.label}</Badge> : <QuietDash />}
      </td>
      <td className={cn(CELL, 'whitespace-nowrap')}>
        {billingState ? <Badge tone={billingState.tone}>{billingState.label}</Badge> : <QuietDash />}
      </td>
      <td className={cn(CELL, 'vc-num whitespace-nowrap text-[var(--md-muted)]')}>
        {joined ?? <QuietDash />}
      </td>
    </tr>
  )
}

type AppliedFilters = {
  searchKey: string
  status: string
  subscriptionStatus: string
}

const EMPTY_FILTERS: AppliedFilters = {
  searchKey: '',
  status: '',
  subscriptionStatus: '',
}

/**
 * Every vendor on the platform: a searchable, filterable 6-column directory with explicit Search
 * submission and 10/20 paging. Fields not yet returned by the Live API show a quiet dash (`—`).
 */
export function AdminVendorsPage() {
  const location = useLocation()
  // Demo only: the Live list cannot filter by store or billing state, so those controls are
  // withheld there and a remembered filter from an earlier visit is dropped.
  const stateFilters = platformVendorsService.supportsStateFilters()
  const [initial] = useState(() => {
    const remembered = readAdminVendorsListState(location.state)
    return remembered && !stateFilters
      ? { ...remembered, status: '', subscriptionStatus: '' }
      : remembered
  })
  const searchId = useId()
  const [searchDraft, setSearchDraft] = useState(initial?.searchKey ?? '')
  const [statusDraft, setStatusDraft] = useState(initial?.status ?? '')
  const [subscriptionDraft, setSubscriptionDraft] = useState(initial?.subscriptionStatus ?? '')
  const [applied, setApplied] = useState<AppliedFilters>(() => (
    initial
      ? {
          searchKey: initial.searchKey,
          status: initial.status,
          subscriptionStatus: initial.subscriptionStatus,
        }
      : EMPTY_FILTERS
  ))
  const [page, setPage] = useState(initial?.page ?? 0)
  const [pageSize, setPageSize] = useState<number>(initial?.pageSize ?? VENDOR_PAGE_SIZES[0])

  const [vendors, setVendors] = useState<PlatformPage<PlatformVendorRow> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  const hasActiveFilters = Boolean(applied.searchKey || applied.status || applied.subscriptionStatus)
  const listState = useMemo<AdminVendorsListState>(
    () => ({
      searchKey: applied.searchKey,
      status: applied.status,
      subscriptionStatus: applied.subscriptionStatus,
      page,
      pageSize,
    }),
    [applied.searchKey, applied.status, applied.subscriptionStatus, page, pageSize],
  )

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void platformVendorsService
      .list(
        {
          page,
          pageSize,
          searchKey: applied.searchKey,
          status: applied.status,
          subscriptionStatus: applied.subscriptionStatus,
        },
        { signal: controller.signal },
      )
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
  }, [page, pageSize, applied.searchKey, applied.status, applied.subscriptionStatus, reloadToken])

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setApplied({
      searchKey: searchDraft.trim(),
      status: statusDraft,
      subscriptionStatus: subscriptionDraft,
    })
    setPage(0)
  }

  const handleClearFilters = () => {
    setSearchDraft('')
    setStatusDraft('')
    setSubscriptionDraft('')
    setApplied(EMPTY_FILTERS)
    setPage(0)
  }

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])
  const totalPages = Math.max(1, vendors?.totalPages ?? 1)

  return (
    <DashboardPanel
      title="Platform vendors"
      action={loading && vendors !== null ? <Spinner label="Updating vendors" /> : null}
    >
      <form
        role="search"
        onSubmit={handleSearch}
        className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end lg:flex-nowrap"
      >
        <div className={cn(FIELD_LABEL, 'min-w-0 flex-1 md:min-w-[12rem]')}>
          <label htmlFor={searchId}>Search</label>
          <SearchField
            id={searchId}
            className="w-full"
            value={searchDraft}
            onChange={setSearchDraft}
            placeholder="Search by store, phone, or owner…"
            aria-label="Search vendors"
            minChars={1}
          />
        </div>

        {stateFilters ? (
          <>
            <label className={cn(FIELD_LABEL, 'w-full md:w-44')}>
              Store state
              <select
                className={cn(LIST_SELECT_CLASS, 'w-full font-normal')}
                value={statusDraft}
                onChange={(event) => setStatusDraft(event.target.value)}
              >
                {STORE_STATE_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className={cn(FIELD_LABEL, 'w-full md:w-48 lg:w-52')}>
              Billing state
              <select
                className={cn(LIST_SELECT_CLASS, 'w-full font-normal')}
                value={subscriptionDraft}
                onChange={(event) => setSubscriptionDraft(event.target.value)}
              >
                {BILLING_STATE_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}

        <div className="flex flex-col gap-2 md:shrink-0 md:flex-row">
          <Button type="submit" className="h-11 w-full md:w-auto">
            Search
          </Button>
          {hasActiveFilters ? (
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full bg-white md:w-auto"
              onClick={handleClearFilters}
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      </form>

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
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[44rem] border-collapse text-sm">
                    <thead className="border-b border-[var(--vc-edge)]">
                      <tr>
                        <th scope="col" className={HEAD_CELL}>Store</th>
                        <th scope="col" className={HEAD_CELL}>Owner</th>
                        <th scope="col" className={HEAD_CELL}>Type</th>
                        <th scope="col" className={HEAD_CELL}>Store state</th>
                        <th scope="col" className={HEAD_CELL}>Billing state</th>
                        <th scope="col" className={HEAD_CELL}>Joined</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vendors.items.map((vendor) => (
                        <VendorRow key={vendor.id} vendor={vendor} listState={listState} />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-[var(--md-muted)]">
                  <span className="mb-1 block font-semibold text-foreground">No vendors match</span>
                  Try another search or clear filters.
                </p>
              )}
            </div>
          </>
        )}

        <PagingFooter
          page={page}
          totalPages={totalPages}
          pageSize={pageSize}
          pageSizes={VENDOR_PAGE_SIZES}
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
