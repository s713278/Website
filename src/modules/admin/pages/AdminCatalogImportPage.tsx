import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Download } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { downloadCsvFile } from '@/modules/admin/lib/csv-download'
import { readAdminVendorsListState } from '@/modules/admin/lib/vendor-list'
import {
  adminCatalogImportService,
  CATALOG_IMPORT_TEMPLATE_FILENAME,
  getErrorMessage,
} from '@/shared/api'
import { Button } from '@/shared/components'
import { DashboardPanel } from '@/shared/components/DashboardPanel'

const REQUIRED_COLUMNS = ['category', 'product', 'qty', 'unit', 'price'] as const
const OPTIONAL_COLUMNS = ['mrp', 'description', 'sku_code'] as const
const EXAMPLE_UNITS = ['pcs', 'dozen', 'kg', 'gr', 'L', 'ml'] as const

/** Admin screen for downloading the catalog import CSV template and reviewing format guidance. */
export function AdminCatalogImportPage() {
  const location = useLocation()
  const [vendorsList] = useState(() => readAdminVendorsListState(location.state))
  const backState = vendorsList ? { vendorsList } : undefined

  const [downloading, setDownloading] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [error, setError] = useState('')

  const mountedRef = useRef(true)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [])

  const handleDownload = () => {
    if (downloading) return

    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller

    setDownloading(true)
    setDownloaded(false)
    setError('')

    void adminCatalogImportService
      .downloadTemplate({ signal: controller.signal })
      .then((csvText) => {
        if (!mountedRef.current || controller.signal.aborted) return
        downloadCsvFile(csvText, CATALOG_IMPORT_TEMPLATE_FILENAME)
        setDownloaded(true)
      })
      .catch((err: unknown) => {
        if (!mountedRef.current || controller.signal.aborted) return
        setError(getErrorMessage(err, 'Could not download the sample CSV.'))
      })
      .finally(() => {
        if (!mountedRef.current || controller.signal.aborted) return
        controllerRef.current = null
        setDownloading(false)
      })
  }

  return (
    <div className="space-y-4">
      <Link
        to="/admin/vendors"
        state={backState}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[var(--md-muted)] transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All vendors
      </Link>

      <DashboardPanel title="Import catalog" className="max-w-2xl">
        <div className="space-y-5">
          <p className="text-sm leading-relaxed text-[var(--md-muted)]">
            Download the sample CSV to prepare a store&apos;s categories, products, and sizes in the format catalog import expects.
          </p>

          <dl className="space-y-3 rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-muted/40 p-4 text-sm">
            <div className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:items-baseline">
              <dt className="font-medium text-foreground">Required columns</dt>
              <dd className="flex flex-wrap gap-1.5">
                {REQUIRED_COLUMNS.map((column) => (
                  <code key={column} className="rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground ring-1 ring-border">
                    {column}
                  </code>
                ))}
              </dd>
            </div>

            <div className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:items-baseline">
              <dt className="font-medium text-foreground">Optional columns</dt>
              <dd className="flex flex-wrap gap-1.5">
                {OPTIONAL_COLUMNS.map((column) => (
                  <code key={column} className="rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground ring-1 ring-border">
                    {column}
                  </code>
                ))}
              </dd>
            </div>

            <div className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:items-baseline">
              <dt className="font-medium text-foreground">Example valid units</dt>
              <dd className="flex flex-wrap gap-1.5">
                {EXAMPLE_UNITS.map((unit) => (
                  <code key={unit} className="rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground ring-1 ring-border">
                    {unit}
                  </code>
                ))}
              </dd>
            </div>

            <div className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:items-baseline">
              <dt className="font-medium text-foreground">Commas rule</dt>
              <dd className="text-[var(--md-muted)]">
                Wrap any value containing a comma (such as a category, product, or description) in double quotes.
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="primary"
              pending={downloading}
              onClick={handleDownload}
              className="min-h-11"
            >
              {!downloading ? <Download aria-hidden="true" className="size-4" /> : null}
              Download sample CSV
            </Button>

            {downloaded ? (
              <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                Sample CSV downloaded.
              </p>
            ) : null}
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </DashboardPanel>
    </div>
  )
}
