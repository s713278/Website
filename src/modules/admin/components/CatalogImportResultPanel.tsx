import { useEffect, useRef } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@/shared/lib/utils'
import type { AdminCatalogImportOutcome } from '@/shared/api'
import { Button } from '@/shared/components'
import { DashboardPanel } from '@/shared/components/DashboardPanel'

type CatalogImportResultPanelProps = {
  outcome: AdminCatalogImportOutcome
  backState?: unknown
}

const STATUS_META = {
  SUCCESS: {
    role: 'status' as const,
    icon: CheckCircle2,
    panelClass:
      'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20',
    kickerClass: 'text-emerald-700 dark:text-emerald-400',
  },
  PARTIAL: {
    role: 'alert' as const,
    icon: AlertTriangle,
    panelClass:
      'border-amber-300 bg-amber-50/50 dark:border-amber-900/60 dark:bg-amber-950/25',
    kickerClass: 'text-amber-800 dark:text-amber-300',
  },
  FAILED: {
    role: 'alert' as const,
    icon: AlertCircle,
    panelClass:
      'border-destructive/40 bg-destructive/5 dark:border-destructive/50 dark:bg-destructive/10',
    kickerClass: 'text-destructive',
  },
}

/** Renders the outcome of an admin catalog CSV import, including counts, row errors, details, and raw JSON. */
export function CatalogImportResultPanel({ outcome, backState }: CatalogImportResultPanelProps) {
  const { result, raw } = outcome
  const sectionRef = useRef<HTMLElement | null>(null)
  const meta = STATUS_META[result.status]
  const Icon = meta.icon
  const showOpenCatalog =
    (result.status === 'SUCCESS' || result.status === 'PARTIAL') && result.vendorId !== null

  useEffect(() => {
    sectionRef.current?.scrollIntoView?.({ block: 'start' })
  }, [outcome])

  const stats: Array<{ label: string; value: number }> = [
    { label: 'Categories created', value: result.categoriesCreated },
    { label: 'Categories existing', value: result.categoriesExisting },
    { label: 'Products created', value: result.productsCreated },
    { label: 'Products existing', value: result.productsExisting },
    { label: 'Sizes created', value: result.skusCreated },
    { label: 'Sizes existing', value: result.skusExisting },
    { label: 'Prices created', value: result.priceEntriesCreated },
    { label: 'Rows failed', value: result.rowsFailed },
  ]

  const skuCountEntries = Object.entries(result.skuCountByProduct)
  const identityLine = [
    result.vendorName,
    result.vendorId !== null ? `ID ${result.vendorId}` : '',
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <section
      ref={sectionRef}
      role={meta.role}
      aria-label={`Catalog import ${result.status.toLowerCase()}`}
      className="max-w-2xl"
    >
      <DashboardPanel className={cn('border', meta.panelClass)}>
        <div className="space-y-5">
          <div className="space-y-1.5">
            <p className={cn('flex items-center gap-1.5 text-xs font-semibold tracking-wider uppercase', meta.kickerClass)}>
              <Icon aria-hidden="true" className="size-4" />
              {result.status}
            </p>
            {identityLine ? (
              <p className="text-sm font-medium text-foreground">{identityLine}</p>
            ) : null}
            {result.message ? (
              <h3 className="font-display text-base font-semibold text-foreground">{result.message}</h3>
            ) : null}
            {result.summary ? (
              <p className="text-sm text-[var(--md-muted)]">{result.summary}</p>
            ) : null}
          </div>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map((stat) => (
              <div
                key={stat.label}
                className="rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-card px-3 py-2.5"
              >
                <dt className="text-xs text-[var(--md-muted)]">{stat.label}</dt>
                <dd className="mt-0.5 text-lg font-semibold text-foreground tabular-nums">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>

          {result.errors.length > 0 ? (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-foreground">Rows with errors</h4>
              <div className="overflow-x-auto rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-card">
                <table className="w-full min-w-[30rem] text-left text-sm">
                  <thead className="border-b border-[var(--vc-edge)] bg-muted/40 text-xs font-medium text-[var(--md-muted)]">
                    <tr>
                      <th className="whitespace-nowrap px-3 py-2">Row</th>
                      <th className="whitespace-nowrap px-3 py-2">Field</th>
                      <th className="px-3 py-2">Value</th>
                      <th className="min-w-[16rem] px-3 py-2">Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--vc-edge)]">
                    {result.errors.map((item, index) => (
                      <tr key={`${item.row}-${item.field}-${index}`}>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-foreground">{item.row}</td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-foreground">{item.field}</td>
                        <td className="px-3 py-2 font-mono text-xs text-[var(--md-muted)]">{item.value}</td>
                        <td className="min-w-[16rem] px-3 py-2 text-foreground">{item.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {result.status !== 'FAILED' && skuCountEntries.length > 0 ? (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-foreground">Sizes by product</h4>
              <ul className="divide-y divide-[var(--vc-edge)] rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-card text-sm">
                {skuCountEntries.map(([product, count]) => (
                  <li key={product} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="text-foreground">{product}</span>
                    <span className="font-medium tabular-nums text-[var(--md-muted)]">{count}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {result.status !== 'FAILED' && result.details.length > 0 ? (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-foreground">Imported items</h4>
              <ul className="divide-y divide-[var(--vc-edge)] rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-card text-sm">
                {result.details.map((item, index) => (
                  <li
                    key={`${item.type}-${item.name}-${item.id ?? index}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      {item.type ? (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-[var(--md-muted)]">
                          {item.type}
                        </span>
                      ) : null}
                      <span className="text-foreground">{item.name}</span>
                    </div>
                    <span className="text-xs font-medium text-[var(--md-muted)]">{item.action}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {showOpenCatalog ? (
            <div>
              <Button asChild variant="outline" className="min-h-11">
                <Link to={`/admin/stores/${result.vendorId}/products`} state={backState}>
                  Open store catalog
                  <ExternalLink aria-hidden="true" className="size-4" />
                </Link>
              </Button>
            </div>
          ) : null}

          <details className="rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-card">
            <summary className="min-h-11 cursor-pointer select-none px-3 py-3 text-sm font-medium text-foreground hover:bg-muted/40">
              Response
            </summary>
            <pre className="overflow-x-auto border-t border-[var(--vc-edge)] bg-muted/30 p-3 font-mono text-xs text-foreground">
              {JSON.stringify(raw, null, 2)}
            </pre>
          </details>
        </div>
      </DashboardPanel>
    </section>
  )
}
