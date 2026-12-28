/** `OUT_FOR_DELIVERY` → `Out for delivery`, for a backend code this build has no wording for. */
export function humanizeCode(code: string): string {
  const words = code.trim().toLowerCase().replace(/_+/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
