/**
 * Platform catalog wire payloads → admin dashboard view models.
 *
 * The contract types these responses as the generic `PaginationResponse` (items are plain
 * objects) or leaves them untyped (stats), so every field is read tolerantly: a row without a
 * usable id is dropped, and a missing count is `null` rather than a made-up number.
 */

import type { ProductFeature } from '@/modules/vendor/types/dashboard'
import { mapProductDetailsData } from './vendor-product-details'

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** A non-negative whole number, from a number or a numeric string; otherwise `null`. */
function count(value: unknown): number | null {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

function positiveId(value: unknown): number | null {
  const id = count(value)
  return id && id > 0 ? id : null
}

/** One page of a platform list. `page` is zero-based, as on the wire. */
export type PlatformPage<T> = {
  items: T[]
  page: number
  pageSize: number
  totalElements: number
  totalPages: number
}

/** The envelope's `data`, or the payload itself when it is already unwrapped. */
function envelopeData(payload: unknown): unknown {
  return isRecord(payload) && 'data' in payload ? payload.data : payload
}

/** A list's `total_elements`, or `null` when the response does not say (never the rows it holds). */
export function mapPlatformTotal(payload: unknown): number | null {
  const data = envelopeData(payload)
  return isRecord(data) ? count(data.total_elements) : null
}

/**
 * A `PaginationResponse`, tolerating missing paging fields: the request's own page and size
 * stand in, and the totals fall back to what the page holds.
 */
export function mapPlatformPage<T>(
  payload: unknown,
  mapItem: (item: UnknownRecord) => T | null,
  requested: { page: number; pageSize: number },
): PlatformPage<T> {
  const data = envelopeData(payload)
  const page = isRecord(data) ? data : {}
  const rows = Array.isArray(page.result) ? page.result : []
  const items = rows.flatMap((row) => {
    const item = isRecord(row) ? mapItem(row) : null
    return item === null ? [] : [item]
  })
  const pageSize = positiveId(page.page_size) ?? requested.pageSize
  const totalElements = count(page.total_elements) ?? items.length
  return {
    items,
    page: count(page.page_number) ?? requested.page,
    pageSize,
    totalElements,
    totalPages: count(page.total_pages) ?? Math.max(1, Math.ceil(totalElements / pageSize)),
  }
}

/** A platform product as the admin Products list shows it. */
export type PlatformProductRow = {
  id: number
  name: string
  categoryName: string | null
  imageUrl: string | null
  needsPhoto: boolean
  needsFeatures: boolean
}

export function mapPlatformProductRow(item: UnknownRecord): PlatformProductRow | null {
  const id = positiveId(item.id)
  const name = text(item.name)
  if (id === null || name === null) return null
  const imageUrl = text(item.image_path)
  const featuresCount = count(item.features_count)
  return {
    id,
    name,
    categoryName: text(item.category_name),
    imageUrl,
    needsPhoto: typeof item.has_photo === 'boolean' ? !item.has_photo : imageUrl === null,
    needsFeatures: !featuresCount,
  }
}

/** A platform product's catalog default: the photo, description and features every store inherits. */
export type PlatformProductDetails = {
  description: string
  features: ProductFeature[]
  imageUrl: string | null
}

/**
 * `GET /v1/categories/{category_id}/products/{product_id}`, with the vendor product read's
 * feature mapping: a map in key order, a list as unlabelled rows.
 */
export function mapPlatformProductDetails(payload: unknown): PlatformProductDetails {
  const { data, description, features } = mapProductDetailsData(payload)
  return { description, features, imageUrl: text(data.image_path) }
}

/** Counts behind the Products stats; `null` when the response did not carry that count. */
export type PlatformProductStats = {
  total: number | null
  needsPhoto: number | null
  needsFeatures: number | null
}

export function mapPlatformProductStats(payload: unknown): PlatformProductStats {
  const data = envelopeData(payload)
  const stats = isRecord(data) ? data : {}
  return {
    total: count(stats.total_products),
    needsPhoto: count(stats.needs_photo),
    needsFeatures: count(stats.needs_features),
  }
}

/** A platform category, as the admin dashboard reads it. */
export type PlatformCategory = {
  id: number
  name: string
  businessType: string | null
  businessTypeId: number | null
  imageUrl: string | null
  description: string | null
}

export function mapPlatformCategory(item: UnknownRecord): PlatformCategory | null {
  const id = positiveId(item.id)
  const name = text(item.name)
  if (id === null || name === null) return null
  return {
    id,
    name,
    // The list answers the business type as `type`; the single-category read as `business_type`.
    businessType: text(item.business_type) ?? text(item.type),
    businessTypeId: positiveId(item.business_type_id),
    imageUrl: text(item.image_path),
    description: text(item.description),
  }
}

/** One category as its own read returns it, with the icon a full-record save must send back. */
export type PlatformCategoryDetails = PlatformCategory & { icon: string | null }

/** GET /v1/categories/{category_id}. A read without the category's id or name is refused. */
export function mapPlatformCategoryDetails(payload: unknown): PlatformCategoryDetails {
  const data = envelopeData(payload)
  const category = isRecord(data) ? mapPlatformCategory(data) : null
  if (!isRecord(data) || category === null) throw new Error('Could not read this category. Please try again.')
  return { ...category, icon: text(data.icon) }
}

/** A business type, for the Categories filter. The wire names it `type`. */
export type PlatformBusinessType = { id: number; name: string }

export function mapPlatformBusinessType(item: UnknownRecord): PlatformBusinessType | null {
  const id = positiveId(item.id)
  const name = text(item.type)
  return id === null || name === null ? null : { id, name }
}
