import type { Product, Store, StoreCategory, StoreTheme, StoreFulfillment } from '@/modules/storefront/types'
import { DEFAULT_ACCENT_COLOR, DEFAULT_PRIMARY_COLOR, DEFAULT_TEXT_COLOR, normalizeHex , DEFAULT_RATING,DEFAULT_ETA_MINS,DEFAULT_DISTANCE_KM } from '@/shared/lib/theme'

const FALLBACK_COVER = 'linear-gradient(135deg, #059669 0%, #047857 45%, #0f766e 100%)'

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function httpUrl(value: unknown): string | undefined {
  return typeof value === 'string' && /^https?:\/\//.test(value) ? value : undefined
}

function coverImage(raw: Record<string, unknown>): string {
  const url = httpUrl(raw.banner_image) || httpUrl(raw.thumbnail_image) || httpUrl(raw.image)
  if (url) return `center / cover no-repeat url("${url.replace(/"/g, '%22')}")`
  if (typeof raw.image === 'string' && raw.image.includes('gradient')) return raw.image
  return FALLBACK_COVER
}

/**
 * Rows from a vendor collection response, given the already-unwrapped `data`.
 *
 * Vendor endpoints answer in three shapes and callers must not assume any of them:
 * `GET /v1/vendors/{id}/products` returns `data: []`, `GET /v1/vendors/{id}/orders/` and
 * `/products/skus` return a paginated container,
 * `data: { result: [], page_number, page_size, total_elements, total_pages, last_page }`,
 * and other reads use Spring's `content`. The first two are verified live.
 * `mapVendorCategories` and friends already knew this; the dashboard did not, and testing
 * `Array.isArray` on the container silently produced no orders at all.
 *
 * Unlike the onboarding mappers this never throws: a dashboard tile that cannot read its
 * collection should be empty, not take the whole page down.
 *
 * This is the single implementation. `mappers/vendor-dashboard.ts` calls it rather than
 * keeping a private copy, so the regression test below guards the dashboard read too.
 */
export function vendorCollectionRows(data: unknown): Record<string, unknown>[] {
  const list = Array.isArray(data)
    ? data
    : asRecord(data)?.result ?? asRecord(data)?.content
  if (!Array.isArray(list)) return []
  return list.filter((row): row is Record<string, unknown> => Boolean(asRecord(row)))
}

export function mapVendorTheme(raw: Record<string, unknown>): StoreTheme | undefined {
  const t = asRecord(raw.theme)
  // The uploaded logo first: `theme.logo_image` is a copy only a storefront save refreshes, so it
  // still names the old image after an upload alone.
  const logoImage =
    httpUrl(raw.thumbnail_image) || (t && httpUrl(t.logo_image)) || httpUrl(raw.logo_image)
  const primaryColor = typeof t?.primary_color === 'string' ? t.primary_color : undefined
  const accentColor = typeof t?.accent_color === 'string' ? t.accent_color : undefined
  const backgroundColor = typeof t?.background_color === 'string' ? t.background_color : undefined
  const fontFamily = typeof t?.font_family === 'string' ? t.font_family : undefined
  const textColor = typeof t?.text_color === 'string' ? t.text_color : undefined
  const rawShape = typeof t?.button_shape === 'string' ? t.button_shape.toUpperCase() : ''
  const buttonShape =
    rawShape === 'PILL' || rawShape === 'ROUNDED' || rawShape === 'SQUARE' ? rawShape : undefined
  const rawCard = typeof t?.card_style === 'string' ? t.card_style.toUpperCase() : ''
  const cardStyle =
    rawCard === 'FLAT' || rawCard === 'SHADOW' || rawCard === 'BORDER' ? rawCard : undefined
  const themePreset =
    typeof t?.theme_preset === 'string' && t.theme_preset.trim() ? t.theme_preset.trim() : undefined

  if (
    !primaryColor &&
    !accentColor &&
    !backgroundColor &&
    !fontFamily &&
    !logoImage &&
    !textColor &&
    !buttonShape &&
    !cardStyle &&
    !themePreset
  ) {
    return undefined
  }

  return {
    primaryColor: normalizeHex(primaryColor, DEFAULT_PRIMARY_COLOR),
    accentColor: normalizeHex(accentColor, DEFAULT_ACCENT_COLOR),
    textColor: textColor ? normalizeHex(textColor, DEFAULT_TEXT_COLOR) : undefined,
    logoImage,
    backgroundColor,
    fontFamily,
    buttonShape,
    cardStyle,
    themePreset,
  }
}

function mapProduct(raw: Record<string, unknown>, index: number, vendorId: string): Product {
  return {
    id: String(raw.sku_id ?? raw.id ?? `${vendorId}-p${index}`),
    name: String(raw.product_name ?? raw.sku_name ?? raw.name ?? 'Item'),
    description: String(raw.description ?? raw.sku_description ?? ''),
    price: Number(raw.sale_price ?? raw.selling_price ?? raw.list_price ?? raw.price ?? 0),
    veg: Boolean(raw.veg ?? raw.is_veg ?? true),
    popular: Boolean(raw.popular),
  }
}

/** Live vendors use `vendor_id`. `id` alone can be a different row key. */
export function liveVendorId(raw: Record<string, unknown>): string {
  const id = raw.vendor_id ?? raw.vendorId ?? raw.id
  return id == null ? '' : String(id)
}

export function mapProducts(raw: unknown, vendorId: string): Product[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item, index) => mapProduct(item, index, vendorId))
}

