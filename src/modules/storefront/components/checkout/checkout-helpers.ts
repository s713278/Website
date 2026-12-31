import { Banknote, CreditCard } from 'lucide-react'
import type { StorefrontCheckoutOptions, StorefrontCheckoutPayment } from '@/shared/api'
import { formatCurrency } from '@/shared/lib/utils'

export const EMPTY_DELIVERY_SLOTS: StorefrontCheckoutOptions['deliverySlots'] = []
export const EMPTY_PAYMENT_OPTIONS: StorefrontCheckoutOptions['paymentOptions'] = []
export const EMPTY_DELIVERY_METHODS: StorefrontCheckoutOptions['deliveryMethods'] = []
export const EMPTY_PICKUP_STORES: StorefrontCheckoutOptions['pickupStores'] = []
export const ADDRESS_NOTE_SAVED = 'Check address and items — delivery will be done here.'
export const ADDRESS_NOTE_EMPTY = 'Add the address — delivery will be done here.'
export const PLACE_ORDER_LABEL = 'Create Order & Send On WhatsApp'
export const PICKUP_SLOTS_MISSING =
  'This store has not configured pickup times yet. Choose home delivery or contact the store.'

export function deliveryMethodLabel(method: StorefrontCheckoutOptions['deliveryMethods'][number]) {
  return method === 'STORE_PICKUP' ? 'Store pickup' : 'Home delivery'
}

export function deliveryMethodHint(
  method: StorefrontCheckoutOptions['deliveryMethods'][number],
  options: StorefrontCheckoutOptions | null,
) {
  if (method === 'STORE_PICKUP') {
    return options?.pickupMessage?.trim() || 'Free · Collect from store'
  }
  if (options?.shippingStrategyType === 'CALCULATED_AFTER_ORDER') {
    return options.deliveryMessage?.trim() || 'Charge confirmed after order'
  }
  const charge = options?.shipping.deliveryCharge
  if (charge != null && charge > 0) {
    const threshold = options?.shipping.freeDeliveryThreshold
    if (threshold != null && threshold > 0) {
      return `${formatCurrency(charge)} · Free above ${formatCurrency(threshold)}`
    }
    return `${formatCurrency(charge)} delivery charge`
  }
  return 'Delivered to your address'
}

export function paymentIcon(type: StorefrontCheckoutPayment['type'] | undefined) {
  return type === 'CASH_ON_DELIVERY' ? Banknote : CreditCard
}

export function checkoutCustomerName(recipient?: string, sessionName?: string) {
  for (const value of [recipient, sessionName]) {
    const name = value?.trim() ?? ''
    if (name && name !== 'User' && name !== 'Vendor') return name
  }
  return undefined
}

export function paymentNote(
  option: { type?: string | null; label?: string | null },
  storeName: string,
) {
  const type = option.type?.trim().toUpperCase()
  const label = option.label?.trim().toUpperCase() ?? ''
  if (type === 'CASH_ON_DELIVERY' || label.includes('CASH')) {
    return `Pay ${storeName} when you receive your order.`
  }
  if (type === 'PRE_PAID' || type === 'ONLINE' || type === 'UPI' || label.includes('UPI')) {
    return `Pay ${storeName} directly using any UPI app, like PhonePe, Google Pay, etc.`
  }
  return undefined
}

export function hasPrepaidDetails(option: StorefrontCheckoutPayment) {
  return Boolean(
    option.details?.upiAccount
    || option.details?.accountHolderName
    || option.details?.qrCode
    || option.details?.paymentNote,
  )
}
