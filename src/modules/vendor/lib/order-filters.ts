import { isoDay } from '@/modules/vendor/lib/work-queue'
import type { DeliveryStatus } from '@/modules/vendor/types/dashboard'

/**
 * What the Orders screen is filtered by, and how that filter round-trips through the URL.
 *
 * Every date here is a **delivery date**. It is the only date the contract has — no order
 * read in the API carries a creation timestamp of any kind — so nothing built on this may
 * present it as a booking date, an order date or a sales date.
 *
 * All of it is pure so the page keeps only the effect: `docs/TESTING.md` says push a test
 * as far down as it goes.
 */

/** A delivery-date window. Either end may be open; both open means no range is applied. */
export type DeliveryRange = { startDate: string | null; endDate: string | null }

export type OrdersQuery = {
  mobile: string
  status: DeliveryStatus | null
  range: DeliveryRange
  page: number
  size: number
}

export const NO_RANGE: DeliveryRange = { startDate: null, endDate: null }

/** Rows-per-page options on the Orders ledger; defaults to 5. */
export const ORDER_PAGE_SIZES = [3, 5, 10] as const
export const DEFAULT_ORDER_PAGE_SIZE = 5

/**
 * The delivery statuses offered in the dropdown, in the order work moves through them.
 * New sends SCHEDULED: the server accepts one status, so legacy PENDING rows appear under
 * All statuses and have no separate option.
 */
export const ORDER_STATUS_FILTERS: DeliveryStatus[] = [
  'SCHEDULED',
  'IN_PROCESS',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
]

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * A `YYYY-MM-DD` string as a local calendar day, or `null` if it is not one.
 *
 * `new Date('2026-09-08')` parses as **UTC midnight**, which renders as the 7th anywhere
 * west of Greenwich. `delivery_date` is a zoneless calendar date, so it is built from local
 * fields instead — the same reason `isoDay` reads local fields on the way out.
 */
export function parseIsoDay(value: string | null | undefined): Date | null {
  if (!value || !ISO_DAY.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  // Rejects 2026-13-40 and friends, which `Date` would happily roll over into next year.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  return date
}

/** Today's local calendar day as a start/end range, for the fill-only Today button. */
export function todayRange(today: Date): DeliveryRange {
  const day = isoDay(today)
  return { startDate: day, endDate: day }
}

/** Normalize customer mobile search input to digits only for `mobile_no`. */
export function normalizeOrderMobile(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\D/g, '')
}

export function hasDeliveryRange(range: DeliveryRange): boolean {
  return range.startDate != null || range.endDate != null
}

export function hasActiveOrderFilters(
  query: Pick<OrdersQuery, 'mobile' | 'status' | 'range'>,
): boolean {
  return Boolean(query.mobile || query.status || hasDeliveryRange(query.range))
}

/** The reason a range cannot be applied, or `null` when it can. */
export function rangeError(range: DeliveryRange): string | null {
  const start = parseIsoDay(range.startDate)
  const end = parseIsoDay(range.endDate)
  if (start && end && range.startDate! > range.endDate!) {
    return 'The last delivery date is before the first one. Swap them to see results.'
  }
  return null
}

/**
 * The filter carried in `?status=`, or none.
 *
 * An unknown value falls back to "All statuses" rather than being sent to the server as an
 * `order_status` the enum does not contain.
 */
export function parseStatusFilter(raw: string | null): DeliveryStatus | null {
  return ORDER_STATUS_FILTERS.find((status) => status === raw) ?? null
}

export function parseOrderPageSize(raw: string | null): number {
  const parsed = Number(raw)
  return (ORDER_PAGE_SIZES as readonly number[]).includes(parsed)
    ? parsed
    : DEFAULT_ORDER_PAGE_SIZE
}

/**
 * The whole filter and paging state, read from the URL.
 *
 * All of it lives in the URL so opening an order and returning via "Back to orders" or
 * browser history restores the exact search, filters, page, and page size.
 */
export function readOrdersQuery(params: URLSearchParams): OrdersQuery {
  const page = Number(params.get('page'))
  return {
    mobile: normalizeOrderMobile(params.get('mobile')),
    status: parseStatusFilter(params.get('status')),
    range: {
      startDate: parseIsoDay(params.get('start')) ? params.get('start') : null,
      endDate: parseIsoDay(params.get('end')) ? params.get('end') : null,
    },
    page: Number.isInteger(page) && page > 0 ? page : 0,
    size: parseOrderPageSize(params.get('size')),
  }
}

/** The same state on the way back out. Defaults and unset filters are omitted from the URL. */
export function writeOrdersQuery(query: OrdersQuery): Record<string, string> {
  const params: Record<string, string> = {}
  if (query.mobile) params.mobile = query.mobile
  if (query.status) params.status = query.status
  if (query.range.startDate) params.start = query.range.startDate
  if (query.range.endDate) params.end = query.range.endDate
  if (query.page > 0) params.page = String(query.page)
  if (query.size !== DEFAULT_ORDER_PAGE_SIZE) params.size = String(query.size)
  return params
}
