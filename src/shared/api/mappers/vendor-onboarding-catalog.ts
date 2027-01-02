import { isRecord, type UnknownRecord } from './wire-primitives'
import { mapSkuMeasurement } from './sku-measurement'
import {
  InvalidVendorContextError,
  lenientInteger,
  lenientNumber,
  lenientString,
  optionalInteger,
} from './vendor-onboarding-shared'

/* -------------------------------------------------------------------------
 * Vendor-scoped resources
 *
 * The backend keeps two separate ID spaces and every onboarding write depends on
 * using the right one. Verified against the live API:
 *
 *   GET /v1/vendors/{id}/categories -> { id: <vendor cat>, ref_id: <platform cat> }
 *   GET /v1/vendors/{id}/products   -> { id: <vendor product>, ref_id: <platform product> }
 *
 * `ref_id` always points back at the platform catalog. SKUs are keyed by the
 * vendor product ID (`vendor_product_id`), never the platform one.
 * ---------------------------------------------------------------------- */

export type VendorCategoryRef = {
  vendorCategoryId: number
  platformCategoryId: number
  name: string
  icon?: string | null
  imageUrl: string | null
}

export type VendorProductRef = {
  vendorProductId: number
  platformProductId: number
  platformCategoryId: number
  name: string
  icon?: string | null
  imageUrl?: string | null
  measurementId: number | null
}

export type VendorSkuRef = {
  vendorProductId: number
  skuId: number
  priceId: number | null
  /** Server-side name; it appends the size, e.g. "Cow Milk 1L-1 L". */
  name: string
  size: string
  /** Product-derived name, without any size suffix. */
  displayName: string
  description: string
  isActive: boolean
  listPrice: number | null
  salePrice: number | null
  /** Numeric quantity from the API, or parsed from a legacy size label. */
  quantity: number | null
  unit: string
}

/**
 * A measurement type code such as `WEIGHT`. The backend owns the list, so this is open: a type
 * the platform adds is offered without a frontend change.
 */
export type SkuMeasurementType = string

function measurementTypeOf(value: unknown): SkuMeasurementType | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** One platform measurement: its id, type, the units it is priced in, and quantity suggestions. */
export type MeasurementCatalogEntry = {
  id: number
  type: SkuMeasurementType
  units: string[]
  unitOptions: number[]
}

export type MeasurementCatalog = MeasurementCatalogEntry[]

function mapMeasurementRow(value: unknown): MeasurementCatalogEntry | null {
  if (!isRecord(value)) return null
  const id = optionalInteger(value.id)
  const type = measurementTypeOf(value.measurement_type ?? value.type)
  if (id == null || type == null) return null
  const units =
    typeof value.unit === 'string'
      ? value.unit.split(',').map((unit) => unit.trim()).filter((unit) => unit.length > 0)
      : []
  if (!Array.isArray(value.unit_options)) {
    // A list row has no options yet. A unit that only repeats the type (`SIZE`) stands in for
    // them, so it is not offered as a unit unless the detail read confirms there are none.
    return { id, type, units: units.filter((unit) => unit !== type), unitOptions: [] }
  }
  // Text options (S, M, L) are the units a size is sold in, not quantity suggestions.
  const names = value.unit_options.flatMap((option) =>
    typeof option === 'string' && option.trim() ? [option.trim()] : [])
  if (names.length) return { id, type, units: [...new Set(names)], unitOptions: [] }
  const unitOptions = value.unit_options.filter(
    (option): option is number => typeof option === 'number' && Number.isFinite(option),
  )
  return { id, type, units, unitOptions }
}

/**
 * Maps `GET /v1/measurements/`. The operation is typed as a bare `APIResponseObject`, so this
 * reads the shape verified live on 2026-08-28 defensively: `id`, a measurement type code, a
 * comma-separated `unit`, and optional `unit_options` (quantities, or unit names). Identifiers are not
 * contiguous and are never assumed. Any type the platform sends is kept; only an entry missing
 * an id or a type is dropped.
 */
export function mapMeasurementCatalog(payload: unknown): MeasurementCatalog {
  if (!isRecord(payload)) return []
  const data = payload.data
  const rows = Array.isArray(data)
    ? data
    : isRecord(data) && Array.isArray(data.result)
      ? data.result
      : []
  const catalog: MeasurementCatalog = []
  for (const row of rows) {
    const entry = mapMeasurementRow(row)
    if (entry) catalog.push(entry)
  }
  return catalog
}

/**
 * Enrich list rows with `GET /v1/measurements/{id}` payloads.
 *
 * The deployed list omits `unit_options` even though its OpenAPI description says it includes
 * them. Detail reads are therefore required before Step 6 can offer quantity suggestions.
 */
