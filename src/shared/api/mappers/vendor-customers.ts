/**
 * Vendor customers list (GET /v1/vendors/{vendor_id}/customers) → dashboard view models.
 *
 * OpenAPI types the response as the generic `APIResponseObject`, so both row fields and paging
 * metadata are read tolerantly without inventing missing data.
 */

import type { PlatformPage } from './platform-catalog'

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function count(value: unknown): number | null {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

function positiveInt(value: unknown): number | null {
  const parsed = count(value)
  return parsed && parsed > 0 ? parsed : null
}

function envelopeData(payload: unknown): unknown {
  return isRecord(payload) && 'data' in payload ? payload.data : payload
}

function joinName(first: unknown, last: unknown): string | null {
  const parts = [text(first), text(last)].filter((part): part is string => part !== null)
  return parts.length ? parts.join(' ') : null
}

function readMobile(item: UnknownRecord): string | null {
  const raw =
    text(item.mobile_number) ??
    text(item.mobileNumber) ??
    text(item.mobile_no) ??
    text(item.mobileNo) ??
    text(item.mobile) ??
    text(item.phone_number) ??
    text(item.phoneNumber) ??
    text(item.phone) ??
    text(item.contact_number)
  if (!raw) return null

  const countryCode = text(item.country_code) ?? text(item.countryCode)
  const ccDigits = countryCode?.replace(/\D/g, '') ?? ''
  const digits = raw.replace(/\D/g, '')
  if (ccDigits && ccDigits !== '91' && digits.length === 10 && !raw.startsWith('+')) {
    return `+${ccDigits}${digits}`
  }
  return raw
}

/** One store customer row in the shared Customers table. */
export type VendorCustomerRow = {
  id: string
  name: string | null
  mobile: string | null
}

/** One page of store customers; `page` is zero-based. */
export type VendorCustomerPage = PlatformPage<VendorCustomerRow>

export function mapVendorCustomerRow(item: UnknownRecord): VendorCustomerRow | null {
  const name =
    text(item.full_name) ??
    text(item.fullName) ??
    text(item.customer_name) ??
    text(item.customerName) ??
    text(item.name) ??
    joinName(item.first_name ?? item.firstName, item.last_name ?? item.lastName)
  const mobile = readMobile(item)
  const id =
    text(item.customer_id) ??
    text(item.customerId) ??
    text(item.user_id) ??
    text(item.userId) ??
    text(item.id) ??
    mobile
  if (id === null || (name === null && mobile === null)) return null
  return { id, name, mobile }
}

/** One page of store customers; tolerates `result`, `content`, `customers`, or a bare list. */
export function mapVendorCustomerPage(
  payload: unknown,
  requested: { page: number; pageSize: number },
): VendorCustomerPage {
  const data = envelopeData(payload)
  const record = isRecord(data) ? data : {}
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(record.result)
      ? record.result
      : Array.isArray(record.content)
        ? record.content
        : Array.isArray(record.customers)
          ? record.customers
          : []

  const items = rows.flatMap((row) => {
    const mapped = isRecord(row) ? mapVendorCustomerRow(row) : null
    return mapped === null ? [] : [mapped]
  })

  const pageSize = positiveInt(record.page_size) ?? positiveInt(record.size) ?? requested.pageSize
  const totalElements = count(record.total_elements) ?? count(record.totalElements) ?? items.length
  const totalPages =
    count(record.total_pages) ??
    count(record.totalPages) ??
    Math.max(1, Math.ceil(totalElements / pageSize))

  return {
    items,
    page: count(record.page_number) ?? count(record.page) ?? requested.page,
    pageSize,
    totalElements,
    totalPages: Math.max(1, totalPages),
  }
}
