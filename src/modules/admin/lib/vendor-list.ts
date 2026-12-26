import { classifyPlatformVendorBillingState } from '@/shared/api'
import { formatIndianPhone } from '@/shared/lib/phone'

export type VendorBadgeTone = 'neutral' | 'success' | 'warning' | 'danger'

export type VendorBadgePresentation = {
  label: string
  tone: VendorBadgeTone
}

export const VENDOR_PAGE_SIZES = [10, 20] as const

export type AdminVendorsListState = {
  searchKey: string
  status: string
  subscriptionStatus: string
  page: number
  pageSize: number
}

export type AdminCatalogVendorState = {
  id: number
  name: string
  mobile: string | null
}

/**
 * Extracts a validated `catalogVendor` prefill snapshot from React Router location state.
 * Returns `null` when arriving via direct link, cold reload, or malformed state.
 */
export function readAdminCatalogVendorState(state: unknown): AdminCatalogVendorState | null {
  if (!state || typeof state !== 'object' || !('catalogVendor' in state)) return null
  const raw = (state as { catalogVendor?: unknown }).catalogVendor
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  if (typeof record.id !== 'number' || !Number.isSafeInteger(record.id) || record.id <= 0) {
    return null
  }
  return {
    id: record.id,
    name: typeof record.name === 'string' ? record.name : '',
    mobile: typeof record.mobile === 'string' ? record.mobile : null,
  }
}

/**
 * Extracts a validated `/admin/vendors` filter/paging snapshot from React Router location state.
 * Returns `null` when arriving via direct link, cold reload, or malformed state.
 */
export function readAdminVendorsListState(state: unknown): AdminVendorsListState | null {
  if (!state || typeof state !== 'object' || !('vendorsList' in state)) return null
  const raw = (state as { vendorsList?: unknown }).vendorsList
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const searchKey = typeof record.searchKey === 'string' ? record.searchKey : ''
  const status = typeof record.status === 'string' ? record.status : ''
  const subscriptionStatus = typeof record.subscriptionStatus === 'string' ? record.subscriptionStatus : ''
  const page = typeof record.page === 'number' && Number.isSafeInteger(record.page) && record.page >= 0
    ? record.page
    : 0
  const pageSize = typeof record.pageSize === 'number'
    && (VENDOR_PAGE_SIZES as readonly number[]).includes(record.pageSize)
    ? record.pageSize
    : VENDOR_PAGE_SIZES[0]
  return { searchKey, status, subscriptionStatus, page, pageSize }
}

/** Values match `GET /v1/vendors/` `status` (ACTIVE, INACTIVE, SUSPENDED). */
export const STORE_STATE_FILTER_OPTIONS = [
  { value: '', label: 'All store status' },
  { value: 'ACTIVE', label: 'Open' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'SUSPENDED', label: 'Suspended' },
] as const

/** Values match `GET /v1/vendors/` `subscription_status`. */
export const BILLING_STATE_FILTER_OPTIONS = [
  { value: '', label: 'All subscription status' },
  { value: 'ACTIVE', label: 'Paid' },
  { value: 'TRIAL_ACTIVE', label: 'Trialling' },
  { value: 'PAYMENT_PENDING', label: 'Confirming' },
  { value: 'PAST_DUE', label: 'Retrying' },
  { value: 'TRIAL_EXPIRED', label: 'Trial expired' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'HALTED', label: 'Halted' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'NONE', label: 'None' },
] as const

const ACCOUNT_STATUS_PRESENTATION: Record<string, VendorBadgePresentation> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  INACTIVE: { label: 'Inactive', tone: 'neutral' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
}

const APPROVAL_STATUS_PRESENTATION: Record<string, VendorBadgePresentation> = {
  APPROVED: { label: 'Approved', tone: 'success' },
  PENDING: { label: 'Pending', tone: 'warning' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
}

const UTC_DATE_FORMAT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const IST_DATE_FORMAT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const DMY_PATTERN = /^(\d{2})-(\d{2})-(\d{4})$/
const YMD_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const NAIVE_ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/

export function formatVendorPhone(raw: string | null): string | null {
  return formatIndianPhone(raw, { withCountryCode: true })
}

function validCalendarUtc(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null
  }
  return date
}

export function formatVendorJoinedDate(value: string | null): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null

  const dmy = DMY_PATTERN.exec(trimmed)
  if (dmy) {
    const date = validCalendarUtc(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]))
    if (date) return UTC_DATE_FORMAT.format(date)
  }

  const ymd = YMD_PATTERN.exec(trimmed)
  if (ymd) {
    const date = validCalendarUtc(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]))
    if (date) return UTC_DATE_FORMAT.format(date)
  }

  // Backend timestamps such as 2026-12-10T21:57:40.167855 carry no zone. Keep that
  // calendar day; parsing them as local/UTC and then formatting in IST can move the date.
  const naiveIso = NAIVE_ISO_PATTERN.exec(trimmed)
  if (naiveIso) {
    const date = validCalendarUtc(Number(naiveIso[1]), Number(naiveIso[2]), Number(naiveIso[3]))
    if (date) return UTC_DATE_FORMAT.format(date)
  }

  const parsed = Date.parse(trimmed)
  if (Number.isFinite(parsed)) {
    return IST_DATE_FORMAT.format(new Date(parsed))
  }

  return trimmed
}

function presentListedStatus(
  value: string | null,
  known: Record<string, VendorBadgePresentation>,
): VendorBadgePresentation | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  return known[trimmed.toUpperCase()] ?? { label: trimmed, tone: 'neutral' }
}

export function presentVendorAccountStatus(status: string | null): VendorBadgePresentation | null {
  return presentListedStatus(status, ACCOUNT_STATUS_PRESENTATION)
}

export function presentVendorApprovalStatus(status: string | null): VendorBadgePresentation | null {
  return presentListedStatus(status, APPROVAL_STATUS_PRESENTATION)
}

export function presentVendorBillingState(status: string | null): VendorBadgePresentation | null {
  const trimmed = status?.trim()
  if (!trimmed) return null
  const upper = trimmed.toUpperCase()
  if (upper === 'PAST_DUE') return { label: 'Retrying', tone: 'warning' }
  if (upper === 'PAYMENT_PENDING') return { label: 'Confirming', tone: 'warning' }
  const bucket = classifyPlatformVendorBillingState(trimmed)
  if (bucket === 'PAID') return { label: 'Paid', tone: 'success' }
  if (bucket === 'TRIALLING') return { label: 'Trialling', tone: 'neutral' }
  if (bucket === 'LAPSED') return { label: 'Lapsed', tone: 'danger' }
  return { label: trimmed, tone: 'neutral' }
}
