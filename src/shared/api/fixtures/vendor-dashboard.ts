/**
 * Demo-mode reads for the vendor dashboard.
 *
 * These build the envelopes the deployed API returns, from the mutable state in
 * `./demo-state`. Services call them exactly where they would otherwise fetch, so demo and
 * live pass through the same mappers and nothing downstream branches on mode.
 *
 * Seed data lives in `./vendor-dashboard-seed`; the mutable store lives in `./demo-state`.
 * The split keeps the dependency one-way: seed → state → reads.
 *
 * Filtering and paging are implemented here rather than stubbed, because a demo list that
 * ignores its own filters cannot show whether the filter UI works.
 */

import { ApiError } from '@mithra/api-client'
import {
  consumeDemoFailure,
  demoBillingContextFields,
  demoCatalog,
  demoOrders,
  demoProfile,
  demoProductImage,
  demoSubscriptions,
  isManagedDemoStore,
} from './demo-state'
import { findDemoPlatformVendor } from './platform-vendors'
import { DEMO_ORDER_ITEMS, DEMO_VENDOR_CONTEXT } from './vendor-dashboard-seed'

function demoStoreSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function envelope<T>(data: T) {
  return { timestamp: new Date().toISOString(), success: true, status: 200, data }
}

export type DemoOrderQuery = {
  mobile?: string | null
  status?: string
  startDate?: string | null
  endDate?: string | null
}

/**
 * One page of orders, filtered the way the server filters.
 *
 * Note the date filter runs on `delivery_date` — the only date the backend has. It is not
 * a booking date and the UI must never label it as one.
 */
export function demoVendorOrdersPage(page = 0, size = 20, query: DemoOrderQuery = {}) {
  consumeDemoFailure()

  const mobileQuery = query.mobile?.replace(/\D/g, '') ?? ''
  const filtered = demoOrders().filter((order) => {
    if (mobileQuery) {
      const orderMobile = typeof order.mobile === 'string' ? order.mobile.replace(/\D/g, '') : ''
      if (!orderMobile.includes(mobileQuery)) return false
    }
    if (query.status && order.order_status !== query.status) return false
    const date = typeof order.delivery_date === 'string' ? order.delivery_date : null
    if (query.startDate && (!date || date < query.startDate)) return false
    if (query.endDate && (!date || date > query.endDate)) return false
    return true
  })

  // Default sort is delivery_date descending, matching the deployed API.
  const sorted = [...filtered].sort((a, b) =>
    String(b.delivery_date ?? '').localeCompare(String(a.delivery_date ?? '')),
  )

  const start = page * size
  const slice = sorted.slice(start, start + size)
  return envelope({
    result: slice,
    page_number: page,
    page_size: size,
    total_elements: sorted.length,
    total_pages: Math.max(1, Math.ceil(sorted.length / size)),
    last_page: start + size >= sorted.length,
  })
}

export type DemoSubscriptionQuery = { status?: string }

/** The completed vendor context, in the same envelope and field names as the live read. */
export function demoVendorContext(vendorId: string | number) {
  consumeDemoFailure()
  const id = String(vendorId).trim()
  const { subscription } = demoBillingContextFields(id)

  if (isManagedDemoStore(id)) {
    const platformVendor = findDemoPlatformVendor(id)
    if (!platformVendor) {
      throw new ApiError('Store not found.', 404, null, `/v1/vendors/${id}/context`, 'not_found')
    }
    const isOpen = platformVendor.status === 'ACTIVE' && platformVendor.approval_status === 'APPROVED'
    const onboarding = platformVendor.status === 'INACTIVE'
      ? { status: 'IN_PROGRESS', description: 'Store setup is in progress.', next_step: 4 }
      : DEMO_VENDOR_CONTEXT.onboarding
    const catalog = demoCatalog(id)
    return envelope({
      ...DEMO_VENDOR_CONTEXT,
      vendor_id: id,
      business_name: platformVendor.business_name,
      store_identifier: isOpen ? demoStoreSlug(platformVendor.business_name) : null,
      vendor_status: platformVendor.status,
      approval_status: platformVendor.approval_status,
      onboarding,
      subscription: {
        ...DEMO_VENDOR_CONTEXT.subscription,
        ...subscription,
        status: platformVendor.subscription_status ?? 'INACTIVE',
        // Switched-off sizes still use the allowance, as they do live.
        usage: {
          categories: catalog.categories.length,
          products: catalog.products.length,
          skus: catalog.sizes.length,
          images: catalog.products.filter((product) => demoProductImage(String(product.id))).length,
        },
      },
    })
  }

  return envelope({
    ...DEMO_VENDOR_CONTEXT,
    vendor_id: id,
    subscription: { ...DEMO_VENDOR_CONTEXT.subscription, ...subscription },
  })
}

/** One page of subscription rows, narrowed by the same status parameter as live. */
export function demoVendorSubscriptionsPage(
  page = 0,
  size = 10,
  query: DemoSubscriptionQuery = {},
) {
  consumeDemoFailure()

  const filtered = demoSubscriptions().filter(
    (subscription) => !query.status || subscription.status === query.status,
  )
  const start = page * size

  return envelope({
    result: filtered.slice(start, start + size),
    page_number: page,
    page_size: size,
    total_elements: filtered.length,
    total_pages: Math.max(1, Math.ceil(filtered.length / size)),
    last_page: start + size >= filtered.length,
  })
}

/**
 * The full order, in the shape `/items` returns.
 *
 * Unlike a list row this read does carry `customer_name` and `customer_mobile`, and its
 * total arrives nested under `order_amount` — both differences the mapper depends on.
 */
