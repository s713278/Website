import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react'
import { ArrowLeft, Download, Upload } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { cn } from '@/shared/lib/utils'
import { Input } from '@/components/ui/input'
import { CatalogImportResultPanel } from '@/modules/admin/components/CatalogImportResultPanel'
import { downloadCsvFile } from '@/modules/admin/lib/csv-download'
import {
  readAdminCatalogVendorState,
  readAdminVendorsListState,
} from '@/modules/admin/lib/vendor-list'
import {
  adminCatalogImportService,
  CATALOG_IMPORT_TEMPLATE_FILENAME,
  getErrorMessage,
  isApiError,
  isLiveApi,
  isValidCatalogImportMobile,
  normalizeVendorMobileInput,
  type AdminCatalogImportOutcome,
  type AdminCatalogImportVendor,
} from '@/shared/api'
import { Button, Spinner } from '@/shared/components'
import { DashboardPanel } from '@/shared/components/DashboardPanel'

const REQUIRED_COLUMNS = ['category', 'product', 'qty', 'unit', 'price'] as const
const OPTIONAL_COLUMNS = ['mrp', 'description', 'sku_code'] as const
const EXAMPLE_UNITS = ['pcs', 'dozen', 'kg', 'gr', 'L', 'ml'] as const
const DIGITS_ONLY = /^\d+$/
const VENDOR_LOOKUP_DEBOUNCE_MS = 350
const CSV_FILENAME = /\.csv$/i

function readInitialIdentity(routeVendorId: string | undefined, state: unknown): {
  vendorId: string
  mobile: string
  seededVendor: AdminCatalogImportVendor | null
} {
  const validRouteId = routeVendorId && DIGITS_ONLY.test(routeVendorId) ? routeVendorId : ''
  const catalogVendor = readAdminCatalogVendorState(state)
  const stateMatchesRoute = Boolean(validRouteId && catalogVendor && String(catalogVendor.id) === validRouteId)
  // Create opens /admin/vendors/catalog with id and mobile, and no vendor id in the path.
  const stateWithoutRoute = Boolean(!validRouteId && catalogVendor)
  if ((stateMatchesRoute || stateWithoutRoute) && catalogVendor) {
    return {
      vendorId: validRouteId || String(catalogVendor.id),
      mobile: normalizeVendorMobileInput(catalogVendor.mobile ?? ''),
      seededVendor: {
        id: catalogVendor.id,
        name: catalogVendor.name,
        phone: catalogVendor.mobile ?? '',
      },
    }
  }
  return {
    vendorId: validRouteId,
    mobile: '',
    seededVendor: null,
  }
}

