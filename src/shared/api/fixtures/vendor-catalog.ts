/**
 * Demo-mode catalog for setup: the sample platform catalog, and one store's categories, products
 * and sizes. State lives in `./demo-state` and `./platform-catalog`; these functions answer and
 * refuse as the backend does, in wire shape, so the services' mappers are the same in both modes.
 */

import { ApiError } from '@mithra/api-client'
import { mapSkuMeasurement } from '../mappers/sku-measurement'
import type { AssignCategoriesRequest, AssignProductsRequest, SkuCreateRequest } from '../mappers/vendor-onboarding'
import {
  addDemoCategory,
  addDemoProduct,
  addDemoSize,
  consumeDemoFailure,
  demoCatalog,
  demoPriceFields,
  updateDemoSizeByPriceId,
  type DemoCatalog,
} from './demo-state'
import { DEMO_MEASUREMENTS, DEMO_PLATFORM_CATEGORIES, DEMO_PLATFORM_PRODUCTS } from './platform-catalog'
import { findDemoPlatformVendor } from './platform-vendors'

type Row = Record<string, unknown>
type Sort = { sortBy?: string; sortOrder?: string }

const notFound = (message: string) => new ApiError(message, 404, null, undefined, 'not_found')
const refused = (message: string, status = 417) => new ApiError(message, status, null, undefined, 'validation')

const rows = (items: Row[]) => ({ data: items.map((item) => ({ ...item })) })
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const nextPlatformId = (items: { id: number }[]) => Math.max(0, ...items.map((item) => item.id)) + 1

/** By id unless the request asks for the name, as both list endpoints sort. */
function sorted<T extends { id: number; name: string }>(items: T[], { sortBy, sortOrder }: Sort): T[] {
  const direction = sortOrder?.toLowerCase() === 'desc' ? -1 : 1
  return [...items].sort((a, b) =>
    direction * (sortBy === 'name' ? a.name.localeCompare(b.name) : a.id - b.id))
}

/* --- Platform catalog ---------------------------------------------------- */

/** The business types the sample categories name. */
export function demoBusinessTypes(): { id: number; name: string }[] {
  const names = new Map<number, string>()
  for (const { business_type_id, business_type } of DEMO_PLATFORM_CATEGORIES) {
    if (business_type_id !== null && business_type !== null) names.set(business_type_id, business_type)
  }
  return [...names].map(([id, name]) => ({ id, name }))
}

export function demoBusinessTypeRows(query: Sort & { keyword?: string } = {}) {
  consumeDemoFailure()
  const keyword = query.keyword?.trim().toLowerCase() ?? ''
  const matches = demoBusinessTypes().filter((type) => type.name.toLowerCase().includes(keyword))
  return sorted(matches, query).map(({ id, name }) => ({ id, type: name, icon: null, display_order: id }))
}

/** Every platform category. The endpoint has no keyword filter. */
export function demoPlatformCategoryRows(sort: Sort = {}) {
  consumeDemoFailure()
  return sorted(DEMO_PLATFORM_CATEGORIES, sort)
}

export function demoPlatformProductRows(
  categoryId: number,
  query: Sort & { keyword?: string; needs_photo?: boolean; needs_features?: boolean } = {},
) {
  consumeDemoFailure()
  const keyword = query.keyword?.trim().toLowerCase() ?? ''
  return sorted(DEMO_PLATFORM_PRODUCTS.filter((product) =>
    product.category_id === categoryId
    && product.name.toLowerCase().includes(keyword)
    && (!query.needs_photo || !product.image_path)
    && (!query.needs_features || !Object.keys(product.features_map ?? {}).length)), query)
    .map((product) => ({
      ...product,
      measurement_name: DEMO_MEASUREMENTS.find((entry) => entry.id === product.measurement_id)?.measurement_type ?? null,
    }))
}

