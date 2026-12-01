import { ADMIN_SELECT_CLASS, PAGE_SIZES } from '@/modules/admin/lib/list-paging'
import { Button } from '@/shared/components'
import { cn } from '@/shared/lib/utils'

/**
 * A list's footer: Previous and Next, and where the list is. `page` is 0-based. Passing `onPageSize`
 * adds the rows-per-page picker the admin lists offer.
 */
export function PagingFooter({ page, totalPages, onPage, pageSize, onPageSize }: {
  page: number
  totalPages: number
  onPage: (page: number) => void
  pageSize?: number
  onPageSize?: (pageSize: number) => void
}) {
  const controls = (
    <>
      <Button
        size="sm"
        variant="outline"
        className="rounded-full bg-white max-sm:h-11"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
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
        onClick={() => onPage(page + 1)}
      >
        Next
      </Button>
    </>
  )

  if (!onPageSize) {
    return (
      <div className="mt-3.5 flex items-center justify-between border-t border-[var(--vc-edge)] pt-3.5">
        {controls}
      </div>
    )
  }

  return (
    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--vc-edge)] pt-3.5">
      <label className="flex items-center gap-2 text-sm text-[var(--md-muted)]">
        Rows per page
        <select
          className={cn(ADMIN_SELECT_CLASS, 'h-9 max-sm:h-11')}
          value={pageSize}
          onChange={(event) => onPageSize(Number(event.target.value))}
        >
          {PAGE_SIZES.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-center gap-3">{controls}</div>
    </div>
  )
}
