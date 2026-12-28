import { describe, expect, it } from 'vitest'
import {
  mapBulkStatusResult,
  mapVendorInsights,
  mapVendorOrderDetail,
  mapVendorOrderPage,
  mapVendorSubscriptionPage,
  mapVendorSizes,
  toDeliveryStatus,
} from './vendor-dashboard'

describe('mapVendorInsights', () => {
  it('survives the bare {} groups a new vendor really gets', () => {
    // Measured against the deployed API for user 10603: empty groups come back as `{}`,
    // not as zeroed keys, so reaching for `.delivered_count` directly throws or yields
    // undefined.
    const insights = mapVendorInsights({
      data: {
        total_customers: 0,
        subscriptions_count: {},
        order_status_count: {},
        payment_dues: {},
      },
    })

    expect(insights.totalCustomers).toBe(0)
    expect(insights.ordersByStatus).toEqual({})
  })

  it('reads the counts that are present without inventing the ones that are not', () => {
    const insights = mapVendorInsights({
      data: {
        total_customers: 27,
        order_status_count: { delivered_count: 4, scheduled_count: 8 },
        payment_dues: { due_amount: 1466, paid_amount: 231 },
      },
    })

    expect(insights.ordersByStatus).toEqual({ DELIVERED: 4, SCHEDULED: 8 })
    expect(insights.ordersByStatus.PENDING).toBeUndefined()
  })

  it('drops payment dues even when the backend sends them', () => {
    // `due_amount` counts cancelled orders and cannot decrease — creating one order and
    // cancelling it raised the live figure and it never came back down. Leaving it off the
    // view model is what stops a screen labelling it "money owed".
    const insights = mapVendorInsights({
      data: { payment_dues: { due_amount: 1466, paid_amount: 231 } },
    })

    expect(insights).not.toHaveProperty('dueAmount')
    expect(insights).not.toHaveProperty('paidAmount')
  })

  it('does not fall over on a response with no data at all', () => {
    expect(mapVendorInsights(null).ordersByStatus).toEqual({})
  })
})

describe('toDeliveryStatus', () => {
  it('accepts every state in the contract enum', () => {
    for (const status of ['PENDING', 'SCHEDULED', 'IN_PROCESS', 'SHIPPED', 'DELIVERED', 'CANCELLED']) {
      expect(toDeliveryStatus(status)).toBe(status)
    }
  })

  it('keeps a status this build does not know', () => {
    expect(toDeliveryStatus(' out_for_delivery ')).toBe('OUT_FOR_DELIVERY')
    expect(toDeliveryStatus('accepted')).toBe('ACCEPTED')
  })

  it('reads a missing or blank status as PENDING', () => {
    for (const value of [undefined, null, '', '  ', {}]) expect(toDeliveryStatus(value)).toBe('PENDING')
  })
})

describe('mapVendorOrderPage', () => {
  it('reads the paginated container the orders endpoint really returns', () => {
    // Measured shape: `{result: [], page_number, page_size, total_elements, ...}`.
    const page = mapVendorOrderPage({
      data: { result: [], page_number: 0, page_size: 5, total_elements: 0, total_pages: 0, last_page: true },
    })

    expect(page.orders).toEqual([])
    expect(page.totalElements).toBe(0)
    expect(page.lastPage).toBe(true)
  })

  it('maps a row onto the two independent status axes', () => {
    const page = mapVendorOrderPage({
      data: {
        result: [
          {
            order_id: 5001,
            customer_name: 'Asha',
            order_status: 'DELIVERED',
            payment_status: 'DUE',
            delivery_date: '2026-09-02',
            order_amount: { amount: 450 },
          },
        ],
        page_number: 0,
        total_pages: 1,
        total_elements: 1,
        last_page: true,
      },
    })

    const [order] = page.orders
    // Delivered but unpaid is a real state the old single-status UI could not express.
    expect(order.deliveryStatus).toBe('DELIVERED')
    expect(order.paymentStatus).toBe('DUE')
    expect(order.total).toBe(450)
    expect(order.id).toBe('5001')
  })

  it('accepts a bare array, since sibling endpoints answer that way', () => {
    const page = mapVendorOrderPage({ data: [{ order_id: 1, order_status: 'PENDING' }] })
    expect(page.orders).toHaveLength(1)
  })

  it('reads the flat amount a live list row actually carries', () => {
    // The measured 15-key row has `amount`, not a nested `order_amount`. Reading the nested
    // shape first mapped every live row's total to null while demo looked correct.
    const page = mapVendorOrderPage({
      data: { result: [{ order_id: 8001, amount: 220, order_status: 'SCHEDULED' }] },
    })

    expect(page.orders[0].total).toBe(220)
  })

  it('keeps a real zero apart from a missing amount', () => {
    const page = mapVendorOrderPage({
      data: {
        result: [
          { order_id: 1, amount: 0, order_status: 'SCHEDULED' },
          { order_id: 2, order_status: 'SCHEDULED' },
        ],
      },
    })

    // A free order and an unknown total must not render the same way.
    expect(page.orders[0].total).toBe(0)
    expect(page.orders[1].total).toBeNull()
  })

  it('takes the mobile as contact identity without pretending it is a name', () => {
    // A live list row has `mobile` and no `customer_name`. Collapsing them would print a
    // phone number where the vendor expects a person.
    const page = mapVendorOrderPage({
      data: { result: [{ order_id: 9001, mobile: '9000000001', order_status: 'PENDING' }] },
    })

    expect(page.orders[0].customerMobile).toBe('9000000001')
    expect(page.orders[0].customerName).toBeNull()
  })

  it('reads the unit count a list row carries, and leaves an absent one unknown', () => {
    // `items_count` sums quantities: 7 units across 5 lines reads 7, not 5.
    const page = mapVendorOrderPage({
      data: {
        result: [
          { order_id: 1, items_count: 7, order_status: 'PENDING' },
          { order_id: 2, order_status: 'PENDING' },
        ],
      },
    })

    expect(page.orders[0].itemCount).toBe(7)
    expect(page.orders[1].itemCount).toBeNull()
  })

  it('exposes no placed-at field, because no order read carries one', () => {
    const page = mapVendorOrderPage({
      data: { result: [{ order_id: 3, order_status: 'PENDING', created_date: '2026-09-04' }] },
    })

    expect(page.orders[0]).not.toHaveProperty('placedAt')
  })
})