function mapCategory(raw: Record<string, unknown>): StoreCategory | null {
  const label = String(raw.name ?? raw.category_name ?? raw.label ?? '').trim()
  if (!label) return null
  const categoryId = asNumber(raw.id ?? raw.category_id)
  const icon = httpUrl(raw.icon)
  const imagePath = httpUrl(raw.image_path) || httpUrl(raw.imagePath) || httpUrl(raw.image)
  return {
    label,
    ...(icon ? { icon } : {}),
    ...(imagePath ? { imagePath } : {}),
    ...(categoryId != null ? { categoryId } : {}),
  }
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return undefined
}

function categoryRows(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  if (!raw || typeof raw !== 'object') return []
  const record = raw as Record<string, unknown>
  const list = record.result ?? record.categories ?? record.items
  return Array.isArray(list) ? list : []
}

export type AreaCategory = { id: number; label: string; icon?: string }

/** Categories served by shops in one area. Rows without a numeric id cannot filter shops. */
export function mapAreaCategories(raw: unknown): AreaCategory[] {
  return (mapCategories(categoryRows(raw)) ?? [])
    .filter((item): item is StoreCategory & { categoryId: number } => item.categoryId != null)
    .map((item) => ({
      id: item.categoryId,
      label: item.label,
      ...(item.icon ? { icon: item.icon } : {}),
    }))
}

export function mapCategories(raw: unknown): StoreCategory[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const categories = raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map(mapCategory)
    .filter((item): item is StoreCategory => item != null)
  return categories.length ? categories : undefined
}

function mapFulfillment(raw: unknown): StoreFulfillment | undefined {
  const f = asRecord(raw)
  if (!f) return undefined
  const homeDeliveryAvailable = Boolean(f.home_delivery_available)
  const storePickupAvailable = Boolean(f.store_pickup_available)
  if (!homeDeliveryAvailable && !storePickupAvailable) return undefined
  return { homeDeliveryAvailable, storePickupAvailable }
}

/** Raw vendor / storefront payload → Store. */
function trimmedOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function mapTrustStrip(raw: unknown): Store['trustStrip'] {
  if (!Array.isArray(raw)) return undefined
  const list = raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      icon: String(item.icon ?? 'shield').toLowerCase(),
      title: String(item.title ?? '').trim(),
      subtitle: String(item.subtitle ?? '').trim(),
    }))
    .filter((item) => item.title)
  return list.length ? list : undefined
}

function mapSubscriptionStatus(raw: Record<string, unknown>): string | undefined {
  const nested = asRecord(raw.subscription)
  const value =
    raw.subscription_status ??
    nested?.status ??
    nested?.subscription_status
  if (typeof value !== 'string' || !value.trim()) return undefined
  return value.trim().toUpperCase()
}

function mapHeroBadges(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const badges = raw
    .filter((b): b is string => typeof b === 'string')
    .map((b) => b.trim())
    .filter(Boolean)
  return badges.length ? badges : undefined
}

/**
 * One row from `GET /v1/vendors/shops`.
 * `category` is a string list, and distance arrives as `distance_meters`.
 */
export function mapShopDiscoveryStore(raw: Record<string, unknown>): Store {
  const category = Array.isArray(raw.category)
    ? raw.category.filter((item): item is string => typeof item === 'string' && item.trim() !== '').join(', ')
    : raw.category
  const meters =
    typeof raw.distance_meters === 'number' && Number.isFinite(raw.distance_meters)
      ? raw.distance_meters
      : undefined
  const slug = trimmedOrUndefined(raw.slug_name)
  const store = mapVendorToStore({
    ...raw,
    category,
    ...(meters != null ? { distance_km: meters / 1000 } : {}),
  })
  return {
    ...store,
    ...(slug ? { slug } : {}),
    ...(meters == null ? { distanceKm: 0 } : {}),
    ...(raw.rating == null ? { rating: 0 } : {}),
    ...(typeof raw.taking_orders === 'boolean' ? { takingOrders: raw.taking_orders } : {}),
  }
}

export function mapVendorToStore(raw: Record<string, unknown>): Store {
  const id = liveVendorId(raw)
  const location = trimmedOrUndefined(raw.business_location) ?? trimmedOrUndefined(raw.location)
  const categorySource = raw.category ?? raw.cuisine ?? raw.tagline ?? location

  return {
    id,
    name: String(raw.business_name ?? raw.name ?? 'Store').trim() || 'Store',
    tagline: trimmedOrUndefined(raw.tagline),
    description: trimmedOrUndefined(raw.description),
    location,
    category: String(categorySource ?? 'Local'),
    rating: Number(raw.rating ?? DEFAULT_RATING),
    etaMins: Number(raw.etaMins ?? raw.eta_mins ?? DEFAULT_ETA_MINS),
    distanceKm: Number(raw.distanceKm ?? raw.distance_km ?? DEFAULT_DISTANCE_KM),
    heroBadges: mapHeroBadges(raw.hero_badges),
    image: coverImage(raw),
    heroImage: httpUrl(raw.banner_image),
    trustStrip: mapTrustStrip(raw.trust_strip),
    fulfillment: mapFulfillment(raw.fulfillment),
    offer: trimmedOrUndefined(raw.announcement_bar) ?? trimmedOrUndefined(raw.offer),
    phone: trimmedOrUndefined(raw.order_whatsapp_number) ?? trimmedOrUndefined(raw.phone),
    supportWhatsapp: trimmedOrUndefined(raw.support_whatsapp_number),
    theme: mapVendorTheme(raw),
    categories: mapCategories(raw.categories),
    subscriptionStatus: mapSubscriptionStatus(raw),
    products: Array.isArray(raw.products)
      ? mapProducts(raw.products, id)
      : Array.isArray(raw.menu)
        ? mapProducts(raw.menu, id)
        : [],
  }
}
