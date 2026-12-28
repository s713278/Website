import type { components } from '@mithra/api-client'
import { isRecord } from './wire-primitives'
import type { SkuMeasurementType } from './vendor-onboarding-catalog'
import {
  InvalidReferencePayloadError,
  optionalTrimmed,
  requiredPositiveInteger,
} from './vendor-onboarding-shared'

/* -------------------------------------------------------------------------
 * Vendor-scoped write payloads
 *
 * Request shapes come from the generated schemas plus verified live behavior.
 * Generic write envelopes are not used to infer assigned IDs; IDs needed by a
 * follow-up write are resolved through the strict vendor-scoped read mappers below.
 * ---------------------------------------------------------------------- */

export type BusinessTypeSaveInput = {
  /** The exact backend `type` value, not the display label. */
  businessType: string
}

export type BusinessTypeSaveRequest = components['schemas']['VendorBusinessTypeRequest']
export type AssignCategoriesRequest = components['schemas']['AssignCategoriesRequest']

export function mapBusinessTypeRequest(input: BusinessTypeSaveInput): BusinessTypeSaveRequest {
  return {
    business_type: input.businessType.trim(),
  }
}

export function mapAssignCategoriesRequest(categoryIds: number[]): AssignCategoriesRequest {
  const unique = Array.from(new Set(categoryIds))
  for (const id of unique) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new InvalidReferencePayloadError()
  }
  return { category_ids: unique }
}

/* -------------------------------------------------------------------------
 * Vendor catalog + checkout writes
 *
 * SKU requests follow the supplied OpenAPI revision; earlier live-verified exceptions
 * for catalog assignment and creation are called out inline.
 * ---------------------------------------------------------------------- */

export type AssignProductsRequest = components['schemas']['AssignProductsRequest']
export type SkuCreateRequest = components['schemas']['ItemSkuCreateRequest']

/**
 * The endpoint description says `category_id` is the vendor category ID from
 * `/{vendor_id}/categories`. It is not — passing that returns
 * `400 Invalid vendor category id`. The API requires the PLATFORM category ID.
 */
export function mapAssignProductsRequest(
  platformCategoryId: number,
  platformProductIds: number[],
): AssignProductsRequest {
  return {
    category_id: platformCategoryId,
    selected_products: platformProductIds.map((product_id) => ({ product_id })),
  }
}

export type CategoryCreateInput = {
  name: string
  description?: string | null
  icon?: string | null
}

export type ProductCreateInput = {
  name: string
  measurementUnitId: number
  description?: string | null
}

/**
 * POST /v1/categories/ — author a platform category.
 *
 * Categories are a flat global catalog. Create sends name, optional description and icon only;
 * `business_type` is vendor reporting, not a category field.
 */
export function mapCategoryCreateRequest(input: CategoryCreateInput): Record<string, unknown> {
  const name = input.name.trim()
  if (!name) throw new InvalidReferencePayloadError()
  const icon = optionalTrimmed(input.icon ?? '')
  return {
    name,
    description: optionalTrimmed(input.description ?? ''),
    ...(icon ? { icon } : {}),
  }
}

/**
 * POST /v1/categories/{category_id}/products/ — author a platform product.
 *
 * `measurement_unit_id` is required: a product with no unit cannot be priced at Step 6. The
 * name must be at least three characters. `description` defaults to the name so the field is
 * never sent empty. The category is the PLATFORM id and rides in the path, not this body — by
 * the time a product is minted the pending category it belongs to already has a platform id.
 */
export function mapProductCreateRequest(input: ProductCreateInput): Record<string, unknown> {
  const name = input.name.trim()
  if (name.length < 3) throw new InvalidReferencePayloadError()
  if (!Number.isSafeInteger(input.measurementUnitId) || input.measurementUnitId <= 0) {
    throw new InvalidReferencePayloadError()
  }
  return {
    name,
    measurement_unit_id: input.measurementUnitId,
    description: (input.description ?? '').trim() || name,
  }
}

/**
 * The positive platform id a create echoed back, read from the envelope's `data`.
 *
 * It is recorded into the draft before the assign that follows, so a create that lands then
 * an assign that fails never mints a second, undeletable copy. A response with no usable id
 * is a contract violation, not something to paper over — see `mithra-openapi-unreliable`.
 */
function createdId(payload: unknown): number {
  if (!isRecord(payload)) throw new InvalidReferencePayloadError()
  const data = payload.data
  if (typeof data === 'number') return requiredPositiveInteger(data)
  if (isRecord(data)) return requiredPositiveInteger(data.id)
  throw new InvalidReferencePayloadError()
}

export function mapCreatedCategory(payload: unknown): number {
  return createdId(payload)
}

export function mapCreatedProduct(payload: unknown): number {
  return createdId(payload)
}

export type SkuCreateInput = {
  active: boolean
  homeDelivery: boolean
  storePickup: boolean
  sizes: Array<{
    measurementType: SkuMeasurementType
    unit: string
    quantity: number
    listPrice: number
    salePrice: number
  }>
}

/**
 * Step 6 collects sizes and prices. Product details are inherited by the backend;
 * subscription plans are optional and are not configured during setup. One request
 * creates all sizes of a product that share availability and fulfillment settings.
 */
export function mapSkuCreateRequest(
  input: SkuCreateInput,
  vendorProductId: number,
  effectiveDate = new Date().toISOString().slice(0, 10),
): SkuCreateRequest {
  return {
    product_id: vendorProductId,
    sku_type: 'ITEM',
    is_active: input.active,
    home_delivery: input.homeDelivery,
    store_pickup: input.storePickup,
    price_list: input.sizes.map((size) => ({
      // The code came from the backend's own catalog, which can be newer than the generated enum.
      measurement_type: size.measurementType as components['schemas']['SkuPriceDTO']['measurement_type'],
      unit: size.unit,
      quantity_value: size.quantity,
      effective_date: effectiveDate,
      list_price: size.listPrice,
      sale_price: size.salePrice,
      shipping_price: 0,
    })),
    subscription_eligible: false,
    eligible_sub_plans: [],
  }
}

export type SkuUpdateInput = { quantity: number; unit: string; active: boolean }

export function mapSkuUpdateRequest(input: SkuUpdateInput): components['schemas']['SkuInfoUpdateRequest'] {
  return { quantity_value: input.quantity, unit: input.unit, is_active: input.active }
}

/**
 * Switching a size on or off. The deployed PATCH fails when `features` is omitted, so an empty
 * object is sent with the status alone; the app never reads or writes SKU features. Temporary,
 * see docs/API_GAPS.md ("Updated SKU contract").
 */
export function mapSkuStatusUpdateRequest(active: boolean): components['schemas']['SkuInfoUpdateRequest'] {
  return { features: {}, is_active: active }
}
