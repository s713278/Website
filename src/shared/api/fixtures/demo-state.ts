/**
 * Mutable demo state for the vendor console.
 *
 * Demo writes used to be no-ops: a service in demo mode awaited a delay and returned. A
 * vendor could edit a price, see a success toast, and find the old price on the next read —
 * which is the same lie a failed live write tells, and exactly what the console is being
 * rebuilt to stop doing. This module gives demo mode somewhere to actually write.
 *
 * Three deliberate constraints:
 *
 * - **Services only.** Nothing outside `src/shared/api` may import this. The demo/live
 *   branch lives in the service layer, and a component reaching in here would put mode
 *   awareness back into the UI — the drift that let demo look perfect while live was broken.
 * - **Wire shape, not view models.** State is held exactly as the backend sends it, so demo
 *   and live pass through the same mappers. A fixture that stops matching the mapper fails a
 *   test instead of quietly diverging.
 * - **Memory only.** Reloading resets everything, which makes a walkthrough repeatable
 *   without a reset control and keeps a demo edit from outliving the session that made it.
 */

import { ApiError } from '@mithra/api-client'
import { DEMO_PLATFORM_CATEGORIES, DEMO_PLATFORM_PRODUCTS, resetDemoPlatformCatalog } from './platform-catalog'
import { findDemoPlatformVendor, type PlatformVendorWire } from './platform-vendors'
import {
  DEMO_VENDOR_CATEGORIES,
  DEMO_VENDOR_ORDERS,
  DEMO_VENDOR_PRODUCTS,
  DEMO_VENDOR_SUBSCRIPTIONS,
  DEMO_VENDOR_SIZES,
  DEMO_VENDOR_PROFILE,
} from './vendor-dashboard-seed'

type Row = Record<string, unknown>

type DemoBillingPhase = 'trial_active' | 'setup_pending' | 'setup_confirmed' | 'setup_failed'
  | 'cancel_requested' | 'cancel_confirmed' | 'cancel_failed' | 'replacement_prepared'

/** One store's catalog, as the vendor-scoped reads send its rows. */
export type DemoCatalog = {
  categories: Row[]
  products: Row[]
  sizes: Row[]
  /** The next id this store hands out, for a category, product, size or price record alike. */
  nextId: number
}

type DemoState = {
  orders: Row[]
  subscriptions: Row[]
  /** Store → its catalog, seeded on first use. See `demoCatalog`. */
  catalogs: Map<string, DemoCatalog>
  profile: Row
  /** Set to make the next demo read reject, so error handling is demonstrable. */
  failNextRead: boolean
  billingPhases: Map<string, DemoBillingPhase>
  billingCancelRequestedAt: Map<string, string>
  billingRevisions: Map<string, number>
  trialEndsAt: string
  /** Vendor product id → the photo this tab uploaded for it. */
  productImages: Map<string, string>
  /** `${vendorId}:${kind}` → the store logo or banner this tab uploaded for that vendor. */
  storeImages: Map<string, string>
  /** Vendor product id → the shop's own description and features, kept apart from the catalog default. */
  productText: Map<string, { description?: string; features?: Row }>
}

/**
 * The catalog default description and features of each demo vendor product, in wire shape.
 * Rice carries list-shaped features, which only the admin catalog or an import can produce.
 */
const DEMO_CATALOG_PRODUCT_TEXT: Record<string, { description: string; features: Row | string[] }> = {
  '201': {
    description: 'Ripe, firm tomatoes for curries, chutneys and salads.',
    features: { 'Made in': 'Kolar, Karnataka', 'Good for': 'Curries and salads' },
  },
  '202': {
    description: 'Unpolished organic sona masoori rice.',
    features: ['Unpolished', 'Certified organic'],
  },
  '203': { description: 'Wood-pressed groundnut oil.', features: {} },
}

function seed(): DemoState {
  return {
    orders: DEMO_VENDOR_ORDERS.map((row) => ({ ...row })),
    subscriptions: DEMO_VENDOR_SUBSCRIPTIONS.map((row) => ({ ...row })),
    catalogs: new Map(),
    profile: { ...DEMO_VENDOR_PROFILE },
    failNextRead: false,
    billingPhases: new Map(),
    billingCancelRequestedAt: new Map(),
    billingRevisions: new Map(),
    trialEndsAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
    productImages: new Map(),
    storeImages: new Map(),
    productText: new Map(),
  }
}