export function demoVendorOrderDetail(orderId: string, vendorId?: string | number) {
  consumeDemoFailure()

  const order = demoOrders().find((row) => String(row.order_id) === orderId)
  if (!order) return null

  const lines = DEMO_ORDER_ITEMS[orderId] ?? [
    {
      order_item_id: Number(orderId) * 10 + 1,
      sku_id: 501,
      sku_name: 'Fresh Tomatoes',
      size: '1 kg',
      quantity: order.items_count ?? 1,
      list_price: 80,
      sale_price: 70,
      unit_price: 70,
      line_total: 70 * Number(order.items_count ?? 1),
    },
  ]

  const isPickup = order.delivery_method === 'SELF_PICKUP' || order.delivery_method === 'STORE_PICKUP'
  // A sample vendor opened as a managed store shows its own name; every other id keeps the demo vendor's.
  const sampleVendor = vendorId == null ? null : findDemoPlatformVendor(vendorId)

  return envelope({
    order_id: order.order_id,
    vendor_id: sampleVendor?.vendor_id ?? order.vendor_id,
    user_id: order.user_id,
    delivery_date: order.delivery_date,
    customer_name: 'Demo Customer',
    customer_mobile: order.mobile ?? null,
    store_name: sampleVendor?.business_name ?? 'Green Bowl Grocers',
    order_status: order.order_status,
    payment_status: order.payment_status,
    order_type: 'ONE_TIME',
    order_source: 'APP',
    delivery_method: order.delivery_method,
    order_timing_type: order.order_timing_type,
    delivery_slot: isPickup ? 'Morning' : '8:00 AM – 10:00 AM',
    ready_in_minutes: isPickup ? 30 : null,
    notes: String(order.order_id) === '4021' ? 'Leave near the gate if no one answers.' : null,
    delivery_address: {
      id: 2412,
      type: 'HOME',
      address: {
        address1: '12 Market Road',
        address2: 'Near the bus stand',
        city: 'Mirdoddi',
        district: 'Siddipet',
        state: 'Telangana',
        zipCode: '502108',
      },
    },
    order_amount: {
      items_count: order.items_count,
      gross_amount: order.gross_amount,
      discount: order.discount,
      delivery_charges: order.delivery_charges,
      service_charge: 0,
      tax_amount: 0,
      amount: order.amount,
    },
    order_items: lines,
  })
}

/**
 * Vendor insight counts, derived from the demo orders so they cannot disagree with the list.
 *
 * **Zero-valued statuses are omitted**, exactly as the backend omits them — a status with no
 * orders has no key at all, not a key holding `0`. This was watched appearing and
 * disappearing on the live API within one session, so a consumer that forgets `?? 0` reads
 * `undefined`.
 *
 * `payment_dues` is present because the backend sends it. It is not mapped: the figure
 * counts cancelled orders and never decreases.
 */
export function demoVendorInsights() {
  consumeDemoFailure()

  const counts: Record<string, number> = {}
  for (const order of demoOrders()) {
    const status = String(order.order_status ?? '').toLowerCase()
    if (!status) continue
    counts[`${status}_count`] = (counts[`${status}_count`] ?? 0) + 1
  }

  const due = demoOrders()
    .filter((order) => order.payment_status === 'DUE')
    .reduce((sum, order) => sum + (typeof order.amount === 'number' ? order.amount : 0), 0)

  return envelope({
    total_customers: 1,
    subscriptions_count: {},
    order_status_count: counts,
    payment_dues: { due_amount: due, paid_amount: 850 },
  })
}

/**
 * The SKU list, in the paginated container `/products/skus` really answers with.
 *
 * A managed store's list leaves out switched-off sizes, as live does. The regular demo vendor's
 * keeps its seeded one, so the Off state can be shown.
 */
export function demoVendorSizes(vendorId: string | number = DEMO_VENDOR_CONTEXT.vendor_id) {
  consumeDemoFailure()

  const rows = demoCatalog(vendorId).sizes
    .filter((size) => size.is_active !== false || !isManagedDemoStore(vendorId))
    .map((size) => ({ ...size }))
  return envelope({
    result: rows,
    page_number: 0,
    page_size: 10,
    total_elements: rows.length,
    total_pages: 1,
    last_page: true,
  })
}

/** The vendor record Settings reads, in the shape `GET /v1/vendors/{id}` answers with. */
export function demoVendorStoreProfile(vendorId: string | number) {
  consumeDemoFailure()
  const id = String(vendorId).trim()
  const platformVendor = findDemoPlatformVendor(id)
  if (platformVendor) {
    const isOpen = platformVendor.status === 'ACTIVE' && platformVendor.approval_status === 'APPROVED'
    const slug = demoStoreSlug(platformVendor.business_name)
    const base = demoProfile()
    const baseAddress = typeof base.business_address === 'object' && base.business_address !== null
      ? (base.business_address as Record<string, unknown>)
      : {}
    return envelope({
      ...base,
      vendor_id: id,
      business_name: platformVendor.business_name,
      business_type: platformVendor.business_type,
      owner_name: platformVendor.owner_name,
      contact_person: platformVendor.owner_name,
      contact_number: platformVendor.contact_number,
      communication_email: `${slug}@example.com`,
      business_address: {
        ...baseAddress,
        zipCode: platformVendor.zip_codes[0] ?? baseAddress.zipCode,
      },
      store_identifier: isOpen ? slug : null,
    })
  }
  return envelope({ ...demoProfile(), vendor_id: id })
}
