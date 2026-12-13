/** The shared look of the dashboard's searchable directory tables (Vendors, Customers). */

export const DIRECTORY_FIELD_LABEL = 'grid gap-1.5 text-sm font-semibold text-foreground'
export const DIRECTORY_HEAD_CELL =
  'px-2.5 pb-2 text-left text-xs font-bold tracking-wide text-[var(--md-muted)] uppercase first:pl-0'
export const DIRECTORY_CELL = 'px-2.5 py-3 align-top first:pl-0'

/** A field the response did not carry: a quiet dash, never a guessed value. */
export function QuietDash() {
  return <span className="text-[var(--md-muted)]">—</span>
}
