import { describe, expect, it } from 'vitest'
import { deliveryMethodLabel, deliverySlotLabel, resolveOrderBackPath } from './order-detail'

describe('deliveryMethodLabel', () => {
  it('labels standard fulfillment wire enums cleanly', () => {
    expect(deliveryMethodLabel('HOME_DELIVERY')).toBe('Home delivery')
    expect(deliveryMethodLabel('STORE_PICKUP')).toBe('Store pickup')
    expect(deliveryMethodLabel('SELF_PICKUP')).toBe('Store pickup')
    expect(deliveryMethodLabel('BOTH')).toBe('Delivery or pickup')
  })

  it('returns null for absent or blank values and formats unknown enums gently', () => {
    expect(deliveryMethodLabel(null)).toBeNull()
    expect(deliveryMethodLabel('   ')).toBeNull()
    expect(deliveryMethodLabel('EXPRESS_COURIER')).toBe('Express courier')
  })
})

describe('deliverySlotLabel', () => {
  it('prefers the explicit slot and appends ready time when both exist', () => {
    expect(
      deliverySlotLabel({
        deliverySlot: '8:00 AM – 10:00 AM',
        readyInMinutes: null,
        orderTimingType: 'FIXED_WINDOW',
      }),
    ).toBe('8:00 AM – 10:00 AM')

    expect(
      deliverySlotLabel({
        deliverySlot: 'Morning',
        readyInMinutes: 30,
        orderTimingType: 'CUSTOMER_SELECT_DATE',
      }),
    ).toBe('Morning · Ready in 30 min')
  })

  it('falls back to readyInMinutes or INSTANT timing, and stays null when nothing is set', () => {
    expect(
      deliverySlotLabel({
        deliverySlot: null,
        readyInMinutes: 45,
        orderTimingType: 'INSTANT',
      }),
    ).toBe('Ready in 45 min')

    expect(
      deliverySlotLabel({
        deliverySlot: null,
        readyInMinutes: null,
        orderTimingType: 'INSTANT',
      }),
    ).toBe('Instant')

    expect(
      deliverySlotLabel({
        deliverySlot: null,
        readyInMinutes: null,
        orderTimingType: 'CUSTOMER_SELECT_DATE',
      }),
    ).toBeNull()
  })
})

describe('resolveOrderBackPath', () => {
  it('restores filtered Orders links within the current workspace', () => {
    expect(
      resolveOrderBackPath(
        { from: '/vendor/orders?mobile=9000000001&status=SCHEDULED&page=1&size=10' },
        '/vendor',
      ),
    ).toBe('/vendor/orders?mobile=9000000001&status=SCHEDULED&page=1&size=10')

    expect(
      resolveOrderBackPath(
        { from: '/admin/stores/42/orders?status=IN_PROCESS&page=2&size=3' },
        '/admin/stores/42',
      ),
    ).toBe('/admin/stores/42/orders?status=IN_PROCESS&page=2&size=3')
  })

  it('defaults cleanly on direct visit, cold reload, or out-of-workspace state', () => {
    expect(resolveOrderBackPath(null, '/vendor')).toBe('/vendor/orders')
    expect(resolveOrderBackPath({}, '/admin/stores/42')).toBe('/admin/stores/42/orders')
    expect(resolveOrderBackPath({ from: '/vendor/orders?page=1' }, '/admin/stores/42')).toBe(
      '/admin/stores/42/orders',
    )
    expect(resolveOrderBackPath({ from: '/vendor/orders-other' }, '/vendor')).toBe('/vendor/orders')
  })
})
