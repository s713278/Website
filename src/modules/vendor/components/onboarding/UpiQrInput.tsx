import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ImageIcon, UploadIcon, XIcon } from 'lucide-react'
import { Button, Spinner } from '@/shared/components/ui'
import { LoadError } from '@/shared/components/LoadError'
import { vendorImagesService } from '@/shared/api'
import { cn } from '@/lib/utils'
import { UPI_QR_ACCEPT, upiQrSelectionError } from '../../lib/onboarding-upi-qr'
import { useContextOnboardingStore } from '../../store/onboarding-store-context'
import type { ValidationIssue } from '../../types/onboarding'
import type { ResourceStatus } from '../../lib/onboarding-resume'
import { useSetupCopy } from './setup-copy'

export function UpiQrInput({
  issues,
  vendorId,
  savesReachStore,
}: {
  issues: ValidationIssue[]
  vendorId: string | null
  savesReachStore: boolean
}) {
  const copy = useSetupCopy()
  const inputRef = useRef<HTMLInputElement>(null)
  const chooseButtonRef = useRef<HTMLButtonElement>(null)
  const [selectionError, setSelectionError] = useState<string | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [loadState, setLoadState] = useState<ResourceStatus>(vendorId ? 'loading' : 'loaded')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const runtime = useContextOnboardingStore((state) => state.runtime)
  const setUpiQr = useContextOnboardingStore((state) => state.setUpiQr)
  const restoreUpiQr = useContextOnboardingStore((state) => state.restoreUpiQr)
  const file = runtime.upiQrFile
  const url = runtime.upiQrUrl
  const id = 'upi-qr-file'
  const error = selectionError ?? issues.find((issue) => issue.field === id)?.message

  useEffect(() => {
    if (!vendorId) {
      setLoadState('loaded')
      return
    }
    const controller = new AbortController()
    setLoadState('loading')
    vendorImagesService.getUpiQr(vendorId, { signal: controller.signal }).then((saved) => {
      if (controller.signal.aborted) return
      restoreUpiQr(saved)
      setLoadState('loaded')
    }, () => {
      if (!controller.signal.aborted) setLoadState('failed')
    })
    return () => controller.abort()
  }, [vendorId, loadAttempt, restoreUpiQr])

  const selectImage = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!chosen) return
    const invalid = upiQrSelectionError(chosen)
    if (invalid) {
      setSelectionError(copy.imageProblem(invalid))
      return
    }
    try {
      setUpiQr(chosen, URL.createObjectURL(chosen))
      setSelectionError(null)
    } catch {
      setSelectionError('This image could not be opened for preview. Choose another file.')
    }
  }

  return (
    <div className="min-w-0 rounded-xl bg-[var(--ob-sheet)] p-4 ring-1 ring-[var(--ob-line)] @min-[32rem]:col-span-2">
      <h3 className="text-sm font-semibold">UPI QR code (optional)</h3>
      <p id={`${id}-guidance`} className="mt-1 text-xs leading-5 text-[var(--ob-ink-soft)]">
        {copy.upiQrNote}
      </p>
      <div className="relative mt-3 aspect-square w-40 max-w-full">
        <button
          ref={chooseButtonRef}
          id={`${id}-button`}
          type="button"
          aria-label={`${url ? 'Replace' : 'Choose'} UPI QR code`}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={`${id}-guidance ${id}-formats${error ? ` ${id}-error` : ''}`}
          onClick={() => inputRef.current?.click()}
          className="absolute inset-0 grid size-full cursor-pointer grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden rounded-xl border-2 border-dashed border-[var(--ob-ink-soft)] bg-[var(--ob-canvas)] p-0.5 text-[var(--ob-ink-soft)] outline-none transition-[border-color,background-color] duration-150 enabled:hover:border-[var(--ob-brand)] enabled:hover:bg-[var(--ob-brand-soft)] focus-visible:border-[var(--ob-brand)] focus-visible:ring-3 focus-visible:ring-[var(--ob-brand-soft)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {url && failedUrl !== url ? (
            <img src={url} alt="UPI QR upload preview" className="size-full min-h-0 min-w-0 rounded-md object-contain" onError={() => setFailedUrl(url)} />
          ) : (
            <span className="flex flex-col items-center gap-1.5 text-center text-xs">
              <ImageIcon className="size-6 shrink-0" aria-hidden="true" />
              <span className="font-medium">{url ? 'Preview unavailable' : 'No QR uploaded'}</span>
            </span>
          )}
        </button>
        {file ? (
          <Button type="button" variant="ghost" size="sm" aria-label="Remove QR selection" className="absolute top-1.5 right-1.5 z-10 size-6 cursor-pointer rounded-full bg-black/55 p-0 text-white hover:bg-[rgba(220,38,38,0.9)] hover:text-white focus-visible:ring-white dark:hover:bg-[rgba(220,38,38,0.9)]" onClick={() => {
            setUpiQr(null, null)
            setSelectionError(null)
            chooseButtonRef.current?.focus()
          }}><XIcon className="size-3" aria-hidden="true" /></Button>
        ) : null}
      </div>
      <input ref={inputRef} id={id} type="file" aria-label="Choose UPI QR code" aria-invalid={Boolean(error) || undefined} aria-describedby={`${id}-guidance ${id}-formats${error ? ` ${id}-error` : ''}`} accept={UPI_QR_ACCEPT} className="sr-only" tabIndex={-1} onChange={selectImage} />
      <Button type="button" variant="link" size="sm" className={cn('mt-1 h-8 cursor-pointer px-0 text-xs text-[var(--md-green-700)] dark:text-emerald-400')} aria-describedby={`${id}-guidance ${id}-formats${error ? ` ${id}-error` : ''}`} onClick={() => inputRef.current?.click()}>
        <UploadIcon className="size-3.5" aria-hidden="true" />{url ? 'Replace' : 'Upload'} QR
      </Button>
      <p id={`${id}-formats`} className="mt-2 text-xs text-[var(--ob-ink-soft)]">JPEG, PNG, WebP or GIF · 1 MB max</p>
      {file ? <p className="mt-2 break-all text-xs font-medium">{file.name} · {savesReachStore ? 'Not saved yet' : 'Draft in this tab until you Continue or Save payments'}</p>
        : url ? <p className="mt-2 text-xs font-medium text-[var(--ob-brand)]">Saved QR</p> : null}
      {!file && (loadState === 'idle' || loadState === 'loading') ? <span className="mt-2 inline-flex"><Spinner label="Loading saved QR" /></span> : null}
      {!file && loadState === 'failed' ? (
        <div className="mt-3">
          <LoadError message={copy.savedUpiQrLoadFailed} retryLabel="Retry QR" onRetry={() => setLoadAttempt((count) => count + 1)} />
        </div>
      ) : null}
      {error ? <p id={`${id}-error`} className="mt-2 text-xs text-destructive">{error}</p> : null}
    </div>
  )
}
