import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  BILLING_STATE_FILTER_OPTIONS,
  formatVendorJoinedDate,
  formatVendorPhone,
  presentVendorAccountStatus,
  presentVendorApprovalStatus,
  presentVendorBillingState,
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

/** One vendor row in the platform directory. */
function VendorRow({ vendor, listState }: { vendor: PlatformVendorRow; listState: AdminVendorsListState }) {
  const phone = formatVendorPhone(vendor.phone)
  const accountStatus = presentVendorAccountStatus(vendor.vendorStatus)
  const approvalStatus = presentVendorApprovalStatus(vendor.approvalStatus)
  const billingState = presentVendorBillingState(vendor.subscriptionStatus)
  const created = formatVendorJoinedDate(vendor.createdAt)
  const liveAt = formatVendorJoinedDate(vendor.liveAt)

  return (
    <tr className="border-b border-[var(--vc-edge)]">
      <th scope="row" className={cn(CELL, 'text-left font-normal')}>
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="vc-num shrink-0 text-xs text-[var(--md-muted)]">{vendor.id}</span>
          <Link
            to={`/admin/stores/${vendor.id}/overview`}
            state={{ vendorsList: listState }}
            className="leading-snug font-medium text-foreground underline decoration-[var(--vc-tint-line)] underline-offset-4 transition hover:text-[var(--vc-tint-ink)] hover:decoration-[var(--vc-tint-ink)] [overflow-wrap:anywhere]"
          >
            {vendor.name}
          </Link>
        </span>
      </th>
      <td className={cn(CELL, 'whitespace-nowrap')}>
        {accountStatus ? <Badge tone={accountStatus.tone}>{accountStatus.label}</Badge> : <QuietDash />}
      </td>
      <td className={cn(CELL, 'whitespace-nowrap')}>
        {approvalStatus ? <Badge tone={approvalStatus.tone}>{approvalStatus.label}</Badge> : <QuietDash />}
      </td>
      <td className={cn(CELL, 'vc-num whitespace-nowrap text-[var(--md-muted)]')}>
        {created ?? <QuietDash />}
      </td>
      <td className={cn(CELL, 'vc-num whitespace-nowrap text-[var(--md-muted)]')}>
        {liveAt ?? <QuietDash />}
      </td>
      <td className={cn(CELL, 'whitespace-nowrap')}>
        {billingState ? <Badge tone={billingState.tone}>{billingState.label}</Badge> : <QuietDash />}
      </td>
      <td className={cn(CELL, 'vc-num whitespace-nowrap')}>
        {phone ?? <QuietDash />}
      </td>
      <td className={cn(CELL, 'w-px whitespace-nowrap text-right')}>
        <Button asChild variant="outline" size="sm" className="bg-white">
          <Link
            to={`/admin/vendors/catalog/${vendor.id}`}
            state={{
              vendorsList: listState,
              catalogVendor: { id: vendor.id, name: vendor.name, mobile: vendor.phone },
            }}
          >
            Catalog
          </Link>
        </Button>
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
 * Every vendor on the platform: a searchable, filterable directory with explicit Search
 * submission and 10/20 paging. Fields not yet returned by the Live API show a quiet dash (`—`).
 */
export function AdminVendorsPage() {
  const location = useLocation()
  const [initial] = useState(() => readAdminVendorsListState(location.state))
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
      action={(
        <div className="flex flex-wrap items-center gap-2.5">
          {loading && vendors !== null ? <Spinner label="Updating vendors" /> : null}
          <Button asChild variant="outline" size="sm" className="bg-white">
            <Link to="/admin/vendors/catalog" state={{ vendorsList: listState }}>
              Import catalog
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link to="/admin/vendors/new" state={{ vendorsList: listState }}>
              Add vendor
            </Link>
          </Button>
        </div>
      )}
    >
      <form
        role="search"
        onSubmit={handleSearch}
        className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end"
      >
        <div className={cn(FIELD_LABEL, 'min-w-0 flex-1 md:min-w-[12rem]')}>
          <label htmlFor={searchId}>Search</label>
          <SearchField
            id={searchId}
            className="w-full min-w-0"
            value={searchDraft}
            onChange={setSearchDraft}
            placeholder="Search by store name…"
            aria-label="Search vendors"
            minChars={1}
          />
        </div>

        <label className={cn(FIELD_LABEL, 'w-full md:w-48')}>
          Store status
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

        <label className={cn(FIELD_LABEL, 'w-full md:w-56')}>
          Subscription status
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
                  <table className="w-full min-w-[56rem] border-collapse text-sm">
                    <thead className="border-b border-[var(--vc-edge)]">
                      <tr>
                        <th scope="col" className={HEAD_CELL}>Store</th>
                        <th scope="col" className={HEAD_CELL}>Status</th>
                        <th scope="col" className={HEAD_CELL}>Approval</th>
                        <th scope="col" className={HEAD_CELL}>Created</th>
                        <th scope="col" className={HEAD_CELL}>Live at</th>
                        <th scope="col" className={HEAD_CELL}>Subscription status</th>
                        <th scope="col" className={HEAD_CELL}>Contact</th>
                        <th scope="col" className={cn(HEAD_CELL, 'w-px text-right whitespace-nowrap')}>Actions</th>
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
