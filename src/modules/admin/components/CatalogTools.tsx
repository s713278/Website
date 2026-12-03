import type { ReactNode } from 'react'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { cn } from '@/shared/lib/utils'

/**
 * One count above a catalog list. A "need" count is work left to do: it takes the warning
 * colours while above 0 and, given `onToggle`, is also the button that filters the list to it.
 */
export type CatalogStat = {
  /** `null` while unknown: a filter chip then shows its label alone, never a guessed 0. */
  count: number | null
  label: string
  need?: boolean
  filter?: { on: boolean; onToggle: () => void }
}

const STAT_CLASS =
  'vc-num inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-bold max-sm:min-h-11'

function StatChip({ stat }: { stat: CatalogStat }) {
  const warn = stat.need && stat.count !== null && stat.count > 0
  const className = cn(
    STAT_CLASS,
    warn
      ? 'bg-[var(--badge-warning-bg)] text-[var(--badge-warning-fg)]'
      : 'bg-muted text-foreground',
    stat.filter?.on ? 'border-[var(--badge-warning-fg)]' : 'border-transparent',
  )
  const text = stat.count === null
    ? stat.label.charAt(0).toUpperCase() + stat.label.slice(1)
    : `${stat.count} ${stat.label}`
  return stat.filter ? (
    <button
      type="button"
      aria-pressed={stat.filter.on}
      onClick={stat.filter.onToggle}
      className={cn(className, 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-green-500)] focus-visible:ring-offset-2')}
    >
      {text}
    </button>
  ) : (
    <span className={className}>{text}</span>
  )
}

/**
 * The panel above a catalog list, after the reference's `.role-catalog-tools`: what the
 * screen is for, its counts, then the search and the narrowing select side by side.
 * `statsNote` follows the counts: a spinner while they load, or why they are missing.
 */
export function CatalogTools({ lead, statsLabel, stats, statsNote, children }: {
  lead: string
  statsLabel: string
  stats: CatalogStat[]
  statsNote?: ReactNode
  children: ReactNode
}) {
  return (
    <DashboardPanel>
      <p className="text-sm text-[var(--md-muted)]">{lead}</p>
      <div className="mt-3 flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
        {stats.length ? (
          <ul aria-label={statsLabel} className="flex flex-wrap gap-2">
            {stats.map((stat) => (
              <li key={stat.label}>
                <StatChip stat={stat} />
              </li>
            ))}
          </ul>
        ) : null}
        {statsNote}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(12rem,0.8fr)] sm:items-end">{children}</div>
    </DashboardPanel>
  )
}

/** A field's visible label in the tools panel: "Search" or the select beside it. */
export const CATALOG_FIELD_LABEL = 'grid gap-1.5 text-sm font-semibold text-foreground'