/** Admin screen for verifying a vendor, downloading the catalog import CSV template, and reviewing format guidance. */
export function AdminCatalogImportPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { vendorId: routeVendorId } = useParams<{ vendorId?: string }>()
  const vendorIdFieldId = useId()
  const mobileFieldId = useId()
  const vendorIdErrorId = useId()
  const mobileErrorId = useId()

  const [vendorsList] = useState(() => readAdminVendorsListState(location.state))
  const backState = useMemo(() => (vendorsList ? { vendorsList } : undefined), [vendorsList])

  const [initialIdentity] = useState(() => readInitialIdentity(routeVendorId, location.state))
  const [vendorId, setVendorId] = useState(initialIdentity.vendorId)
  const [vendorIdEdited, setVendorIdEdited] = useState(false)
  const [mobile, setMobile] = useState(initialIdentity.mobile)
  const [verifiedVendor, setVerifiedVendor] = useState<AdminCatalogImportVendor | null>(
    initialIdentity.seededVendor,
  )
  const [checkingVendor, setCheckingVendor] = useState(false)
  const [lookupNotFound, setLookupNotFound] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [gateVendorIdError, setGateVendorIdError] = useState('')
  const [gateMobileError, setGateMobileError] = useState('')
  const [fileError, setFileError] = useState('')
  const [uploadError, setUploadError] = useState('')

  const vendorIdInputRef = useRef<HTMLInputElement | null>(null)
  const mobileInputRef = useRef<HTMLInputElement | null>(null)
  const lookupTimerRef = useRef<number | null>(null)
  const lookupControllerRef = useRef<AbortController | null>(null)

  const cancelPendingLookup = () => {
    if (lookupTimerRef.current !== null) {
      window.clearTimeout(lookupTimerRef.current)
      lookupTimerRef.current = null
    }
    lookupControllerRef.current?.abort()
    lookupControllerRef.current = null
  }

  useEffect(() => {
    const trimmed = vendorId.trim()
    const targetPath = trimmed && DIGITS_ONLY.test(trimmed)
      ? `/admin/vendors/catalog/${trimmed}`
      : '/admin/vendors/catalog'
    if (location.pathname !== targetPath) {
      const catalogVendor = readAdminCatalogVendorState(location.state)
      const keepCatalogVendor = Boolean(
        catalogVendor && trimmed && String(catalogVendor.id) === trimmed,
      )
      navigate(targetPath, {
        replace: true,
        state: keepCatalogVendor
          ? { ...(backState ?? {}), catalogVendor }
          : backState,
      })
    }
  }, [vendorId, location.pathname, location.state, navigate, backState])

  useEffect(() => {
    const trimmed = vendorId.trim()
    if (!trimmed || !DIGITS_ONLY.test(trimmed)) {
      cancelPendingLookup()
      setVerifiedVendor(null)
      setCheckingVendor(false)
      setLookupNotFound(false)
      setLookupError('')
      return
    }

    if (
      !vendorIdEdited
      && initialIdentity.seededVendor !== null
      && String(initialIdentity.seededVendor.id) === trimmed
    ) {
      return
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      lookupTimerRef.current = null
      const controller = new AbortController()
      lookupControllerRef.current = controller
      setCheckingVendor(true)
      setLookupNotFound(false)
      setLookupError('')

      void adminCatalogImportService
        .lookupVendor(trimmed, { signal: controller.signal })
        .then((vendor) => {
          if (cancelled || controller.signal.aborted) return
          setVerifiedVendor(vendor)
        })
        .catch((err: unknown) => {
          if (cancelled || controller.signal.aborted) return
          setVerifiedVendor(null)
          if (isApiError(err) && err.status === 404) {
            setLookupNotFound(true)
          } else {
            setLookupError(getErrorMessage(err, 'Could not verify this vendor.'))
          }
        })
        .finally(() => {
          if (cancelled || controller.signal.aborted) return
          lookupControllerRef.current = null
          setCheckingVendor(false)
        })
    }, VENDOR_LOOKUP_DEBOUNCE_MS)
    lookupTimerRef.current = timer

    return () => {
      cancelled = true
      cancelPendingLookup()
    }
  }, [vendorId, vendorIdEdited, initialIdentity.seededVendor])

  const [downloading, setDownloading] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [error, setError] = useState('')

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [outcome, setOutcome] = useState<AdminCatalogImportOutcome | null>(null)

  const mountedRef = useRef(true)
  const controllerRef = useRef<AbortController | null>(null)
  const uploadControllerRef = useRef<AbortController | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const pendingFocusRef = useRef<'vendorId' | 'mobile' | 'file' | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
      controllerRef.current = null
      uploadControllerRef.current?.abort()
      uploadControllerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (uploading || !pendingFocusRef.current) return
    const target = pendingFocusRef.current
    pendingFocusRef.current = null
    if (target === 'vendorId') vendorIdInputRef.current?.focus()
    else if (target === 'mobile') mobileInputRef.current?.focus()
    else fileInputRef.current?.focus()
  }, [uploading])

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

  const handleFileChosen = (file: File | null) => {
    setSelectedFile(file)
    setFileError('')
    setOutcome(null)
    setUploadError('')
  }

  const handleRemoveFile = () => {
    setSelectedFile(null)
    setFileError('')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
    setOutcome(null)
    setUploadError('')
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!uploading) setDragOver(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragOver(false)
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragOver(false)
    if (uploading) return
    const dropped = event.dataTransfer?.files?.[0] ?? null
    if (dropped) {
      // The input still holds the earlier pick, and re-picking that file would fire no change event.
      if (fileInputRef.current) fileInputRef.current.value = ''
      handleFileChosen(dropped)
    }
  }

  const handleUpload = async () => {
    if (uploading) return
    setGateVendorIdError('')
    setGateMobileError('')
    setFileError('')
    setUploadError('')
    setOutcome(null)

    const trimmedId = vendorId.trim()
    if (!trimmedId) {
      setGateVendorIdError('Vendor id is required.')
      vendorIdInputRef.current?.focus()
      return
    }
    if (!DIGITS_ONLY.test(trimmedId)) {
      setGateVendorIdError('Enter the vendor id as a number.')
      vendorIdInputRef.current?.focus()
      return
    }

    if (!mobile) {
      setGateMobileError('Mobile number is required.')
      mobileInputRef.current?.focus()
      return
    }
    if (!isValidCatalogImportMobile(mobile, { demo: !isLiveApi() })) {
      setGateMobileError('Enter a valid 10-digit mobile number.')
      mobileInputRef.current?.focus()
      return
    }

    uploadControllerRef.current?.abort()
    const controller = new AbortController()
    uploadControllerRef.current = controller

    const focusAfterUnlock = (target: 'vendorId' | 'mobile' | 'file') => {
      if (ranLookup) {
        pendingFocusRef.current = target
        setUploading(false)
      } else {
        if (target === 'vendorId') vendorIdInputRef.current?.focus()
        else if (target === 'mobile') mobileInputRef.current?.focus()
        else fileInputRef.current?.focus()
      }
    }

    let vendor = verifiedVendor && String(verifiedVendor.id) === trimmedId ? verifiedVendor : null
    let ranLookup = false
    if (!vendor) {
      ranLookup = true
      cancelPendingLookup()
      setCheckingVendor(true)
      setLookupNotFound(false)
      setLookupError('')
      setUploading(true)
      try {
        vendor = await adminCatalogImportService.lookupVendor(trimmedId, { signal: controller.signal })
        if (!mountedRef.current || controller.signal.aborted) return
        setVerifiedVendor(vendor)
      } catch (err: unknown) {
        if (!mountedRef.current || controller.signal.aborted) return
        setVerifiedVendor(null)
        if (isApiError(err) && err.status === 404) {
          setLookupNotFound(true)
          pendingFocusRef.current = 'vendorId'
        } else {
          setLookupError(getErrorMessage(err, 'Could not verify this vendor.'))
        }
        uploadControllerRef.current = null
        setCheckingVendor(false)
        setUploading(false)
        return
      }
      setCheckingVendor(false)
    }

    if (normalizeVendorMobileInput(vendor.phone ?? '') !== mobile) {
      uploadControllerRef.current = null
      focusAfterUnlock('mobile')
      return
    }

    if (!selectedFile) {
      setFileError('Choose a CSV file.')
      uploadControllerRef.current = null
      focusAfterUnlock('file')
      return
    }
    if (!CSV_FILENAME.test(selectedFile.name)) {
      setFileError('Upload a .csv file.')
      uploadControllerRef.current = null
      focusAfterUnlock('file')
      return
    }

    setUploading(true)
    try {
      const result = await adminCatalogImportService.importCsv({
        vendorId: trimmedId,
        vendorName: vendor.name,
        file: selectedFile,
        signal: controller.signal,
      })
      if (!mountedRef.current || controller.signal.aborted) return
      setOutcome(result)
    } catch (err: unknown) {
      if (!mountedRef.current || controller.signal.aborted) return
      setUploadError(getErrorMessage(err, 'Could not upload the catalog CSV.'))
    } finally {
      if (mountedRef.current && !controller.signal.aborted) {
        uploadControllerRef.current = null
        setUploading(false)
      }
    }
  }

  const csvSelected = selectedFile !== null && CSV_FILENAME.test(selectedFile.name)
  const steps: Array<{ label: string; state: 'done' | 'current' | 'upcoming' }> = [
    { label: 'Download the template', state: downloaded || csvSelected ? 'done' : 'current' },
    { label: 'Prepare the catalog', state: csvSelected ? 'done' : downloaded ? 'current' : 'upcoming' },
    { label: 'Upload the CSV', state: outcome ? 'done' : csvSelected ? 'current' : 'upcoming' },
  ]

  const mobileFormatError = mobile.length === 10 && !isValidCatalogImportMobile(mobile, { demo: !isLiveApi() })
    ? 'Enter a valid 10-digit mobile number.'
    : ''
  const mobileMismatchError = verifiedVendor
    && !mobileFormatError
    && mobile.length === 10
    && normalizeVendorMobileInput(verifiedVendor.phone ?? '') !== mobile
    ? `This mobile does not match vendor ${verifiedVendor.id}.`
    : ''
  const mobileMatchesVerifiedVendor = Boolean(
    verifiedVendor
    && isValidCatalogImportMobile(mobile, { demo: !isLiveApi() })
    && normalizeVendorMobileInput(verifiedVendor.phone ?? '') === mobile,
  )
  const vendorIdError = gateVendorIdError || (lookupNotFound ? 'No vendor has this id.' : '')
  const mobileError = gateMobileError || mobileFormatError || mobileMismatchError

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

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <label htmlFor={vendorIdFieldId} className="block text-sm font-medium text-foreground">
                  Vendor ID
                </label>
                {checkingVendor ? <Spinner label="Checking vendor" className="size-3.5" /> : null}
              </div>
              <Input
                ref={vendorIdInputRef}
                id={vendorIdFieldId}
                inputMode="numeric"
                autoComplete="off"
                disabled={uploading}
                value={vendorId}
                onChange={(event) => {
                  setVendorIdEdited(true)
                  setVendorId(event.target.value)
                  setVerifiedVendor(null)
                  setLookupNotFound(false)
                  setLookupError('')
                  setGateVendorIdError('')
                  setFileError('')
                  setOutcome(null)
                  setUploadError('')
                }}
                aria-invalid={vendorIdError ? true : undefined}
                aria-describedby={vendorIdError ? vendorIdErrorId : undefined}
                placeholder="e.g. 9001"
              />
              {vendorIdError ? (
                <p id={vendorIdErrorId} className="text-xs text-destructive">{vendorIdError}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={mobileFieldId} className="block text-sm font-medium text-foreground">
                Mobile number
              </label>
              <Input
                ref={mobileInputRef}
                id={mobileFieldId}
                inputMode="numeric"
                autoComplete="off"
                disabled={uploading}
                value={mobile}
                onChange={(event) => {
                  setMobile(normalizeVendorMobileInput(event.target.value))
                  setGateMobileError('')
                  setOutcome(null)
                  setUploadError('')
                }}
                aria-invalid={mobileError ? true : undefined}
                aria-describedby={mobileError ? mobileErrorId : undefined}
                placeholder="10-digit mobile number"
              />
              {mobileError ? (
                <p id={mobileErrorId} className="text-xs text-destructive">{mobileError}</p>
              ) : null}
            </div>
          </div>

          {lookupError ? (
            <p role="alert" className="text-sm text-destructive">
              {lookupError}
            </p>
          ) : null}

          {mobileMatchesVerifiedVendor && verifiedVendor ? (
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
              Store: {verifiedVendor.name}
            </p>
          ) : null}

          <ol aria-label="Catalog import steps" className="grid gap-2 sm:grid-cols-3">
            {steps.map((step, index) => (
              <li
                key={step.label}
                data-state={step.state}
                className={cn(
                  'flex items-center gap-2 rounded-[var(--vc-radius)] border px-3 py-2 text-sm',
                  step.state === 'done' && 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200',
                  step.state === 'current' && 'border-[var(--vc-edge)] bg-card font-medium text-foreground ring-1 ring-primary/20',
                  step.state === 'upcoming' && 'border-[var(--vc-edge)] bg-muted/30 text-[var(--md-muted)]',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                    step.state === 'done' && 'bg-emerald-600 text-white dark:bg-emerald-500',
                    step.state === 'current' && 'bg-primary text-primary-foreground',
                    step.state === 'upcoming' && 'bg-muted text-[var(--md-muted)]',
                  )}
                >
                  {index + 1}
                </span>
                <span>{step.label}</span>
              </li>
            ))}
          </ol>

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

          <div className="space-y-2">
            <div
              data-testid="csv-dropzone"
              data-drag-over={dragOver ? 'true' : undefined}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                'relative flex flex-col items-center justify-center gap-1.5 rounded-[var(--vc-radius)] border-2 border-dashed px-4 py-6 text-center transition-colors',
                dragOver
                  ? 'border-primary bg-primary/5'
                  : 'border-[var(--vc-edge)] bg-muted/20 hover:bg-muted/35',
                uploading && 'opacity-60',
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                aria-label="Catalog CSV"
                disabled={uploading}
                onChange={(event) => handleFileChosen(event.target.files?.[0] ?? null)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
              <Upload aria-hidden="true" className="size-5 text-[var(--md-muted)]" />
              <p className="text-sm font-medium text-foreground">Drop a CSV here, or choose a file</p>
              <p className="text-xs text-[var(--md-muted)]">
                {selectedFile ? selectedFile.name : 'No file chosen'}
              </p>
            </div>

            {selectedFile ? (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={uploading}
                  onClick={handleRemoveFile}
                  className="h-auto min-h-11 px-0 text-sm font-medium text-[var(--md-muted)] hover:bg-transparent hover:text-foreground"
                >
                  Remove file
                </Button>
              </div>
            ) : null}

            {fileError ? (
              <p className="text-xs text-destructive">{fileError}</p>
            ) : null}
          </div>

          {uploadError ? (
            <p role="alert" className="text-sm text-destructive">
              {uploadError}
            </p>
          ) : null}

          <div>
            <Button
              type="button"
              variant="primary"
              pending={uploading}
              onClick={() => {
                void handleUpload()
              }}
              className="min-h-11"
            >
              {!uploading ? <Upload aria-hidden="true" className="size-4" /> : null}
              Upload catalog
            </Button>
          </div>
        </div>
      </DashboardPanel>

      {outcome ? <CatalogImportResultPanel outcome={outcome} backState={backState} /> : null}
    </div>
  )
}
