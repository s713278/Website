/**
 * Tolerant readers for wire payloads the contract types only as a generic response object.
 * None throws: a missing or oddly typed field reads as `null`, never as a guess.
 */

export type UnknownRecord = Record<string, unknown>

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The value as a record, or `null` when it is not one. */
export function asRecord(value: unknown): UnknownRecord | null {
  return isRecord(value) ? value : null
}

/** A trimmed non-empty string, or a finite number as text; otherwise `null`. */
export function readText(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** A safe non-negative integer (a numeric string is accepted); otherwise `null`. */
export function readNonNegativeInt(value: unknown): number | null {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

/** A safe integer above zero, or `null`. */
export function readPositiveInt(value: unknown): number | null {
  const parsed = readNonNegativeInt(value)
  return parsed && parsed > 0 ? parsed : null
}

/** The `data` of an `{ data }` envelope, or the payload itself when it carries none. */
export function unwrapEnvelopeData(payload: unknown): unknown {
  return isRecord(payload) && 'data' in payload ? payload.data : payload
}
