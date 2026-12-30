import type { CartLine } from '@/modules/storefront/types'
import { reverseGeocode as lookupAreaFromCoords } from '@/shared/lib/customer-location'
import { isLiveApi } from '../mode'
import {
  asNumericId,
  CUSTOMER_ORDER_HISTORY_PAGE_SIZE,
  extractAddressId,
  mapCreateOrderFromCartBody,
  mapCustomerOrderDetail,
  mapCustomerOrderHistoryPage,
  mapNameAndAddressRequest,
  mapPlacedOrder,
  parseLocationParts,
} from '../mappers/storefront-order'
import { ordersService as apiOrdersService, usersService, type OpenEnum } from '@mithra/api-client'

export type CustomerOrderItem = {
  name: string
  qty: number
  itemId?: string
  imageUrl?: string
  size?: string
  unitPrice?: number
  listPrice?: number
  lineTotal?: number
  discount?: number
}

export type CustomerOrderBill = {
  itemsCount: number
  grossAmount: number
  orderSubTotal: number
  discount: number
  deliveryCharges: number
  serviceCharge: number
  taxAmount: number
  amount: number
}

export type CustomerOrder = {
  id: string
  storeId?: string
  storeName: string
  total: number
  status: OpenEnum<'placed' | 'preparing' | 'on_the_way' | 'delivered'>
  placedAt: string
  items: CustomerOrderItem[]
  addressId?: number
  paymentStatus?: string
  deliveryDate?: string
  deliveryMethod?: string
  pickupStoreId?: string
  pickupSlot?: string
  readyInMinutes?: number
  notes?: string
  customerName?: string
  customerMobile?: string
  addressLine?: string
  bill?: CustomerOrderBill
}

export type PlaceOrderInput = {
  storeId: string
  storeName: string
  address: string
  phone: string
  note?: string
  lines: CartLine[]
  deliveryFee: number
  total: number
  userId?: string
  userName?: string
  addressId?: string | number | null
  lat?: number | null
  lng?: number | null
  city?: string | null
  country?: string | null
  zipCode?: string | null
  address1?: string | null
  address2?: string | null
  district?: string | null
  state?: string | null
  deliveryMethod?: string | null
  deliveryDate?: string | null
  orderTimingType?: string | null
  paymentTypeId?: string | null
  pickupAddressId?: string | number | null
  pickupSlot?: string | null
}

const ORDERS_KEY = 'md-customer-orders'
const SCHEDULED_TIMING = new Set(['FIXED_WINDOW', 'CUSTOMER_SELECT_DATE', 'PREDEFINED_DAYS'])

function mapOrderItems(lines: CartLine[]): CustomerOrderItem[] {
  return lines.map((line) => ({
    name: line.name,
    qty: line.qty,
    itemId: line.itemId,
    imageUrl: line.imageUrl,
  }))
}

function readDemoOrders(): CustomerOrder[] {
  try {
    return JSON.parse(localStorage.getItem(ORDERS_KEY) ?? '[]') as CustomerOrder[]
  } catch {
    return []
  }
}

function writeDemoOrders(orders: CustomerOrder[]) {
  localStorage.setItem(ORDERS_KEY, JSON.stringify(orders))
}

async function fillCheckoutAddress(input: PlaceOrderInput) {
  const parsed = parseLocationParts(input.address)
  let city = input.city?.trim() || parsed.city
  let zipCode = input.zipCode?.trim() || parsed.zipCode
  const country = input.country?.trim() || parsed.country || 'India'
  const lat = input.lat
  const lng = input.lng

  if ((!city || !zipCode) && lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
    try {
      const area = await lookupAreaFromCoords(lat, lng)
      const areaZip = /^\d{6}$/.test(area.serviceArea)
        ? area.serviceArea
        : area.label.match(/\b(\d{6})\b/)?.[1]
      const areaCity = area.label.replace(/\b\d{6}\b/g, '').trim()
      city = city || (areaCity && !/^\d{6}$/.test(areaCity) ? areaCity : undefined)
      zipCode = zipCode || areaZip
    } catch {
      // Mapper rejects with a customer-facing message if city/pin are still missing.
    }
  }

  return {
    name: input.userName,
    location: input.address,
    lat,
    lng,
    city,
    country,
    zipCode,
    address1: input.address1,
    address2: input.address2,
    district: input.district,
    state: input.state,
  }
}