export function mergeMeasurementCatalogDetails(
  catalog: MeasurementCatalog,
  detailPayloads: unknown[],
): MeasurementCatalog {
  const detailsById = new Map<number, MeasurementCatalogEntry>()
  for (const payload of detailPayloads) {
    if (!isRecord(payload)) continue
    const detail = mapMeasurementRow(payload.data)
    if (detail) detailsById.set(detail.id, detail)
  }
  return catalog.map((entry) => detailsById.get(entry.id) ?? entry)
}

/** Accepts `data: []` and `data: { result: [] }`; both occur on vendor resources. */
function vendorList(payload: unknown): UnknownRecord[] {
  if (!isRecord(payload)) throw new InvalidVendorContextError()
  const data = payload.data
  if (Array.isArray(data)) return data.filter(isRecord)
  if (isRecord(data) && Array.isArray(data.result)) return data.result.filter(isRecord)
  throw new InvalidVendorContextError()
}

function requiredId(value: unknown): number {
  const id = lenientInteger(value)
  if (id == null || id <= 0) throw new InvalidVendorContextError()
  return id
}

export function mapVendorCategories(payload: unknown): VendorCategoryRef[] {
  return vendorList(payload).map((item) => ({
    vendorCategoryId: requiredId(item.id),
    platformCategoryId: requiredId(item.ref_id),
    name: lenientString(item.name) ?? '',
    icon: lenientString(item.icon),
    imageUrl: lenientString(item.image_path),
  }))
}

export function mapVendorProducts(payload: unknown): VendorProductRef[] {
  return vendorList(payload).map((item) => ({
    vendorProductId: requiredId(item.id),
    platformProductId: requiredId(item.ref_id),
    platformCategoryId: requiredId(item.category_id),
    name: lenientString(item.name) ?? '',
    icon: lenientString(item.icon),
    imageUrl: lenientString(item.image_path),
    measurementId: lenientInteger(item.measurement_id),
  }))
}

/**
 * Some reads append the size to the product-derived name. Strip only an exact suffix.
 */
function stripSizeSuffix(name: string, size: string): string {
  const suffix = `-${size}`
  return size && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name
}

export function mapVendorSkus(payload: unknown): VendorSkuRef[] {
  return vendorList(payload).map((item) => {
    const name = lenientString(item.sku_name) ?? ''
    const { quantity, unit, size } = mapSkuMeasurement(item)
    return {
      vendorProductId: requiredId(item.vendor_product_id),
      skuId: requiredId(item.sku_id),
      priceId: lenientInteger(item.price_id),
      name,
      size,
      displayName: stripSizeSuffix(name, size),
      description: lenientString(item.description) ?? '',
      // Absent means active: the write path only ever creates active SKUs.
      isActive: item.is_active !== false,
      listPrice: lenientNumber(item.list_price),
      salePrice: lenientNumber(item.sale_price),
      quantity,
      unit,
    }
  })
}

/**
 * One size read by id — `GET /v1/vendors/{vendor_id}/skus/{sku_id}`, whose `product_id` is
 * the vendor product id — with its optional price record from `GET /v1/sku/price/{sku_id}`.
 * The SKU list omits switched-off sizes; this read still returns them. See docs/API_GAPS.md.
 */
export function mapVendorSkuDetail(skuPayload: unknown, pricePayload: unknown): VendorSkuRef {
  const item = isRecord(skuPayload) && isRecord(skuPayload.data) ? skuPayload.data : null
  if (!item) throw new InvalidVendorContextError()
  const price = isRecord(pricePayload) && isRecord(pricePayload.data) ? pricePayload.data : {}
  const name = lenientString(item.name) ?? ''
  const { quantity, unit, size } = mapSkuMeasurement(item)
  return {
    vendorProductId: requiredId(item.product_id),
    skuId: requiredId(item.sku_id),
    priceId: lenientInteger(price.price_id),
    name,
    size,
    displayName: stripSizeSuffix(name, size),
    description: lenientString(item.description) ?? '',
    isActive: item.is_active !== false,
    listPrice: lenientNumber(price.list_price),
    salePrice: lenientNumber(price.sale_price),
    quantity,
    unit,
  }
}

export function mapVendorSkuPage(payload: unknown): {
  skus: VendorSkuRef[]
  pageNumber: number | null
  lastPage: boolean | null
} {
  const skus = mapVendorSkus(payload)
  const data = isRecord(payload) ? payload.data : null
  // Older deployments return the complete collection without a paging container.
  if (Array.isArray(data)) return { skus, pageNumber: 0, lastPage: true }
  return {
    skus,
    pageNumber: isRecord(data) ? lenientInteger(data.page_number) : null,
    lastPage: isRecord(data) && typeof data.last_page === 'boolean' ? data.last_page : null,
  }
}

/** platform product ID -> vendor product ID, the lookup every SKU write needs. */
export function vendorProductIdByPlatformId(products: VendorProductRef[]): Map<number, number> {
  return new Map(products.map((p) => [p.platformProductId, p.vendorProductId]))
}