export function createDemoPlatformCategory(body: Row) {
  const name = String(body.name)
  if (DEMO_PLATFORM_CATEGORIES.some((category) => sameText(category.name, name))) {
    throw new ApiError('Category with the same name already exists', 409, null, '/v1/categories/', 'client')
  }
  const id = nextPlatformId(DEMO_PLATFORM_CATEGORIES)
  DEMO_PLATFORM_CATEGORIES.push({
    id,
    name,
    business_type: null,
    business_type_id: null,
    image_path: null,
    description: typeof body.description === 'string' ? body.description : null,
    icon: typeof body.icon === 'string' ? body.icon : null,
  })
  return { data: { id } }
}

export function createDemoPlatformProduct(categoryId: number, body: Row) {
  if (!DEMO_PLATFORM_CATEGORIES.some((category) => category.id === categoryId)) throw notFound('Category not found')
  const name = String(body.name)
  if (DEMO_PLATFORM_PRODUCTS.some((product) => product.category_id === categoryId && sameText(product.name, name))) {
    throw refused('Product with the same name already exists in this category', 400)
  }
  const id = nextPlatformId(DEMO_PLATFORM_PRODUCTS)
  DEMO_PLATFORM_PRODUCTS.push({
    id,
    name,
    description: String(body.description),
    category_id: categoryId,
    image_path: null,
    features_map: null,
    measurement_id: Number(body.measurement_unit_id),
  })
  return { data: { id } }
}

/* --- One store's categories and products --------------------------------- */

export function demoVendorCategories(vendorId: string | number) {
  consumeDemoFailure()
  return rows(demoCatalog(vendorId).categories)
}

export function demoVendorProducts(vendorId: string | number) {
  consumeDemoFailure()
  return rows(demoCatalog(vendorId).products)
}

/** Adds categories. One already assigned refuses the whole request, as live does. */
export function assignDemoCategories(vendorId: string | number, body: AssignCategoriesRequest) {
  const catalog = demoCatalog(vendorId)
  const categories = (body.category_ids ?? []).map((id) => {
    const category = DEMO_PLATFORM_CATEGORIES.find((entry) => entry.id === id)
    if (!category) throw notFound('Category not found')
    return category
  })
  const held = categories.filter((category) => catalog.categories.some((row) => row.ref_id === category.id))
  if (held.length) {
    throw refused(`The following categories are already assigned: ${held.map((category) => category.name).join(', ')}`)
  }
  for (const category of categories) addDemoCategory(catalog, category)
}

/** Adds one category's products. `category_id` is the platform id; a product already held is left as it is. */
export function assignDemoProducts(vendorId: string | number, body: AssignProductsRequest) {
  const catalog = demoCatalog(vendorId)
  if (!catalog.categories.some((row) => row.ref_id === body.category_id)) {
    throw refused('Invalid vendor category id', 400)
  }
  const products = (body.selected_products ?? []).map(({ product_id }) => {
    const product = DEMO_PLATFORM_PRODUCTS.find((entry) =>
      entry.id === product_id && entry.category_id === body.category_id)
    if (!product) throw notFound('Product not found')
    return product
  })
  for (const product of products) {
    if (!catalog.products.some((row) => row.ref_id === product.id)) addDemoProduct(catalog, product)
  }
}

/* --- One store's sizes ---------------------------------------------------- */

/** The SKU list setup reads: switched-off sizes are left out, whatever the store. */
export function demoVendorSkus(vendorId: string | number) {
  consumeDemoFailure()
  return rows(demoCatalog(vendorId).sizes.filter((size) => size.is_active !== false))
}

/** One size by id, switched off or not, as its own read and its price read answer. */
export function demoVendorSku(vendorId: string | number, skuId: number): { info: Row; price: Row } | null {
  consumeDemoFailure()
  const size = demoCatalog(vendorId).sizes.find((row) => row.sku_id === skuId)
  if (!size) return null
  const { vendor_product_id, sku_name, price_id, list_price, sale_price, ...info } = size
  return {
    info: { data: { ...info, product_id: vendor_product_id, name: sku_name } },
    price: { data: { price_id, sku_id: skuId, list_price, sale_price } },
  }
}

