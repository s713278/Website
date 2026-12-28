export class InvalidReferencePayloadError extends Error {
  constructor() {
    super('The catalog returned data in an unsupported format. Please retry or use the sample catalog.')
    this.name = 'InvalidReferencePayloadError'
  }
}

export class InvalidVendorContextError extends Error {
  constructor() {
    super('The vendor account could not be loaded. Please retry.')
    this.name = 'InvalidVendorContextError'
  }
}

export function requiredPositiveInteger(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new InvalidReferencePayloadError()
  }
  return value
}

export function optionalInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null
}

export function optionalTrimmed(value: string): string | undefined {
  return value.trim() || undefined
}

/** Lenient: anything that is not a usable string becomes null. */
export function lenientString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value.trim() || null
}

/** Lenient: accepts a number or a numeric string, otherwise null. */
export function lenientInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim())
  return null
}

export function lenientStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map(lenientString).filter((entry): entry is string => entry !== null)
}

export function lenientNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseFloat(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}
