import { humanizeCode } from '@/shared/lib/humanize-code'
import type { components, OpenEnum } from '@mithra/api-client'
import { isRecord, type UnknownRecord } from './wire-primitives'
import {
  lenientNumber,
  lenientString,
  lenientStringList,
} from './vendor-onboarding-shared'

export type CheckoutOptionsRequest = components['schemas']['SaveVendorDeliveryConfigRequest']

export type CheckoutDeliveryInput = {
  fulfillmentType: 'HOME_DELIVERY' | 'STORE_PICKUP' | 'BOTH'
  schedulingStrategy: 'FIXED_WINDOW' | 'CUSTOMER_SELECT_DATE' | 'PREDEFINED_DAYS' | 'INSTANT'
  fixedWindow: { minDeliveryDays: number; maxDeliveryDays: number }
  customerSelectDate: {
    minAdvanceBookingDays: number
    maxAdvanceBookingDays: number
    cutoffTime: string
  }
  predefinedDays: { days: string[]; maxOrdersPerDay: number }
  instant: {
    minPrepTimeMinutes: number
    maxPrepTimeMinutes: number
    operatingUntil: string
    orderCutoffTime: string
  }
  shippingStrategy: 'FLAT' | 'ORDER_AMOUNT_THRESHOLD' | 'CALCULATED_AFTER_ORDER'
  shipping: { charge: number; freeDeliveryThreshold: number }
  slots: Array<{ startTime: string; endTime: string }>
  consentTitle: string
  consentText: string
}

export type CheckoutPaymentInput = {
  options: Array<{
    type: CheckoutPaymentSnapshot['type']
    label?: string
    enabled: boolean
    isDefault: boolean
  }>
  details: {
    upiId: string
    upiAccountHolderName: string
    bankAccountHolderName: string
    bankAccountNumber: string
    bankIfscCode: string
    bankName: string
  }
}

const PAYMENT_LABEL: Partial<Record<string, string>> = {
  PRE_PAID: 'UPI',
  ONLINE: 'Bank transfer',
  CASH_ON_DELIVERY: 'Cash on delivery',
}

/**
 * `openapi-typescript` renders Spring's free-form `JsonNode` as `Record<string, never>`,
 * which cannot hold any real value. The generated files must never be hand-edited, so the
 * cast is confined to this one boundary rather than leaking into callers.
 */
type GeneratedJsonNode = NonNullable<CheckoutOptionsRequest['scheduling_config']>

function asJsonNode(value: Record<string, unknown>): GeneratedJsonNode {
  return value as unknown as GeneratedJsonNode
}

function schedulingConfig(input: CheckoutDeliveryInput): Record<string, unknown> {
  if (input.schedulingStrategy === 'FIXED_WINDOW') {
    return {
      min_delivery_days: input.fixedWindow.minDeliveryDays,
      max_delivery_days: input.fixedWindow.maxDeliveryDays,
    }
  }
  if (input.schedulingStrategy === 'CUSTOMER_SELECT_DATE') {
    return {
      min_advance_booking_days: input.customerSelectDate.minAdvanceBookingDays,
      max_advance_booking_days: input.customerSelectDate.maxAdvanceBookingDays,
      cutoff_time: input.customerSelectDate.cutoffTime,
    }
  }
  if (input.schedulingStrategy === 'PREDEFINED_DAYS') {
    return {
      delivery_days: input.predefinedDays.days,
      max_orders_per_day: input.predefinedDays.maxOrdersPerDay,
    }
  }
  return {
    min_prep_time_minutes: input.instant.minPrepTimeMinutes,
    max_prep_time_minutes: input.instant.maxPrepTimeMinutes,
    operating_until: input.instant.operatingUntil,
    order_cutoff_time: input.instant.orderCutoffTime,
  }
}

function mapPaymentDetails(
  type: CheckoutPaymentInput['options'][number]['type'],
  details: CheckoutPaymentInput['details'],
): GeneratedJsonNode | undefined {
  const value = paymentDetails(type, details)
  return value ? asJsonNode(value) : undefined
}

