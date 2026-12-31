import { firstSentence } from './escape'
import type { ProductSeoInput, StoreSeoInput } from './metadata'

const CLOSED = new Set(['HALTED', 'CANCELLED', 'EXPIRED'])

export function storeSeoFromPayload(storeId: string, raw: Record<string, unknown> | null): StoreSeoInput | null {
  if (!raw) return null
  const name = text(raw.business_name) || text(raw.name)
  if (!name) return null
  const status = text(raw.subscription_status) || text(asRecord(raw.subscription)?.status)
  const products = Array.isArray(raw.products) ? raw.products.filter(isRecord) : []
  const productNames = products
    .map((row) => text(row.product_name) || text(row.name))
    .filter(Boolean)
  const description = text(raw.description) || text(raw.tagline) || text(raw.welcome_message)
  const category = text(raw.category) || text(raw.business_type) || text(raw.cuisine)
  const location = text(raw.business_location) || text(raw.location)
  const image = httpUrl(raw.banner_image) || httpUrl(raw.thumbnail_image) || httpUrl(raw.logo_image)
  const complete = Boolean(name && (description || category || location || productNames.length))
  return {
    id: storeId,
    name,
    category: category || undefined,
    location: location || undefined,
    description: description || undefined,
    tagline: text(raw.tagline) || undefined,
    image,
    productNames,
    indexable: complete && !CLOSED.has(status.toUpperCase()),
  }
}

export function productSeoFromPayload(
  storeId: string,
  productId: string,
  product: Record<string, unknown> | null,
  shop: Record<string, unknown> | null,
): ProductSeoInput | null {
  if (!product) return null
  const name = text(product.product_name) || text(product.name)
  if (!name) return null
  const storeName = text(shop?.business_name) || text(shop?.name) || 'Shop'
  const variant = pickVariant(product)
  const price = variant ? numberValue(variant.sale_price) ?? numberValue(variant.list_price) : numberValue(product.sale_price)
  const availability = productAvailability(product, variant)
  return {
    storeId,
    storeName,
    productId,
    name,
    description: firstSentence(text(product.product_description) || text(product.description)) || undefined,
    category: text(product.category_name) || text(product.category) || undefined,
    image: httpUrl(product.product_image_path) || httpUrl(product.image_path) || httpUrl(product.image),
    price: price ?? undefined,
    availability,
    indexable: Boolean(name && name !== 'Item' && (price != null || text(product.product_description) || httpUrl(product.product_image_path))),
  }
}

function productAvailability(
  product: Record<string, unknown>,
  variant: Record<string, unknown> | null,
): ProductSeoInput['availability'] {
  if (product.active === false || product.is_active === false || variant?.active === false || variant?.is_active === false) {
    return 'OutOfStock'
  }
  if (product.active === true || product.is_active === true || variant?.active === true || variant?.is_active === true) {
    return 'InStock'
  }
  return undefined
}

function pickVariant(product: Record<string, unknown>) {
  const rows = Array.isArray(product.variants) ? product.variants.filter(isRecord) : []
  const preferred = product.default_sku_id
  if (preferred != null) {
    const match = rows.find((row) => String(row.sku_id ?? '') === String(preferred))
    if (match) return match
  }
  return rows[0] ?? null
}

function httpUrl(value: unknown) {
  return typeof value === 'string' && /^https?:\/\//.test(value) ? value : undefined
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function numberValue(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function asRecord(value: unknown) {
  return isRecord(value) ? value : null
}
