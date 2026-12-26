/**
 * Platform vendor list (GET /v1/vendors/) → admin dashboard view models.
 *
 * The contract types this response as the generic `APIResponseObject`. Rows are read in the
 * documented `name_only=false` item shape (`vendor_id` or `id`, `business_name`, `contact_number`,
 * `owner_name`, `business_type`, `status`, `approval_status`, `zip_codes`, `created_date`,
 * `live_at_date`, `subscription_status`), and older QA keys `create_date` / `created_at` still fill
 * the created date when `created_date` is absent.
 */

import { mapPlatformPage, type PlatformPage } from './platform-catalog'
import {
  isRecord,
  readPositiveInt,
  readText,
  unwrapEnvelopeData,
  type UnknownRecord,
} from './wire-primitives'

const text = readText
const positiveId = readPositiveInt
const envelopeData = unwrapEnvelopeData

export type PlatformVendorStoreState = 'OPEN' | 'SETTING_UP' | 'UNDER_REVIEW' | 'REJECTED' | 'SUSPENDED'

export type PlatformVendorBillingState = 'PAID' | 'TRIALLING' | 'LAPSED'

/** A vendor as the admin Vendors list shows it; a field the response did not carry is `null`. */
export type PlatformVendorRow = {
  id: number
  name: string
  phone: string | null
  ownerName: string | null
  businessType: string | null
  vendorStatus: string | null
  approvalStatus: string | null
  subscriptionStatus: string | null
  createdAt: string | null
  liveAt: string | null
  /** The pincodes the store serves, in the order the response listed them. */
  areas: string[]
}

function areas(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  return list.map(text).filter((area): area is string => area !== null)
}

function businessTypeText(value: unknown): string | null {
  return text(value) ?? (isRecord(value) ? text(value.name) : null)
}

function subscriptionStatusText(item: UnknownRecord): string | null {
  const direct = text(item.subscription_status)
  if (direct) return direct
  if (isRecord(item.subscription)) {
    return text(item.subscription.status) ?? text(item.subscription.subscription_status)
  }
  return null
}

/**
 * A store's condition from the two states the vendor list carries. Suspension and rejection take
 * precedence; an account that is not active yet is still setting up; then approval decides open
 * or under review. `null` when the response cannot decide it.
 */
export function derivePlatformVendorStoreState(
  vendor: Pick<PlatformVendorRow, 'vendorStatus' | 'approvalStatus'>,
): PlatformVendorStoreState | null {
  const status = vendor.vendorStatus?.toUpperCase() ?? null
  const approval = vendor.approvalStatus?.toUpperCase() ?? null
  if (status === 'SUSPENDED') return 'SUSPENDED'
  if (approval === 'REJECTED') return 'REJECTED'
  if (status === null) return null
  if (status !== 'ACTIVE') return 'SETTING_UP'
  if (approval === 'APPROVED' || approval === 'ACTIVE') return 'OPEN'
  return approval === null ? null : 'UNDER_REVIEW'
}

/** Classifies a raw subscription status into the glossary's three billing states, or `null`. */
export function classifyPlatformVendorBillingState(status: string | null | undefined): PlatformVendorBillingState | null {
  const key = status?.trim().toUpperCase() ?? ''
  if (!key) return null
  if (key === 'ACTIVE' || key === 'PAID') return 'PAID'
  if (key === 'TRIAL_ACTIVE' || key === 'TRIAL' || key === 'TRIALLING') return 'TRIALLING'
  if (
    key === 'LAPSED'
    || key === 'EXPIRED'
    || key === 'TRIAL_EXPIRED'
    || key === 'HALTED'
    || key === 'CANCELLED'
    || key === 'INACTIVE'
  ) {
    return 'LAPSED'
  }
  return null
}

export function mapPlatformVendorRow(item: UnknownRecord): PlatformVendorRow | null {
  const id = positiveId(item.vendor_id) ?? positiveId(item.id)
  const name = text(item.business_name)
  if (id === null || name === null) return null
  return {
    id,
    name,
    phone: text(item.contact_number),
    ownerName: text(item.owner_name),
    businessType: businessTypeText(item.business_type),
    vendorStatus: text(item.status),
    approvalStatus: text(item.approval_status),
    subscriptionStatus: subscriptionStatusText(item),
    createdAt: text(item.created_date) ?? text(item.create_date) ?? text(item.created_at),
    liveAt: text(item.live_at_date) ?? text(item.live_at),
    areas: areas(item.zip_codes),
  }
}

/** One page of vendors; a bare list (no paging fields) reads as a single page. */
export function mapPlatformVendorPage(
  payload: unknown,
  requested: { page: number; pageSize: number },
): PlatformPage<PlatformVendorRow> {
  const data = envelopeData(payload)
  return mapPlatformPage(Array.isArray(data) ? { result: data } : data, mapPlatformVendorRow, requested)
}
