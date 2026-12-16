/**
 * An Indian phone number as the dashboard shows it: `XXXXX XXXXX` for a 10-digit number, or with
 * `withCountryCode` `+91 XXXXX XXXXX` (also for a 12-digit number already prefixed with 91).
 * Anything else reads as sent, trimmed when the country code is shown. Blank or missing → `null`.
 */
export function formatIndianPhone(
  raw: string | null,
  { withCountryCode = false }: { withCountryCode?: boolean } = {},
): string | null {
  if (!withCountryCode) {
    if (!raw) return null
    const digits = raw.replace(/\D/g, '')
    return digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : raw
  }

  const trimmed = raw?.trim()
  if (!trimmed) return null
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) {
    const local = digits.slice(2)
    return `+91 ${local.slice(0, 5)} ${local.slice(5)}`
  }
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`
  return trimmed
}