function paymentDetails(
  type: CheckoutPaymentInput['options'][number]['type'],
  details: CheckoutPaymentInput['details'],
): Record<string, string> | undefined {
  if (type === 'PRE_PAID') {
    const upi = details.upiId.trim()
    if (!upi) return undefined
    const holder = details.upiAccountHolderName.trim()
    return { upi_account: upi, ...(holder ? { account_holder_name: holder } : {}) }
  }
  if (type === 'ONLINE') {
    const account = details.bankAccountNumber.trim()
    if (!account) return undefined
    return {
      account_holder_name: details.bankAccountHolderName.trim(),
      account_number: account,
      ifsc_code: details.bankIfscCode.trim(),
      bank_name: details.bankName.trim(),
    }
  }
  return undefined
}

/**
 * Steps 7 and 8 share one payload, and `payment_options` replaces the existing set,
 * so both steps always send the complete current configuration.
 *
 * CALCULATED_AFTER_ORDER takes no charge inputs — the vendor calculates shipping after
 * the order is placed and informs the customer — so it always sends an empty config.
 * A flat charge is expressed as ORDER_AMOUNT_THRESHOLD with a zero threshold, which
 * means nothing is ever free — a genuine flat charge, not a workaround.
 */
export function mapCheckoutOptionsRequest(
  delivery: CheckoutDeliveryInput,
  payments: CheckoutPaymentInput,
): CheckoutOptionsRequest {
  const enabled = payments.options.filter((option) => option.enabled)
  const calculatedAfterOrder = delivery.shippingStrategy === 'CALCULATED_AFTER_ORDER'
  return {
    fulfillment_type: delivery.fulfillmentType,
    // Not a caller's choice: the console has no accept step, so a stored MANUAL_APPROVAL
    // would leave a vendor with orders nothing on screen can move forward.
    order_acceptance_policy: 'AUTO_ACCEPT',
    scheduling_strategy: delivery.schedulingStrategy,
    scheduling_config: asJsonNode(schedulingConfig(delivery)),
    // The generated enum can lag the backend, which now accepts CALCULATED_AFTER_ORDER.
    shipping_strategy_type: (calculatedAfterOrder
      ? 'CALCULATED_AFTER_ORDER'
      : 'ORDER_AMOUNT_THRESHOLD') as CheckoutOptionsRequest['shipping_strategy_type'],
    shipping_config: asJsonNode(
      calculatedAfterOrder
        ? {}
        : {
            delivery_charge: delivery.shipping.charge,
            free_delivery_threshold:
              delivery.shippingStrategy === 'FLAT' ? 0 : delivery.shipping.freeDeliveryThreshold,
          },
    ),
    delivery_slots: delivery.slots
      .filter((slot) => slot.startTime && slot.endTime)
      .map((slot) => `${slot.startTime} - ${slot.endTime}`),
    // Sent even when blank: the backend keeps the saved text for a field it is not sent.
    customer_consent_title: delivery.consentTitle.trim(),
    customer_consent_text: delivery.consentText.trim(),
    payment_options: enabled.map((option, index) => ({
      // The generated enum can lag the backend, which sent any other type we hold.
      type: option.type as NonNullable<CheckoutOptionsRequest['payment_options']>[number]['type'],
      label: PAYMENT_LABEL[option.type] ?? option.label ?? humanizeCode(option.type),
      // The request field is `is_default`; the response echoes it back as `default`.
      is_default: option.isDefault,
      display_order: index + 1,
      details: mapPaymentDetails(option.type, payments.details),
    })),
  }
}

/* -------------------------------------------------------------------------
 * Checkout options read-back
 *
 * `GET /checkout_options` returns considerably more than its five OpenAPI examples
 * show: `payment_options` (with UPI/bank `details`), `order_acceptance_policy`,
 * `delivery_slots` and both consent fields all come back. Verified live against a
 * configured vendor. This is the inverse of `mapCheckoutOptionsRequest`.
 *
 * `order_acceptance_policy` is read and dropped. The console has one policy and always
 * writes it, so a vendor still recorded as MANUAL_APPROVAL resumes normally and is
 * corrected by their next save.
 * ---------------------------------------------------------------------- */

export type CheckoutPaymentSnapshot = {
  type: OpenEnum<'PRE_PAID' | 'ONLINE' | 'CASH_ON_DELIVERY'>
  /** The backend's wording, kept for a method setup has no wording for. */
  label?: string
  isDefault: boolean
  details: Record<string, string>
}

