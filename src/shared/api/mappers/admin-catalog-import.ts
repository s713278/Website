import { ApiError } from '@mithra/api-client'
import {
  isRecord,
  readNonNegativeInt,
  readPositiveInt,
  readText,
  unwrapEnvelopeData,
} from './wire-primitives'

const LIVE_MOBILE_PATTERN = /^[6-9]\d{9}$/
const DEMO_MOBILE_PATTERN = /^(?:[6-9]\d{9}|555\d{7})$/

export type AdminCatalogImportVendor = {
  id: number
  name: string
  phone: string
}

export type AdminCatalogImportStatus = 'SUCCESS' | 'PARTIAL' | 'FAILED'

export type AdminCatalogImportRowError = {
  row: number
  field: string
  value: string
  message: string
}

export type AdminCatalogImportDetail = {
  type: string
  name: string
  action: string
  id: number | null
  message: string
}

export type AdminCatalogImportResult = {
  vendorId: number | null
  vendorName: string
  status: AdminCatalogImportStatus
  message: string
  summary: string
  categoriesCreated: number
  categoriesExisting: number
  productsCreated: number
  productsExisting: number
  skusCreated: number
  skusExisting: number
  priceEntriesCreated: number
  subscriptionPlanEntriesCreated: number
  rowsFailed: number
  errors: AdminCatalogImportRowError[]
  skuCountByProduct: Record<string, number>
  details: AdminCatalogImportDetail[]
}

export type AdminCatalogImportOutcome = {
  result: AdminCatalogImportResult
  raw: unknown
}

/** Strips non-digits, removes a leading `91` country code from 12-digit inputs, and caps at 10 digits. */
export function normalizeVendorMobileInput(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  const withoutCountryCode = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits
  return withoutCountryCode.slice(0, 10)
}

/** Validates a 10-digit vendor mobile number. Demo mode also accepts `555`-prefixed fixture numbers. */
export function isValidCatalogImportMobile(mobile: string, options: { demo?: boolean } = {}): boolean {
  const pattern = options.demo ? DEMO_MOBILE_PATTERN : LIVE_MOBILE_PATTERN
  return pattern.test(mobile)
}

/** Maps a `GET /v1/vendors/{vendor_id}` response into the catalog-import vendor summary. */
export function mapAdminCatalogImportVendor(payload: unknown): AdminCatalogImportVendor | null {
  const data = unwrapEnvelopeData(payload)
  if (!isRecord(data)) return null
  const id = readPositiveInt(data.vendor_id ?? data.id)
  if (!id) return null
  return {
    id,
    name: readText(data.business_name) ?? '',
    phone: readText(data.contact_number) ?? '',
  }
}

function normalizeStatus(
  value: unknown,
  fallback: AdminCatalogImportStatus,
): AdminCatalogImportStatus {
  const text = readText(value)?.toUpperCase()
  if (text === 'SUCCESS' || text === 'PARTIAL' || text === 'FAILED') return text
  return fallback
}

function mapErrors(value: unknown): AdminCatalogImportRowError[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((entry) => ({
    row: readNonNegativeInt(entry.row) ?? 0,
    field: readText(entry.field) ?? '',
    value: typeof entry.value === 'string' ? entry.value : (readText(entry.value) ?? ''),
    message: readText(entry.message) ?? '',
  }))
}

function mapDetails(value: unknown): AdminCatalogImportDetail[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((entry) => ({
    type: readText(entry.type) ?? '',
    name: readText(entry.name) ?? '',
    action: readText(entry.action) ?? '',
    id: readPositiveInt(entry.id),
    message: readText(entry.message) ?? '',
  }))
}

function mapSkuCountByProduct(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {}
  const counts: Record<string, number> = {}
  for (const [product, count] of Object.entries(value)) {
    const parsed = readNonNegativeInt(count)
    if (parsed !== null) counts[product] = parsed
  }
  return counts
}

function isImportShaped(record: Record<string, unknown>): boolean {
  const status = readText(record.status)?.toUpperCase()
  return (
    status === 'SUCCESS'
    || status === 'PARTIAL'
    || status === 'FAILED'
    || Array.isArray(record.errors)
    || readText(record.summary) !== null
    || readNonNegativeInt(record.rows_failed) !== null
  )
}

function mapImportRecord(
  data: Record<string, unknown>,
  raw: unknown,
  fallback: { vendorId?: number; vendorName?: string; status?: AdminCatalogImportStatus } = {},
): AdminCatalogImportOutcome {
  const rowsFailed = readNonNegativeInt(data.rows_failed) ?? 0
  const defaultStatus = fallback.status ?? (rowsFailed > 0 ? 'PARTIAL' : 'SUCCESS')
  return {
    raw,
    result: {
      vendorId: readPositiveInt(data.vendor_id) ?? fallback.vendorId ?? null,
      vendorName: readText(data.vendor_name) ?? fallback.vendorName ?? '',
      status: normalizeStatus(data.status, defaultStatus),
      message: readText(data.message) ?? '',
      summary: readText(data.summary) ?? '',
      categoriesCreated: readNonNegativeInt(data.categories_created) ?? 0,
      categoriesExisting: readNonNegativeInt(data.categories_existing) ?? 0,
      productsCreated: readNonNegativeInt(data.products_created) ?? 0,
      productsExisting: readNonNegativeInt(data.products_existing) ?? 0,
      skusCreated: readNonNegativeInt(data.total_skus_created) ?? 0,
      skusExisting: readNonNegativeInt(data.skus_existing) ?? 0,
      priceEntriesCreated: readNonNegativeInt(data.price_entries_created) ?? 0,
      subscriptionPlanEntriesCreated: readNonNegativeInt(data.subscription_plan_entries_created) ?? 0,
      rowsFailed,
      errors: mapErrors(data.errors),
      skuCountByProduct: mapSkuCountByProduct(data.sku_count_by_product),
      details: mapDetails(data.details),
    },
  }
}

/** Maps a wrapped (`{ success/status, data }`) or bare `VendorBulkImportResponse`, preserving `raw`. */
export function mapAdminCatalogImportOutcome(
  payload: unknown,
  fallback?: { vendorId?: number; vendorName?: string },
): AdminCatalogImportOutcome | null {
  const data = unwrapEnvelopeData(payload)
  if (!isRecord(data)) return null
  return mapImportRecord(data, payload, fallback)
}

/** Extracts a structured HTTP 400 import response body as a `FAILED` outcome, or returns `null`. */
export function extractStructuredCatalogImportError(
  error: unknown,
): AdminCatalogImportOutcome | null {
  if (!(error instanceof ApiError) || error.status !== 400) return null
  const data = unwrapEnvelopeData(error.body)
  if (!isRecord(data) || !isImportShaped(data)) return null
  return mapImportRecord(data, error.body, { status: 'FAILED' })
}
