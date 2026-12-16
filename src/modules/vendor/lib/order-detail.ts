import type { VendorOrderDetail } from '@/modules/vendor/types/dashboard'

/** Human-readable label for an order's fulfillment method, or `null` when absent. */
export function deliveryMethodLabel(method: string | null): string | null {
  const trimmed = method?.trim()
  if (!trimmed) return null
  const upper = trimmed.toUpperCase()
  if (upper === 'HOME_DELIVERY') return 'Home delivery'
  if (upper === 'STORE_PICKUP' || upper === 'SELF_PICKUP') return 'Store pickup'
  if (upper === 'BOTH') return 'Delivery or pickup'
  const words = trimmed.replaceAll('_', ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Formats delivery slot / timing detail from the fields the items read actually supplied.
 * Never fabricates a slot when none was returned.
 */
export function deliverySlotLabel(
  order: Pick<VendorOrderDetail, 'deliverySlot' | 'readyInMinutes' | 'orderTimingType'>,
): string | null {
  const parts: string[] = []
  const slot = order.deliverySlot?.trim()
  if (slot) parts.push(slot)
  if (order.readyInMinutes != null && order.readyInMinutes > 0) {
    parts.push(`Ready in ${order.readyInMinutes} min`)
  }
  if (parts.length > 0) return parts.join(' · ')
  if (order.orderTimingType?.trim().toUpperCase() === 'INSTANT') return 'Instant'
  return null
}

/**
 * Resolves the "Back to orders" destination, restoring active search/filter/page state
 * carried from the workspace's Orders list and falling back cleanly on direct visits.
 */
export function resolveOrderBackPath(state: unknown, basePath: string): string {
  const ordersBase = `${basePath}/orders`
  const from = (state as { from?: unknown } | null)?.from
  if (
    typeof from === 'string' &&
    (from === ordersBase || from.startsWith(`${ordersBase}?`) || from.startsWith(`${ordersBase}/`))
  ) {
    return from
  }
  return ordersBase
}
