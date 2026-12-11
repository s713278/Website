import { useEffect, useId, useState, type FormEvent } from 'react'
import { presentDeliveryStatus } from '@/modules/vendor/lib/order-actions'
import {
  hasActiveOrderFilters,
  normalizeOrderMobile,
  ORDER_STATUS_FILTERS,
  parseStatusFilter,
  todayRange,
  type DeliveryRange,
} from '@/modules/vendor/lib/order-filters'
import type { DeliveryStatus } from '@/modules/vendor/types/dashboard'
import { Button, Input } from '@/shared/components'
import { LIST_SELECT_CLASS } from '@/shared/lib/list-paging'
import { cn } from '@/shared/lib/utils'

const FIELD_LABEL = 'grid gap-1.5 text-sm font-semibold text-foreground'

/**
 * Explicit Search bar for the shared vendor / managed-store Orders screen.
 *
 * Every input updates local draft state only; the server query runs only when the user
 * presses Search (or submits the form). Pressing Today fills both delivery-date inputs
 * without auto-submitting so the user can combine it with a mobile number or delivery status.
 *
 * Every date field is explicitly labelled as a delivery date — the only date the API carries.
 */
export type OrderFilterBarProps = {
  mobile: string
  status: DeliveryStatus | null
  range: DeliveryRange
  /** Fixed for the life of the screen so "Today" stays stable if midnight passes. */
  today: Date
  onSearch: (next: { mobile: string; status: DeliveryStatus | null; range: DeliveryRange }) => void
  onClear: () => void
}

export function OrderFilterBar({
  mobile,
  status,
  range,
  today,
  onSearch,
  onClear,
}: OrderFilterBarProps) {
  const mobileId = useId()
  const startId = useId()
  const endId = useId()
  const statusId = useId()

  const [mobileDraft, setMobileDraft] = useState(mobile)
  const [startDateDraft, setStartDateDraft] = useState(range.startDate ?? '')
  const [endDateDraft, setEndDateDraft] = useState(range.endDate ?? '')
  const [statusDraft, setStatusDraft] = useState<string>(status ?? '')

  useEffect(() => {
    setMobileDraft(mobile)
  }, [mobile])

  useEffect(() => {
    setStartDateDraft(range.startDate ?? '')
    setEndDateDraft(range.endDate ?? '')
  }, [range.startDate, range.endDate])

  useEffect(() => {
    setStatusDraft(status ?? '')
  }, [status])

  const hasActiveFilters = hasActiveOrderFilters({ mobile, status, range })

  function handleFillToday() {
    const filled = todayRange(today)
    setStartDateDraft(filled.startDate ?? '')
    setEndDateDraft(filled.endDate ?? '')
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSearch({
      mobile: normalizeOrderMobile(mobileDraft),
      status: parseStatusFilter(statusDraft || null),
      range: {
        startDate: startDateDraft || null,
        endDate: endDateDraft || null,
      },
    })
  }

  function handleClear() {
    setMobileDraft('')
    setStartDateDraft('')
    setEndDateDraft('')
    setStatusDraft('')
    onClear()
  }

  return (
    <form
      role="search"
      aria-label="Filter orders"
      onSubmit={handleSubmit}
      className="mb-4 flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end xl:flex-nowrap"
    >
      <div className={cn(FIELD_LABEL, 'min-w-0 flex-1 md:min-w-[10rem]')}>
        <label htmlFor={mobileId}>Mobile</label>
        <Input
          id={mobileId}
          type="tel"
          inputMode="numeric"
          className="h-11 bg-white"
          value={mobileDraft}
          onChange={(event) => setMobileDraft(event.target.value)}
          placeholder="10-digit mobile"
        />
      </div>

      <div className={cn(FIELD_LABEL, 'w-full md:w-[9.75rem]')}>
        <label htmlFor={startId}>Delivery from</label>
        <Input
          id={startId}
          type="date"
          aria-label="Delivery date from"
          className="h-11 bg-white"
          value={startDateDraft}
          onChange={(event) => setStartDateDraft(event.target.value)}
        />
      </div>

      <div className={cn(FIELD_LABEL, 'w-full md:w-[9.75rem]')}>
        <label htmlFor={endId}>Delivery to</label>
        <Input
          id={endId}
          type="date"
          aria-label="Delivery date to"
          className="h-11 bg-white"
          value={endDateDraft}
          onChange={(event) => setEndDateDraft(event.target.value)}
        />
      </div>

      <Button
        type="button"
        variant="outline"
        className="h-11 w-full bg-white md:w-auto md:shrink-0"
        onClick={handleFillToday}
      >
        Today
      </Button>

      <div className={cn(FIELD_LABEL, 'w-full md:w-[10.5rem]')}>
        <label htmlFor={statusId}>Delivery status</label>
        <select
          id={statusId}
          className={cn(LIST_SELECT_CLASS, 'w-full font-normal')}
          value={statusDraft}
          onChange={(event) => setStatusDraft(event.target.value)}
        >
          <option value="">All statuses</option>
          {ORDER_STATUS_FILTERS.map((value) => (
            <option key={value} value={value}>
              {presentDeliveryStatus(value).label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-2 md:shrink-0 md:flex-row">
        <Button type="submit" className="h-11 w-full md:w-auto">
          Search
        </Button>
        {hasActiveFilters ? (
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full bg-white md:w-auto"
            onClick={handleClear}
          >
            Clear filters
          </Button>
        ) : null}
      </div>
    </form>
  )
}
