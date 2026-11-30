/** Rows-per-page choices on the admin lists; the first is the default. */
export const PAGE_SIZES = [10, 25, 50] as const

/** The admin lists' native select: filters at full height, rows per page with `h-9 max-sm:h-11`. */
export const ADMIN_SELECT_CLASS =
  'h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[var(--md-ink)] outline-none focus:border-[var(--md-green-600)] focus:ring-3 focus:ring-[var(--md-green-600)]/15'