export type CheckoutOptionsSnapshot = {
  fulfillmentType: CheckoutDeliveryInput['fulfillmentType'] | null
  schedulingStrategy: CheckoutDeliveryInput['schedulingStrategy'] | null
  schedulingConfig: UnknownRecord
  /** `delivery_options.shipping_strategy_type`; null when the response omits it. */
  shippingStrategyType: string | null
  shippingConfig: { deliveryCharge: number | null; freeDeliveryThreshold: number | null }
  slots: Array<{ startTime: string; endTime: string }>
  consentTitle: string
  consentText: string
  payments: CheckoutPaymentSnapshot[]
}

const FULFILLMENT_TYPES = new Set(['HOME_DELIVERY', 'STORE_PICKUP', 'BOTH'])
const SCHEDULING_STRATEGIES = new Set([
  'FIXED_WINDOW',
  'CUSTOMER_SELECT_DATE',
  'PREDEFINED_DAYS',
  'INSTANT',
])

function oneOf<T extends string>(value: unknown, allowed: Set<string>): T | null {
  const text = lenientString(value)?.toUpperCase()
  return text && allowed.has(text) ? (text as T) : null
}

/** "09:00 - 12:00" back into its two halves; anything else is dropped. */
function parseSlot(value: unknown): { startTime: string; endTime: string } | null {
  const text = lenientString(value)
  if (!text) return null
  const [startTime, endTime] = text.split('-').map((part) => part.trim())
  return startTime && endTime ? { startTime, endTime } : null
}

/** Every value in `details` coerced to a string; the wire type is free-form JSON. */
function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {}
  const entries = Object.entries(value)
    .map(([key, item]) => [key, lenientString(item) ?? ''] as const)
    .filter(([, item]) => item !== '')
  return Object.fromEntries(entries)
}

export function mapCheckoutOptionsResponse(payload: unknown): CheckoutOptionsSnapshot | null {
  if (!isRecord(payload)) return null
  const data = isRecord(payload.data) ? payload.data : null
  if (!data) return null

  const delivery = isRecord(data.delivery_options) ? data.delivery_options : {}
  const shipping = isRecord(delivery.shipping_config) ? delivery.shipping_config : {}
  const scheduling = isRecord(delivery.scheduling_config) ? delivery.scheduling_config : {}
  const payments = Array.isArray(data.payment_options) ? data.payment_options.filter(isRecord) : []

  return {
    fulfillmentType: oneOf(data.fulfillment_type, FULFILLMENT_TYPES),
    schedulingStrategy: oneOf(delivery.scheduling_strategy, SCHEDULING_STRATEGIES),
    // Kept raw: the keys differ per strategy, and the response casing does not always
    // match what we write (`min_prep_time_minutes` out, `minPrepTimeMinutes` back).
    schedulingConfig: scheduling,
    shippingStrategyType: lenientString(delivery.shipping_strategy_type)?.toUpperCase() ?? null,
    shippingConfig: {
      deliveryCharge: lenientNumber(shipping.delivery_charge ?? shipping.charge),
      freeDeliveryThreshold: lenientNumber(shipping.free_delivery_threshold),
    },
    slots: Array.isArray(data.delivery_slots)
      ? data.delivery_slots.map(parseSlot).filter((slot) => slot !== null)
      : [],
    consentTitle: lenientString(data.customer_consent_title) ?? '',
    consentText: lenientString(data.customer_consent_text) ?? '',
    payments: payments.flatMap((option) => {
      const type = lenientString(option.type)?.toUpperCase()
      if (!type) return []
      const label = lenientString(option.label)
      return [{
        type,
        ...(label && !PAYMENT_LABEL[type] ? { label } : {}),
        // The request field is `is_default`; the response echoes it back as `default`.
        isDefault: option.default === true || option.is_default === true,
        details: stringRecord(option.details),
      }]
    }),
  }
}

/** Reads a scheduling-config value under any of the casings the API has used. */
export function schedulingConfigNumber(config: UnknownRecord, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = lenientNumber(config[key])
    if (value != null) return value
  }
  return null
}

export function schedulingConfigString(config: UnknownRecord, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = lenientString(config[key])
    if (value) return value
  }
  return null
}

export function schedulingConfigList(config: UnknownRecord, ...keys: string[]): string[] {
  for (const key of keys) {
    if (Array.isArray(config[key])) return lenientStringList(config[key])
  }
  return []
}