describe('mapVendorSubscriptionPage', () => {
  it('maps the paginated envelope and every field the vendor list read carries', () => {
    const page = mapVendorSubscriptionPage({
      timestamp: '2026-09-08T12:00:00Z',
      success: true,
      status: 200,
      data: {
        result: [
          {
            sub_id: 1102,
            mobile: '9000000001',
            customer_id: 17001,
            sku_name: 'Fresh Tomatoes — 1 kg',
            quantity: 2,
            frequency: 'WEEKLY',
            delivery_mode: 'HOME_DELIVERY',
            payment_type: 'CASH',
            start_date: '2026-09-01',
            next_delivery: '2026-09-15',
            status: 'ACTIVE',
          },
        ],
        page_number: 2,
        page_size: 10,
        total_elements: 24,
        total_pages: 3,
        last_page: true,
      },
    })

    expect(page).toEqual({
      subscriptions: [
        {
          id: '1102',
          mobile: '9000000001',
          customerId: '17001',
          skuName: 'Fresh Tomatoes — 1 kg',
          quantity: 2,
          frequency: 'WEEKLY',
          deliveryMode: 'HOME_DELIVERY',
          paymentType: 'CASH',
          startDate: '2026-09-01',
          nextDelivery: '2026-09-15',
          status: 'ACTIVE',
        },
      ],
      page: 2,
      totalPages: 3,
      totalElements: 24,
      lastPage: true,
    })
  })

  it('keeps missing values unknown and preserves statuses now present in live data', () => {
    const page = mapVendorSubscriptionPage({
      data: {
        result: [{ sub_id: 1103, quantity: null, status: 'CANCELLED' }],
        total_elements: 1,
      },
    })

    expect(page.subscriptions[0].quantity).toBeNull()
    expect(page.subscriptions[0].status).toBe('CANCELLED')
    expect(page.lastPage).toBe(false)
  })
})

describe('mapVendorOrderDetail', () => {
  it('flattens the nested address and the line items', () => {
    const detail = mapVendorOrderDetail({
      data: {
        order_id: 7,
        customer_name: 'Asha',
        customer_mobile: '9912149049',
        order_status: 'IN_PROCESS',
        payment_status: 'PAID',
        delivery_address: {
          address: { address1: 'Survey No#190', city: 'Mirdoddi', state: 'Telangana', zipCode: '502108' },
        },
        order_items: [
          { order_item_id: 11, sku_name: 'Jagruthi Weekly', size: 'Yearly', quantity: 2, line_total: 1700 },
        ],
      },
    })

    expect(detail.deliveryAddress).toBe('Survey No#190, Mirdoddi, Telangana, 502108')
    expect(detail.lines).toHaveLength(1)
    expect(detail.lines[0]).toMatchObject({ name: 'Jagruthi Weekly', quantity: 2, amount: 1700 })
  })

  it('maps store, delivery slot, fulfillment, ready time, and notes from the items read', () => {
    const detail = mapVendorOrderDetail({
      data: {
        order_id: 88,
        store_name: 'Green Bowl Grocers',
        delivery_date: '2026-09-10',
        delivery_method: 'HOME_DELIVERY',
        order_timing_type: 'FIXED_WINDOW',
        delivery_slot: '6:00 AM - 8:00 AM',
        ready_in_minutes: 30,
        notes: 'Ring the side bell',
        order_status: 'SCHEDULED',
      },
    })

    expect(detail.storeName).toBe('Green Bowl Grocers')
    expect(detail.deliveryMethod).toBe('HOME_DELIVERY')
    expect(detail.orderTimingType).toBe('FIXED_WINDOW')
    expect(detail.deliverySlot).toBe('6:00 AM - 8:00 AM')
    expect(detail.readyInMinutes).toBe(30)
    expect(detail.notes).toBe('Ring the side bell')
  })

  it('falls back to pickup_slot or delivery_window bounds for deliverySlot and keeps absent optionals null', () => {
    const pickup = mapVendorOrderDetail({
      data: { order_id: 89, pickup_slot: 'Evening', notes: '   ' },
    })
    expect(pickup.deliverySlot).toBe('Evening')
    expect(pickup.notes).toBeNull()
    expect(pickup.storeName).toBeNull()
    expect(pickup.deliveryMethod).toBeNull()
    expect(pickup.orderTimingType).toBeNull()
    expect(pickup.readyInMinutes).toBeNull()

    const windowed = mapVendorOrderDetail({
      data: {
        order_id: 90,
        delivery_window_start: '09:00',
        delivery_window_end: '12:00',
      },
    })
    expect(windowed.deliverySlot).toBe('09:00 – 12:00')
  })
})

