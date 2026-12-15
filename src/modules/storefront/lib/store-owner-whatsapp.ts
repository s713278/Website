import { whatsappSendHref } from '@/modules/storefront/lib/whatsapp-order'
import type { Store } from '@/modules/storefront/types'

export type StoreOwnerEnquiryId = 'product' | 'order' | 'delivery' | 'other'

export type StoreOwnerEnquiry = {
  id: StoreOwnerEnquiryId
  label: string
  /** One-line hint on the option list. */
  summary: string
  /** Prefill for WhatsApp. The customer can edit it before opening the chat. */
  message: string
}

/** Enquiry options for Chat with the store owner. Wording matches the product story. */
export const STORE_OWNER_ENQUIRIES: readonly StoreOwnerEnquiry[] = [
  {
    id: 'product',
    label: 'Product Enquiry',
    summary: 'Ask about items, sizes, or ingredients',
    message: 'Hi, I would like to know more about your products.',
  },
  {
    id: 'order',
    label: 'Order Enquiry',
    summary: 'Ask about a placed or upcoming order',
    message: 'Hi, I have a question about my order.',
  },
  {
    id: 'delivery',
    label: 'Delivery Enquiry',
    summary: 'Ask about area, timing, or fees',
    message: 'Hi, can you please provide delivery details?',
  },
  {
    id: 'other',
    label: 'Other Enquiry',
    summary: 'Anything else about this store',
    message: 'Hi, I would like to contact you regarding your store.',
  },
]

export function storeOwnerEnquiry(id: StoreOwnerEnquiryId): StoreOwnerEnquiry {
  return STORE_OWNER_ENQUIRIES.find((item) => item.id === id) ?? STORE_OWNER_ENQUIRIES[3]
}

/**
 * Digits-only E.164-ready number from `order_whatsapp_number` (`store.phone`).
 * Null when that number is missing or empty — the floating control stays hidden.
 * Does not fall back to `support_whatsapp_number`.
 */
export function storeOwnerWhatsAppDigits(
  store: Pick<Store, 'phone'> | null | undefined,
): string | null {
  if (!store) return null
  const raw = store.phone?.trim()
  if (!raw) return null
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10) return `91${digits}`
  return digits.length >= 11 ? digits : null
}

/** Readable label for the floating control and panel note. */
export function formatStoreOwnerWhatsAppDisplay(digits: string): string {
  if (digits.length === 12 && digits.startsWith('91')) {
    const local = digits.slice(2)
    return `+91 ${local.slice(0, 5)} ${local.slice(5)}`
  }
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`
  return `+${digits}`
}

/**
 * Opens the owner chat on the right surface for the device.
 * Desktop → WhatsApp Web. Phone → the app handoff.
 */
export function storeOwnerWhatsAppHref(digits: string, message: string): string {
  return whatsappSendHref(digits, message)
}

/**
 * Cart, checkout, and open-order detail use a full-width sticky bar on small screens.
 * Success and the orders list do not. Wide screens keep the resting dock position.
 */
export function storeOwnerWhatsAppNeedsChromeClearance(pathname: string): boolean {
  const path = pathname.split('?')[0] ?? ''
  if (/\/stores\/[^/]+\/cart\/?$/.test(path)) return true
  if (/\/stores\/[^/]+\/checkout\/?$/.test(path)) return true
  if (/\/stores\/[^/]+\/orders\/[^/]+\/success\/?$/.test(path)) return false
  return /\/stores\/[^/]+\/orders\/[^/]+\/?$/.test(path)
}

/** How far to lift the dock on narrow screens so it clears sticky chrome. */
export type StoreOwnerWhatsAppDockClearance = 'rest' | 'cart-bar' | 'action-bar'

/**
 * `action-bar` = tall sticky Total/CTA strip (cart, checkout, order detail).
 * `cart-bar` = thinner Go to Cart pill on catalog screens.
 * Desktop always uses `rest`.
 */
export function storeOwnerWhatsAppDockClearance(input: {
  pathname: string
  /** True when the shop cart bar would show (items in cart for a shopper). */
  cartBarVisible: boolean
}): StoreOwnerWhatsAppDockClearance {
  if (storeOwnerWhatsAppNeedsChromeClearance(input.pathname)) return 'action-bar'
  if (input.cartBarVisible) return 'cart-bar'
  return 'rest'
}

export function storeOwnerWhatsAppShouldLiftOnNarrow(input: {
  pathname: string
  cartBarVisible: boolean
}): boolean {
  return storeOwnerWhatsAppDockClearance(input) !== 'rest'
}
