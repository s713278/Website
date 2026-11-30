/**
 * Platform vendor list (GET /v1/vendors/) → admin dashboard view models.
 *
 * The contract types this response as the generic `APIResponseObject`, so nothing about its rows
 * is documented. Rows are read in the field names of the documented vendor profile
 * (`Resp_Vendor_Profile_Success`: `vendor_id`, `business_name`, `contact_number`,
 * `vendor_status`, `approval_status`), every one of them optional; the real item shape still
 * needs a live check with a test administrator.
 */

import { mapPlatformPage, type PlatformPage } from './platform-catalog'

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

function positiveId(value: unknown): number | null {
  const id = count(value)
  return id && id > 0 ? id : null
}

function envelopeData(payload: unknown): unknown {
  return isRecord(payload) && 'data' in payload ? payload.data : payload
}

/** A vendor as the admin Vendors list shows it; a field the response did not carry is `null`. */
export type PlatformVendorRow = {
  id: number
  name: string
  phone: string | null
  vendorStatus: string | null
  approvalStatus: string | null
}

export function mapPlatformVendorRow(item: UnknownRecord): PlatformVendorRow | null {
  const id = positiveId(item.vendor_id) ?? positiveId(item.id)
  const name = text(item.business_name)
  if (id === null || name === null) return null
  return {
    id,
    name,
    phone: text(item.contact_number),
    vendorStatus: text(item.vendor_status),
    approvalStatus: text(item.approval_status),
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

/** How many vendors the platform has, or `null` when the response does not say. */
export function mapPlatformVendorTotal(payload: unknown): number | null {
  const data = envelopeData(payload)
  return isRecord(data) ? count(data.total_elements) : null
}
