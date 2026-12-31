import { isRecord } from './wire-primitives'

export type CreatedVendorProfile = {
  id: number
  message: string
}

function positiveId(value: unknown): number | null {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

/**
 * Reads `data.id` and `data.message` from a vendor-profile create response.
 * The contract's success example uses a different envelope, so both shapes are accepted.
 */
export function mapCreatedVendorProfile(payload: unknown): CreatedVendorProfile {
  const envelope = isRecord(payload) ? payload : null
  const data = envelope && isRecord(envelope.data) ? envelope.data : envelope
  const id = data ? positiveId(data.id) : null
  if (id === null) {
    throw new Error('The vendor profile was created, but the response did not include its id.')
  }
  const message = data && typeof data.message === 'string' ? data.message.trim() : ''
  return { id, message }
}

/** Both user-facing lines from a duplicate-profile or validation envelope. */
export function vendorCreateFailureLines(body: unknown): { reason: string; message: string } {
  const record = isRecord(body) ? body : null
  const reason = record && typeof record.failure_reason === 'string' ? record.failure_reason.trim() : ''
  const message = record && typeof record.user_message === 'string' ? record.user_message.trim() : ''
  return { reason, message }
}

export const VENDOR_DUPLICATE_MOBILE_MESSAGE =
  'This mobile number is already registered. Please use another number.'

/** True when create failed because that mobile already has a customer or vendor profile. */
export function isVendorDuplicateMobile(body: unknown): boolean {
  const { reason, message } = vendorCreateFailureLines(body)
  const text = `${reason}\n${message}`
  return /uk_mobile_number/i.test(text)
    || /already existed for this mobile/i.test(text)
    || /Key \(mobile\)=\([^)]*\) already exists/i.test(text)
}

function isInternalFailureReason(reason: string): boolean {
  return reason.length > 220 || /insert into|duplicate key|constraint \[|SQL \[|tb_customer/i.test(reason)
}

/**
 * Lines safe to show on the create form.
 * A duplicate mobile becomes a field message. SQL and other internal `failure_reason` text stay hidden.
 */
export function vendorCreateFailureDisplay(body: unknown): {
  reason: string
  message: string
  contactNumber?: string
} {
  if (isVendorDuplicateMobile(body)) {
    return {
      reason: '',
      message: VENDOR_DUPLICATE_MOBILE_MESSAGE,
      contactNumber: VENDOR_DUPLICATE_MOBILE_MESSAGE,
    }
  }
  const lines = vendorCreateFailureLines(body)
  return {
    reason: lines.reason && !isInternalFailureReason(lines.reason) ? lines.reason : '',
    message: lines.message,
  }
}