function hasCheckoutPin(input: PlaceOrderInput) {
  return (
    Boolean(input.address.trim()) &&
    input.lat != null &&
    input.lng != null &&
    Number.isFinite(input.lat) &&
    Number.isFinite(input.lng)
  )
}

async function saveCheckoutAddress(
  userId: number,
  input: PlaceOrderInput,
  setAsDefault = true,
) {
  const saved = await patchCheckoutAddress(userId, input, setAsDefault)
  const fromSave = extractAddressId(saved)
  if (fromSave) return fromSave
  const refreshed = await usersService.get(userId)
  return extractAddressId(refreshed)
}

async function patchCheckoutAddress(
  userId: number,
  input: PlaceOrderInput,
  setAsDefault: boolean,
) {
  const filled = await fillCheckoutAddress(input)
  return usersService.patchProfile(userId, mapNameAndAddressRequest(filled), {
    params: { setAsDefault },
  })
}


export async function updateCustomerDeliveryAddress(input: {
  userId: string | number
  name: string
  location: string
  lat: number
  lng: number
  city: string
  country?: string | null
  zipCode: string
  state: string
  district?: string | null
  address1: string
  address2?: string | null
  setAsDefault?: boolean
}): Promise<number | null> {
  const userId = asNumericId(input.userId)
  if (!userId) return null
  if (!isLiveApi()) return null

  // No profile read when the save answers without an id: it would hold the editor open after a
  // successful save, and it prefers the default address over this one. Placing the order saves
  // the address again and resolves the id there.
  const saved = await patchCheckoutAddress(
    userId,
    {
      storeId: '',
      storeName: '',
      address: input.location,
      phone: '',
      lines: [],
      deliveryFee: 0,
      total: 0,
      userName: input.name,
      lat: input.lat,
      lng: input.lng,
      city: input.city,
      country: input.country,
      zipCode: input.zipCode,
      state: input.state,
      district: input.district,
      address1: input.address1,
      address2: input.address2,
    },
    input.setAsDefault ?? false,
  )
  return extractAddressId(saved)
}

async function resolveAddressId(input: PlaceOrderInput): Promise<number | null> {
  const userId = asNumericId(input.userId)
  if (!userId) return null

  // Write the pin just confirmed. Reusing an older profile id keeps a previous
  // city on the order, such as Mirdoddi, Telangana.
  if (hasCheckoutPin(input)) {
    const savedId = await saveCheckoutAddress(userId, input)
    if (savedId) return savedId
  }

  const existing = asNumericId(input.addressId)
  if (existing) return existing

  const profile = await usersService.get(userId)
  const fromProfile = extractAddressId(profile)
  if (fromProfile) return fromProfile

  if (hasCheckoutPin(input)) return null
  return saveCheckoutAddress(userId, input)
}

/** The signed-in customer's saved profile, as the backend sends it; `null` in demo mode. */
export async function getCustomerProfile(userId: string): Promise<unknown> {
  if (!isLiveApi()) return null
  return usersService.get(userId)
}

export async function placeOrder(input: PlaceOrderInput): Promise<CustomerOrder> {
  if (!isLiveApi()) {
    await new Promise((r) => setTimeout(r, 400))
    const order: CustomerOrder = {
      id: `ORD-${Date.now().toString().slice(-6)}`,
      storeId: input.storeId,
      storeName: input.storeName,
      total: input.total,
      status: 'placed',
      placedAt: new Date().toISOString(),
      items: mapOrderItems(input.lines),
    }
    writeDemoOrders([order, ...readDemoOrders()])
    return order
  }

  const method = input.deliveryMethod?.trim().toUpperCase()
  const isPickup = method === 'STORE_PICKUP'
  const addressId = isPickup ? null : await resolveAddressId(input)

  if (!isPickup && !addressId) {
    throw new Error(
      asNumericId(input.userId)
        ? 'Could not save your delivery address. Pin the location again and try placing the order.'
        : 'Sign in to place this order.',
    )
  }

  const timing = input.orderTimingType?.trim().toUpperCase() ?? ''
  if (SCHEDULED_TIMING.has(timing) && !input.deliveryDate?.trim()) {
    throw new Error('Choose a delivery date to continue.')
  }

  if (isPickup && !input.pickupSlot?.trim()) {
    throw new Error('Choose a pickup time to continue.')
  }

  const body = mapCreateOrderFromCartBody({
    vendorId: input.storeId,
    deliveryMethod: input.deliveryMethod,
    addressId,
    deliveryDate: input.deliveryDate,
    orderTimingType: input.orderTimingType,
    paymentTypeId: input.paymentTypeId,
    notes: input.note,
    pickupAddressId: input.pickupAddressId,
    pickupSlot: input.pickupSlot,
  })

  const res = await apiOrdersService.createFromCart(body)
  const placed = mapPlacedOrder(res, {
    storeId: input.storeId,
    storeName: input.storeName,
    total: input.total,
  })

  return {
    ...placed,
    items: mapOrderItems(input.lines),
    addressId: body.address_id,
  }
}

