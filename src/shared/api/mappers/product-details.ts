import { unwrapData } from '@mithra/api-client'
import type { ProductDetails, ProductDetailsChanges, ProductFeature } from '@/shared/types/product-details'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Features hold free JSON; a non-string detail is shown as its JSON text rather than dropped. */
function detailText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value) ?? ''
}

/**
 * A product read's description and features, shared by the vendor and platform product reads,
 * with the unwrapped record for any further fields. A `map` becomes rows in key order; a `list`
 * becomes rows with no label, which must be labelled before saving. Missing features become
 * no rows.
 */
export function mapProductDetailsData(payload: unknown): ProductDetails & { data: Record<string, unknown> } {
  const data: unknown = unwrapData(payload)
  if (!isRecord(data)) throw new Error('Could not read this product. Please try again.')

  let features: ProductFeature[] = []
  if (data.features_type === 'list' && Array.isArray(data.features_list)) {
    features = data.features_list.map((item) => ({ label: '', detail: detailText(item) }))
  } else if (isRecord(data.features_map)) {
    features = Object.entries(data.features_map).map(([label, detail]) => ({ label, detail: detailText(detail) }))
  }

  return { data, description: typeof data.description === 'string' ? data.description : '', features }
}

/** `GET /v1/vendors/{vendor_id}/products/{product_id}`. */
export function mapVendorProductDetails(payload: unknown): ProductDetails {
  const { description, features } = mapProductDetailsData(payload)
  return { description, features }
}

/**
 * Features are always written as an object, Label → Detail, in row order. No rows gives `{}`,
 * which resets a vendor product to the catalog default features and clears a platform
 * product's features.
 */
export function productFeaturesToWire(features: ProductFeature[]): Record<string, string> {
  return Object.fromEntries(features.map(({ label, detail }) => [label, detail]))
}

type ProductDetailsWireChanges = { description?: string; features?: Record<string, string> }

/**
 * The details save body for a vendor or platform product: only the parts present in `changes`,
 * with features in wire shape. An omitted part stays unchanged on the server.
 */
export function productDetailsChangesToWire(changes: ProductDetailsChanges): ProductDetailsWireChanges {
  const body: ProductDetailsWireChanges = {}
  if (changes.description !== undefined) body.description = changes.description
  if (changes.features !== undefined) body.features = productFeaturesToWire(changes.features)
  return body
}
