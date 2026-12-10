import { useCallback, useEffect, useId, useState, type FormEvent } from 'react'
import { MessageCircle, Phone } from 'lucide-react'
import { useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { callLink, formatMobile, whatsAppLink } from '@/modules/vendor/lib/customer-contact'
import {
  getErrorMessage,
  vendorCustomersService,
  type VendorCustomerPage,
  type VendorCustomerRow,
} from '@/shared/api'
import { Button, LoadError, SearchField, Spinner } from '@/shared/components'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { PagingFooter } from '@/shared/components/PagingFooter'
import { RowSkeleton } from '@/shared/components/RowSkeleton'
import { cn } from '@/shared/lib/utils'

const CUSTOMER_PAGE_SIZES = [5, 20] as const
const DEFAULT_CUSTOMER_PAGE_SIZE = 20

const FIELD_LABEL = 'grid gap-1.5 text-sm font-semibold text-foreground'
const HEAD_CELL =
  'px-2.5 pb-2 text-left text-xs font-bold tracking-wide text-[var(--md-muted)] uppercase first:pl-0'
const CELL = 'px-2.5 py-3 align-top first:pl-0'

function QuietDash() {
  return <span className="text-[var(--md-muted)]">—</span>
}

function CustomerRow({ customer }: { customer: VendorCustomerRow }) {
  const readable = formatMobile(customer.mobile)
  const call = callLink(customer.mobile)
  const whatsApp = whatsAppLink(customer.mobile)

  return (
    <tr className="border-b border-[var(--vc-edge)]">
      <th scope="row" className={cn(CELL, 'text-left font-medium text-foreground [overflow-wrap:anywhere]')}>
        {customer.name ?? <QuietDash />}
      </th>
      <td className={CELL}>
        {readable || call || whatsApp ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {readable ? (
              <span className="vc-num whitespace-nowrap text-foreground">{readable}</span>
            ) : null}
            {call || whatsApp ? (
              <div className="flex flex-wrap items-center gap-3">
                {call ? (
                  <a
                    href={call}
                    className="inline-flex items-center gap-1 text-sm font-medium text-[var(--md-green-700)] hover:underline"
                  >
                    <Phone className="size-4" aria-hidden />
                    Call
                  </a>
                ) : null}
                {whatsApp ? (
                  <a
                    href={whatsApp}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-sm font-medium text-[var(--md-green-700)] hover:underline"
                  >
                    <MessageCircle className="size-4" aria-hidden />
                    WhatsApp
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <QuietDash />
        )}
      </td>
    </tr>
  )
}

/**
 * Shared store customer directory for both vendors (`/vendor/customers`) and managed stores
 * (`/admin/stores/:vendorId/customers`). Explicit mobile-number Search with 5/20 paging.
 */
export function VendorCustomersPage() {
  const { vendorId } = useVendorAccount()
  const searchId = useId()

  const [mobileDraft, setMobileDraft] = useState('')
  const [appliedMobile, setAppliedMobile] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(DEFAULT_CUSTOMER_PAGE_SIZE)

  const [customers, setCustomers] = useState<VendorCustomerPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    setMobileDraft('')
    setAppliedMobile('')
    setPage(0)
    setCustomers(null)
  }, [vendorId])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setError('')

    void vendorCustomersService
      .list(
        vendorId,
        { page, pageSize, mobile: appliedMobile },
        { signal: controller.signal },
      )
      .then((read) => {
        if (!cancelled) setCustomers(read)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load customers'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [vendorId, page, pageSize, appliedMobile, reloadToken])

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAppliedMobile(mobileDraft.replace(/\D/g, ''))
    setPage(0)
  }

  function handleClear() {
    setMobileDraft('')
    setAppliedMobile('')
    setPage(0)
  }

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])
  const totalPages = Math.max(1, customers?.totalPages ?? 1)
  const hasSearch = Boolean(appliedMobile)

  return (
    <DashboardPanel
      title="Customers"
      action={loading && customers !== null ? <Spinner label="Updating customers" /> : null}
    >
      <form
        role="search"
        aria-label="Search customers"
        onSubmit={handleSearch}
        className="flex flex-col gap-3 md:flex-row md:items-end"
      >
        <div className={cn(FIELD_LABEL, 'min-w-0 flex-1')}>
          <label htmlFor={searchId}>Mobile</label>
          <SearchField
            id={searchId}
            className="w-full"
            value={mobileDraft}
            onChange={setMobileDraft}
            placeholder="Search by mobile number…"
            aria-label="Search by mobile number"
            minChars={1}
          />
        </div>

        <div className="flex flex-col gap-2 md:shrink-0 md:flex-row">
          <Button type="submit" className="h-11 w-full md:w-auto">
            Search
          </Button>
          {hasSearch ? (
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full bg-white md:w-auto"
              onClick={handleClear}
            >
              Clear
            </Button>
          ) : null}
        </div>
      </form>

      <div className="mt-3.5">
        {customers === null ? (
          error ? (
            <LoadError message={error} onRetry={reload} />
          ) : (
            <RowSkeleton
              label="Loading customers"
              rowClassName="h-[4.25rem] rounded-xl"
              className="gap-2.5"
            />
          )
        ) : (
          <>
            {error ? <LoadError message={error} onRetry={reload} className="mb-4" /> : null}
            <div
              aria-busy={loading || undefined}
              className={cn(
                'transition-opacity motion-reduce:transition-none',
                loading && 'opacity-60',
              )}
            >
              {customers.items.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead className="border-b border-[var(--vc-edge)]">
                      <tr>
                        <th scope="col" className={HEAD_CELL}>Customer</th>
                        <th scope="col" className={HEAD_CELL}>Mobile</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customers.items.map((customer) => (
                        <CustomerRow key={customer.id} customer={customer} />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-[var(--md-muted)]">
                  <span className="mb-1 block font-semibold text-foreground">
                    {hasSearch ? 'No customers match' : 'No customers yet.'}
                  </span>
                  {hasSearch
                    ? 'Try another mobile number or clear the search.'
                    : 'Customers who order from this store will appear here.'}
                </p>
              )}
            </div>
          </>
        )}

        {customers !== null ? (
          <PagingFooter
            page={page}
            totalPages={totalPages}
            pageSize={pageSize}
            pageSizes={CUSTOMER_PAGE_SIZES}
            onPage={setPage}
            onPageSize={(size) => {
              setPageSize(size)
              setPage(0)
            }}
          />
        ) : null}
      </div>
    </DashboardPanel>
  )
}