describe('mapVendorOrderDetail charges', () => {
  it('reads each charge the response carried, and none it did not', () => {
    const detail = mapVendorOrderDetail({
      data: {
        order_id: 7,
        order_amount: {
          items_count: 3,
          gross_amount: 320,
          discount: 30,
          delivery_charges: 30,
          amount: 320,
        },
      },
    })

    expect(detail.charges).toEqual({
      gross: 320,
      discount: 30,
      deliveryCharges: 30,
      // Absent from the response. Deriving it from `amount - gross + discount` would put a
      // number on the vendor's screen that the backend never sent.
      serviceCharge: null,
      tax: null,
    })
  })

  it('keeps a zero charge distinct from an absent one', () => {
    const detail = mapVendorOrderDetail({
      data: { order_id: 8, order_amount: { discount: 0, amount: 100 } },
    })

    expect(detail.charges.discount).toBe(0)
    expect(detail.charges.deliveryCharges).toBeNull()
  })
})

describe('mapBulkStatusResult', () => {
  it('reads a refused transition out of the HTTP 200 that reports it', () => {
    // This is the whole reason the mapper exists. The envelope says success: true.
    const result = mapBulkStatusResult({
      timestamp: '2026-09-06T10:00:00Z',
      success: true,
      status: 200,
      data: {
        success_count: 0,
        failed_orders: [
          { order_id: 1931, reason: 'Please check the input request and try again.' },
        ],
      },
    })

    expect(result.successCount).toBe(0)
    expect(result.failed).toEqual([
      { orderId: '1931', reason: 'Please check the input request and try again.' },
    ])
  })

  it('reads an accepted transition', () => {
    const result = mapBulkStatusResult({ data: { success_count: 1, failed_orders: [] } })

    expect(result.successCount).toBe(1)
    expect(result.failed).toEqual([])
  })

  it('fails closed on a response it cannot read', () => {
    // Not "assume the ids we sent all succeeded". An unreadable answer is not a success.
    expect(mapBulkStatusResult({ data: {} }).successCount).toBe(0)
    expect(mapBulkStatusResult(null).successCount).toBe(0)
    expect(mapBulkStatusResult({ data: { failed_orders: 'nope' } }).failed).toEqual([])
  })
})

describe('mapVendorSizes', () => {
  it('shows the quantity alongside the unit from the new SKU list', () => {
    expect(mapVendorSizes({ data: [{
      sku_id: 4021, vendor_product_id: 900, price_id: 8021,
      sku_name: 'Milk', quantity_value: 0.5, unit: 'L', list_price: 60, sale_price: 55,
    }] })[0]).toMatchObject({ skuId: '4021', priceId: '8021', size: '0.5 L' })
  })

  it('maps the real SKU payload, keeping the price id an edit needs', () => {
    // Recorded from vendor 96 on the deployed API.
    const sizes = mapVendorSizes({
      data: {
        result: [
          {
            vendor_product_id: 111,
            sku_id: 756,
            sku_name: 'Jagruthi Weekly-Yearly Subscription',
            sku_size: 'Yearly Subscription',
            is_active: true,
            price_id: 58,
            list_price: 1000,
            sale_price: 850,
          },
        ],
        page_number: 0,
        last_page: true,
      },
    })

    expect(sizes).toHaveLength(1)
    // Without `price_id` there is no way to write a price at all.
    expect(sizes[0].priceId).toBe('58')
    expect(sizes[0]).toMatchObject({ skuId: '756', listPrice: 1000, salePrice: 850, active: true })
  })

  it('drops a row with no SKU id rather than rendering a size that cannot be edited', () => {
    expect(mapVendorSizes({ data: { result: [{ sku_name: 'Orphan' }] } })).toEqual([])
  })
})