let state = seed()

/** Simulated billing lives with the demo context, never in auth or production account state. */
export function demoBillingContextFields(vendorId: string) {
  const phase = state.billingPhases.get(vendorId) ?? 'trial_active'
  const pending = phase === 'setup_pending'
  const failed = phase === 'setup_failed'
  const cancelConfirmed = phase === 'cancel_confirmed'
  // A prepared replacement is the current agreement; the old agreement's cancellation no longer describes it.
  const revoked = cancelConfirmed || phase === 'replacement_prepared'
  // A requested or failed cancellation leaves the confirmed agreement collecting until confirmation.
  const collecting = phase === 'setup_confirmed' || phase === 'cancel_requested' || phase === 'cancel_failed'
  const requestedAt = state.billingCancelRequestedAt.get(vendorId) ?? null
  return {
    subscription: {
      tier: 'PLATFORM_MONTHLY', plan_name: 'MithraDirect monthly', monthly_price: 399,
      trial_days: 14,
      trial_ends_at: state.trialEndsAt,
      billing: {
        revision: state.billingRevisions.get(vendorId) ?? 1,
        trial_status: 'active', trial_days_remaining: 10,
        autopay_status: pending ? 'pending' : collecting ? 'confirmed' : failed ? 'failed' : revoked ? 'revoked' : 'not_configured',
        payment_status: 'none', paid_through: null,
        next_charge_at: pending || collecting ? state.trialEndsAt : null,
        access_status: 'TRIAL', store_visible: true,
        // Only a confirmed agreement has simulated collection to cancel.
        available_actions: phase === 'setup_confirmed' ? ['cancel'] : pending || collecting ? [] : ['setup_autopay'],
        cancellation: phase === 'cancel_requested' || phase === 'cancel_failed' || cancelConfirmed ? {
          status: phase === 'cancel_requested' ? 'requested' : cancelConfirmed ? 'confirmed' : 'failed',
          requested_at: requestedAt,
          effective_at: cancelConfirmed ? requestedAt : null,
        } : null,
        refund: null,
        notice: pending ? 'Simulated AutoPay confirmation is pending. Your original trial expiry still applies.'
          : failed ? 'Simulated AutoPay setup failed. Trial access keeps its original expiry.'
            : phase === 'cancel_failed' ? 'Simulated cancellation is not confirmed, so AutoPay may still collect the first fee. Refresh billing status before trying again.' : null,
      },
    },
  }
}

export function setDemoBillingPhase(vendorId: string, phase: DemoBillingPhase): void {
  if (phase === 'cancel_requested') state.billingCancelRequestedAt.set(vendorId, new Date().toISOString())
  state.billingPhases.set(vendorId, phase)
  state.billingRevisions.set(vendorId, (state.billingRevisions.get(vendorId) ?? 1) + 1)
}

export function resetDemoState() {
  state = seed()
  resetDemoPlatformCatalog()
}

export function demoOrders(): Row[] {
  return state.orders
}

export function demoSubscriptions(): Row[] {
  return state.subscriptions
}

const REGULAR_STORE = 'regular'

/** A numeric id names a managed store; every other id is the one regular demo vendor. */
export function isManagedDemoStore(vendorId: string | number): boolean {
  return /^[1-9]\d*$/.test(String(vendorId).trim())
}

/** A size's price as its list row carries it. */
export function demoPriceFields(listPrice: number, salePrice: number): Row {
  return {
    list_price: listPrice,
    sale_price: salePrice,
    discount: Math.max(0, listPrice - salePrice),
    on_sale: salePrice < listPrice,
  }
}