/** Whether the product already has this quantity and unit; a switched-off size still holds its own. */
function holdsSize(catalog: DemoCatalog, productId: unknown, quantity: number, unit: string, exceptSkuId?: number) {
  return catalog.sizes.some((row) => {
    const held = mapSkuMeasurement(row)
    return row.vendor_product_id === productId && row.sku_id !== exceptSkuId
      && held.quantity === quantity && sameText(held.unit, unit)
  })
}

function assertQuantity(quantity: unknown): asserts quantity is number {
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) {
    throw refused('Quantity must be greater than 0', 400)
  }
}

/** Creates every size in the request or none of them. A store under review is refused, as live refuses it. */
export function createDemoSizes(vendorId: string | number, body: SkuCreateRequest) {
  const catalog = demoCatalog(vendorId)
  const vendor = findDemoPlatformVendor(vendorId)
  if (vendor?.approval_status === 'PENDING' && vendor.status !== 'INACTIVE') {
    throw refused('Unable to create a new sku.')
  }
  const product = catalog.products.find((row) => row.id === body.product_id)
  if (!product) throw notFound('Product not found')

  const draft: DemoCatalog = { ...catalog, sizes: [...catalog.sizes] }
  for (const price of body.price_list ?? []) {
    const unit = String(price.unit ?? '')
    assertQuantity(price.quantity_value)
    if (holdsSize(draft, product.id, price.quantity_value, unit)) throw refused('Unable to create a new sku.')
    addDemoSize(draft, product, {
      quantity: price.quantity_value,
      unit,
      listPrice: Number(price.list_price),
      salePrice: Number(price.sale_price),
      active: body.is_active !== false,
    })
  }
  catalog.sizes = draft.sizes
  catalog.nextId = draft.nextId
}

export function patchDemoSize(
  vendorId: string | number,
  skuId: number,
  body: { quantity_value?: number; unit?: string; is_active?: boolean },
) {
  const catalog = demoCatalog(vendorId)
  const size = catalog.sizes.find((row) => row.sku_id === skuId)
  if (!size) throw notFound('Size not found')
  if (body.quantity_value !== undefined && body.unit !== undefined) {
    assertQuantity(body.quantity_value)
    if (holdsSize(catalog, size.vendor_product_id, body.quantity_value, body.unit, skuId)) {
      throw refused('This product already has a size with that quantity and unit.')
    }
    const label = `${body.quantity_value} ${body.unit}`
    const suffix = `-${mapSkuMeasurement(size).size}`
    const name = String(size.sku_name)
    Object.assign(size, {
      sku_name: name.endsWith(suffix) ? `${name.slice(0, -suffix.length)}-${label}` : name,
      sku_size: label,
      quantity_value: body.quantity_value,
      unit: body.unit,
    })
  }
  if (body.is_active !== undefined) size.is_active = body.is_active
}

/** PUT /v1/sku/price/{price_id}: reprices the size `skuId` through its price record, or answers 404. */
export function updateDemoSizePrice(priceId: string | number, skuId: string | number, listPrice: number, salePrice: number) {
  if (!updateDemoSizeByPriceId(String(priceId), demoPriceFields(listPrice, salePrice), String(skuId))) {
    throw new ApiError('No such price record.', 404, null, `/v1/sku/price/${priceId}`, 'not_found')
  }
}

export function deleteDemoSize(vendorId: string | number, skuId: number) {
  const catalog = demoCatalog(vendorId)
  const index = catalog.sizes.findIndex((row) => row.sku_id === skuId)
  if (index === -1) throw notFound('Size not found')
  catalog.sizes.splice(index, 1)
}