export type CustomerOrderHistoryPage = {
  orders: CustomerOrder[]
  pageNumber: number
  pageSize: number
  totalElements: number | null
  totalPages: number | null
  lastPage: boolean
}

function emptyHistoryPage(page = 0, size = CUSTOMER_ORDER_HISTORY_PAGE_SIZE): CustomerOrderHistoryPage {
  return {
    orders: [],
    pageNumber: page,
    pageSize: size,
    totalElements: 0,
    totalPages: 0,
    lastPage: true,
  }
}

function demoHistoryPage(page: number, size: number): CustomerOrderHistoryPage {
  const all = readDemoOrders().map((order) => ({
    ...order,
    storeName:
      order.storeName ||
      (order as { restaurantName?: string }).restaurantName ||
      'Store',
  }))
  const start = Math.max(0, page) * size
  const orders = all.slice(start, start + size)
  return {
    orders,
    pageNumber: page,
    pageSize: size,
    totalElements: all.length,
    totalPages: Math.max(1, Math.ceil(all.length / size) || 1),
    lastPage: start + orders.length >= all.length,
  }
}

const historyPageByKey = new Map<string, Promise<CustomerOrderHistoryPage>>()

/** One page of GET /v1/users/{id}/orders/history/paged (`page` + `size`). */
export async function listMyOrdersPage(
  userId?: string,
  page = 0,
  size = CUSTOMER_ORDER_HISTORY_PAGE_SIZE,
): Promise<CustomerOrderHistoryPage> {
  const pageNumber = Math.max(0, Math.floor(page))
  const pageSize = Math.max(1, Math.floor(size))

  if (!isLiveApi()) {
    await new Promise((r) => setTimeout(r, 200))
    return demoHistoryPage(pageNumber, pageSize)
  }

  if (!userId) return emptyHistoryPage(pageNumber, pageSize)

  const key = `${userId}:${pageNumber}:${pageSize}`
  const existing = historyPageByKey.get(key)
  if (existing) return existing

  const pending = apiOrdersService
    .userHistoryPaged(userId, { page: pageNumber, size: pageSize })
    .then(mapCustomerOrderHistoryPage)
    .finally(() => {
      historyPageByKey.delete(key)
    })
  historyPageByKey.set(key, pending)
  return pending
}

export async function listMyOrders(userId?: string): Promise<CustomerOrder[]> {
  const snap = await listMyOrdersPage(userId, 0)
  return snap.orders
}

const detailByKey = new Map<string, Promise<CustomerOrder | null>>()

export async function getMyOrder(
  userId: string | undefined,
  orderId: string,
): Promise<CustomerOrder | null> {
  if (!isLiveApi()) {
    return readDemoOrders().find((order) => order.id === orderId) ?? null
  }

  const uid = asNumericId(userId)
  const oid = asNumericId(orderId)
  if (!uid || !oid) return null

  const key = `${uid}:${oid}`
  const existing = detailByKey.get(key)
  if (existing) return existing

  const pending = apiOrdersService
    .userOrderDetail(uid, oid)
    .then(mapCustomerOrderDetail)
    .finally(() => {
      detailByKey.delete(key)
    })
  detailByKey.set(key, pending)
  return pending
}

export const ordersService = {
  getCustomerProfile,
  placeOrder,
  updateCustomerDeliveryAddress,
  listMyOrders,
  listMyOrdersPage,
  getMyOrder,
}