/** Adds one size to a store, named and shaped as the SKU list sends it. */
export function addDemoSize(
  catalog: DemoCatalog,
  product: Row,
  size: { quantity: number; unit: string; listPrice: number; salePrice: number; active: boolean },
) {
  const label = `${size.quantity} ${size.unit}`
  catalog.sizes.push({
    vendor_product_id: product.id,
    sku_id: catalog.nextId++,
    // The backend appends the size to the product name.
    sku_name: `${product.name}-${label}`,
    sku_size: label,
    quantity_value: size.quantity,
    unit: size.unit,
    sku_type: 'ITEM',
    is_active: size.active,
    price_id: catalog.nextId++,
    ...demoPriceFields(size.listPrice, size.salePrice),
    image_path: null,
  })
}

export function addDemoCategory(catalog: DemoCatalog, category: { id: number; name: string; image_path: string | null }) {
  catalog.categories.push({
    id: catalog.nextId++, ref_id: category.id, name: category.name, image_path: category.image_path,
  })
}

export function addDemoProduct(
  catalog: DemoCatalog,
  product: { id: number; name: string; category_id: number; measurement_id: number },
): Row {
  const row = {
    id: catalog.nextId++,
    ref_id: product.id,
    name: product.name,
    category_id: product.category_id,
    measurement_id: product.measurement_id,
  }
  catalog.products.push(row)
  return row
}

const SAMPLE_CATEGORY_COUNT = DEMO_PLATFORM_CATEGORIES.length

/**
 * A managed store's first catalog: one sample category, its first three products and their sizes,
 * which leaves room under the plan limits. A store still in setup has no catalog yet.
 *
 * Each store hands out ids from its own block, so a price or photo, addressed by its own id
 * alone, can never belong to two stores.
 */
function seedManagedCatalog(vendor: PlatformVendorWire): DemoCatalog {
  const catalog: DemoCatalog = { categories: [], products: [], sizes: [], nextId: vendor.vendor_id * 10_000 + 1 }
  if (vendor.status === 'INACTIVE') return catalog

  const category = DEMO_PLATFORM_CATEGORIES[(vendor.vendor_id - 1) % SAMPLE_CATEGORY_COUNT]
  addDemoCategory(catalog, category)
  DEMO_PLATFORM_PRODUCTS.filter((product) => product.category_id === category.id).slice(0, 3)
    .forEach((product, index) => {
      const row = addDemoProduct(catalog, product)
      const unit = product.measurement_id === 2 ? 'ml' : 'gr'
      const price = 60 + index * 20
      addDemoSize(catalog, row, { quantity: 250, unit, listPrice: price, salePrice: price - 5, active: true })
      if (index === 0) {
        addDemoSize(catalog, row, { quantity: 500, unit, listPrice: price * 2, salePrice: price * 2 - 15, active: true })
      }
    })
  return catalog
}

/**
 * One store's live catalog, seeded on first use. An unknown numeric store answers 404, as the
 * context read does.
 */
export function demoCatalog(vendorId: string | number): DemoCatalog {
  const managed = isManagedDemoStore(vendorId)
  const key = managed ? String(vendorId).trim() : REGULAR_STORE
  const existing = state.catalogs.get(key)
  if (existing) return existing

  let catalog: DemoCatalog
  if (managed) {
    const vendor = findDemoPlatformVendor(key)
    if (!vendor) throw new ApiError('Store not found.', 404, null, `/v1/vendors/${key}`, 'not_found')
    catalog = seedManagedCatalog(vendor)
  } else {
    catalog = {
      categories: DEMO_VENDOR_CATEGORIES.map((row) => ({ ...row })),
      products: DEMO_VENDOR_PRODUCTS.map((row) => ({ ...row })),
      sizes: DEMO_VENDOR_SIZES.map((row) => ({ ...row })),
      nextId: 1002,
    }
  }
  state.catalogs.set(key, catalog)
  return catalog
}

export function demoProfile(): Row {
  return state.profile
}

/** The demo vendor's own photo for one product; seeded products start without one. */
export function demoProductImage(productId: string): string | null {
  return state.productImages.get(productId) ?? null
}

export function setDemoProductImage(productId: string, url: string) {
  state.productImages.set(productId, url)
}

