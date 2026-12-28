import { isRecord, type UnknownRecord } from './wire-primitives'
import {
  InvalidReferencePayloadError,
  optionalInteger,
  requiredPositiveInteger,
} from './vendor-onboarding-shared'

export type ReferencePage<T> = {
  items: T[]
  pageNumber: number
  pageSize: number
  totalElements: number
  totalPages: number
  lastPage: boolean
}

export type BusinessTypeReference = {
  id: number
  name: string
  icon: string | null
  displayOrder: number | null
}

export type CategoryReference = {
  id: number
  name: string
  /** Higher-priority catalog artwork when the backend provides it. */
  icon?: string | null
  /**
   * Categories are a flat global catalog. `business_type_id` is no longer returned; kept
   * nullable for older payloads and draft rows that still carry a vendor reporting type.
   */
  businessTypeId: number | null
  description: string | null
  imageUrl: string | null
  displayOrder: number | null
}

export type ProductReference = {
  id: number
  name: string
  description: string | null
  /** Higher-priority catalog artwork when the backend provides it. */
  icon?: string | null
  imageUrl: string | null
  measurementId: number | null
  measurementName: string | null
}

function requiredString(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new InvalidReferencePayloadError()
  }
  return value.trim()
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() || null : null
}

function requiredNonNegativeInteger(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new InvalidReferencePayloadError()
  }
  return value
}

function deduplicateById<T extends { id: number }>(items: T[]): T[] {
  const seen = new Set<number>()
  return items.filter((item) => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
}

function mapPage<T>(payload: unknown, mapItem: (item: UnknownRecord) => T): ReferencePage<T> {
  if (!isRecord(payload) || !isRecord(payload.data)) {
    throw new InvalidReferencePayloadError()
  }

  const page = payload.data
  if (!Array.isArray(page.result)) throw new InvalidReferencePayloadError()
  if (typeof page.last_page !== 'boolean') throw new InvalidReferencePayloadError()

  const pageNumber = requiredNonNegativeInteger(page.page_number)
  const totalPages = requiredNonNegativeInteger(page.total_pages)
  // One malformed item is skipped, so the rest of the page stays usable.
  const mapped = page.result.filter(isRecord).flatMap((item) => {
    try {
      return [mapItem(item)]
    } catch (error) {
      if (error instanceof InvalidReferencePayloadError) return []
      throw error
    }
  })
  const items = deduplicateById(mapped as Array<T & { id: number }>) as T[]

  return {
    items,
    pageNumber,
    pageSize:
      page.page_size == null ? items.length : requiredNonNegativeInteger(page.page_size),
    totalElements:
      page.total_elements == null
        ? Math.max(items.length, totalPages * items.length)
        : requiredNonNegativeInteger(page.total_elements),
    totalPages,
    lastPage: page.last_page,
  }
}

export function mapBusinessTypePage(payload: unknown): ReferencePage<BusinessTypeReference> {
  return mapPage(payload, (item) => ({
    id: requiredPositiveInteger(item.id),
    name: requiredString(item.type),
    icon: optionalString(item.icon),
    displayOrder: optionalInteger(item.display_order),
  }))
}

export function mapCategoryPage(payload: unknown): ReferencePage<CategoryReference> {
  return mapPage(payload, (item) => ({
    id: requiredPositiveInteger(item.id),
    name: requiredString(item.name),
    icon: optionalString(item.icon),
    businessTypeId: optionalInteger(item.business_type_id),
    description: optionalString(item.description),
    imageUrl: optionalString(item.image_path),
    displayOrder: optionalInteger(item.display_order),
  }))
}

export function mapProductPage(payload: unknown): ReferencePage<ProductReference> {
  return mapPage(payload, (item) => ({
    id: requiredPositiveInteger(item.id),
    name: requiredString(item.name),
    description: optionalString(item.description),
    icon: optionalString(item.icon),
    imageUrl: optionalString(item.image_path),
    measurementId: optionalInteger(item.measurement_id),
    measurementName: optionalString(item.measurement_name),
  }))
}