/** In-memory store logo (`logo`) or home banner (`banner`) for one vendor in Demo mode. */
export function demoStoreImage(vendorId: string, kind: 'logo' | 'banner'): string | null {
  return state.storeImages.get(`${vendorId}:${kind}`) ?? null
}

export function setDemoStoreImage(vendorId: string, kind: 'logo' | 'banner', url: string) {
  state.storeImages.set(`${vendorId}:${kind}`, url)
}

/** The catalog default text of one of this store's products, or `null` when it has no such product. */
function catalogProductText(vendorId: string, productId: string): { description: string; features: Row | string[] } | null {
  const product = demoCatalog(vendorId).products.find((row) => String(row.id) === productId)
  if (!product) return null
  const platform = DEMO_PLATFORM_PRODUCTS.find((entry) => entry.id === product.ref_id)
  return DEMO_CATALOG_PRODUCT_TEXT[productId]
    ?? { description: platform?.description ?? '', features: platform?.features_map ?? {} }
}

/**
 * One demo vendor product as `GET /v1/vendors/{vendor_id}/products/{product_id}` sends it:
 * the shop's own text where set, else the catalog default, with nothing saying which.
 */
export function demoProductDetails(vendorId: string, productId: string): Row {
  const catalog = catalogProductText(vendorId, productId)
  if (!catalog) throw new Error('No such product.')
  const own = state.productText.get(productId) ?? {}
  const features = own.features ?? catalog.features
  return {
    product_id: Number(productId),
    description: own.description ?? catalog.description,
    ...(Array.isArray(features)
      ? { features_type: 'list', features_list: features, features_map: {} }
      : { features_type: 'map', features_map: features }),
  }
}

/**
 * Applies a details PATCH the way live does: an omitted part is unchanged, and a blank
 * description or `{}` features resets that part to the catalog default.
 */
export function updateDemoProductDetails(
  vendorId: string,
  productId: string,
  patch: { description?: string; features?: Row },
): boolean {
  if (!catalogProductText(vendorId, productId)) return false
  const own = { ...state.productText.get(productId) }
  if (patch.description !== undefined) own.description = patch.description.trim() ? patch.description : undefined
  if (patch.features !== undefined) own.features = Object.keys(patch.features).length ? { ...patch.features } : undefined
  state.productText.set(productId, own)
  return true
}

/**
 * Throws once if a failure has been armed, then disarms.
 *
 * A demo that only ever succeeds cannot show what recovery looks like, and the walkthrough
 * is expected to demonstrate one failed request.
 */
export function consumeDemoFailure() {
  if (!state.failNextRead) return
  state.failNextRead = false
  throw new Error('Demo failure: this request was set to fail.')
}

export function armDemoFailure() {
  state.failNextRead = true
}

/** One demo order in wire shape, or `null`. Services read it to enforce the same rules live does. */
export function findDemoOrder(orderId: string): Row | null {
  return state.orders.find((order) => String(order.order_id) === orderId) ?? null
}

/** Applies a partial update to one order, matched on `order_id`. Returns false if absent. */
export function updateDemoOrder(orderId: string, patch: Row): boolean {
  const row = state.orders.find((order) => String(order.order_id) === orderId)
  if (!row) return false
  Object.assign(row, patch)
  return true
}

/**
 * Applies a partial update to one size, matched on `price_id` — what a price edit writes to. A
 * price write names no store, so every store read so far is searched. `skuId`, when given, must
 * be the size that owns the price record.
 */
export function updateDemoSizeByPriceId(priceId: string, patch: Row, skuId?: string): boolean {
  // The regular vendor's seed is known before anything reads it.
  demoCatalog(REGULAR_STORE)
  const row = [...state.catalogs.values()].flatMap((catalog) => catalog.sizes)
    .find((size) => String(size.price_id) === priceId)
  if (!row || (skuId !== undefined && String(row.sku_id) !== skuId)) return false
  Object.assign(row, patch)
  return true
}

/**
 * Merges into the demo profile the way the live `PUT` merges: absent keys are left alone
 * and an explicit `null` is ignored. Demo must not offer a clear that live cannot perform.
 */
export function updateDemoProfile(patch: Row) {
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) continue
    state.profile[key] = value
  }
}
