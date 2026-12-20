import { CheckIcon, ImageIcon, ImageOffIcon, UploadIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { STORE_IMAGE_ACCEPT, storeImageSelectionError } from '@/modules/vendor/lib/store-image'
import { getErrorMessage, vendorImagesService, type VendorImageKind } from '@/shared/api'
import { Button, LoadError, Skeleton } from '@/shared/components'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { cn } from '@/shared/lib/utils'

type SlotCopy = {
  title: string
  shortLabel: string
  alt: string
  hint: string
  emptyNote: string
  frameClass: string
  imageClass: string
}

const SLOTS: Record<VendorImageKind, SlotCopy> = {
  logo: {
    title: 'Store logo',
    shortLabel: 'logo',
    alt: 'Store logo',
    hint: 'Square (1:1) · JPEG, PNG, WebP or GIF · Max 1 MB',
    emptyNote: 'No logo uploaded yet',
    frameClass: 'aspect-square w-36 max-w-full',
    imageClass: 'size-full object-contain',
  },
  banner: {
    title: 'Home banner',
    shortLabel: 'banner',
    alt: 'Home banner',
    hint: 'Wide (3:1) · JPEG, PNG, WebP or GIF · Max 5 MB',
    emptyNote: 'No home banner uploaded yet',
    frameClass: 'aspect-[3/1] w-full',
    imageClass: 'size-full object-cover object-center',
  },
}

type ReadStatus = 'loading' | 'loaded' | 'failed'
type Feedback = { tone: 'success' | 'error'; message: string }

/**
 * One store-branding slot (logo or home banner) with independent read and upload lifecycle.
 *
 * Add and replace only — the backend offers no store-image delete endpoint.
 */
function StoreImageCard({ vendorId, kind }: { vendorId: string; kind: VendorImageKind }) {
  const slot = SLOTS[kind]
  const titleId = useId()
  const hintId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const uploadControllerRef = useRef<AbortController | null>(null)
  const uploadClaimRef = useRef(0)

  const [readStatus, setReadStatus] = useState<ReadStatus>('loading')
  const [url, setUrl] = useState<string | null>(null)
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  // Reset slot-local upload/preview state whenever the active store changes.
  useEffect(() => {
    uploadControllerRef.current?.abort()
    uploadControllerRef.current = null
    uploadClaimRef.current += 1
    setUrl(null)
    setBrokenUrl(null)
    setUploading(false)
    setFeedback(null)
    return () => {
      uploadControllerRef.current?.abort()
      uploadControllerRef.current = null
      uploadClaimRef.current += 1
    }
  }, [vendorId, kind])

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    setReadStatus('loading')

    void vendorImagesService
      .getImage(vendorId, kind, { signal: controller.signal })
      .then((savedUrl) => {
        if (cancelled) return
        setUrl(savedUrl)
        setBrokenUrl(null)
        setReadStatus('loaded')
      })
      .catch(() => {
        if (cancelled) return
        setReadStatus('failed')
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [vendorId, kind, reloadToken])

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    // Clear so choosing the same file again still triggers onChange.
    event.currentTarget.value = ''
    if (!file || uploading) return

    const invalid = storeImageSelectionError(kind, file)
    if (invalid) {
      setFeedback({ tone: 'error', message: invalid })
      return
    }

    uploadControllerRef.current?.abort()
    const controller = new AbortController()
    uploadControllerRef.current = controller
    const claim = ++uploadClaimRef.current

    setUploading(true)
    setFeedback(null)

    try {
      const nextUrl = await vendorImagesService.uploadImage(vendorId, kind, file, {
        signal: controller.signal,
      })
      if (controller.signal.aborted || claim !== uploadClaimRef.current) return
      setUrl(nextUrl)
      setBrokenUrl(null)
      setReadStatus('loaded')
      setFeedback({ tone: 'success', message: `${slot.title} updated.` })
    } catch (err: unknown) {
      if (controller.signal.aborted || claim !== uploadClaimRef.current) return
      setFeedback({
        tone: 'error',
        message: getErrorMessage(err, `Could not upload ${slot.title.toLowerCase()}. Please try again.`),
      })
    } finally {
      if (claim === uploadClaimRef.current) {
        setUploading(false)
      }
    }
  }

  const busy = readStatus === 'loading' || uploading
  const actionLabel = uploading ? 'Uploading…' : url ? `Replace ${slot.shortLabel}` : `Upload ${slot.shortLabel}`

  return (
    <section
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col rounded-xl border border-[var(--vc-rule)] bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={titleId} className="font-display text-sm font-semibold">
          {slot.title}
        </h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-11 rounded-full px-4"
          pending={uploading}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? null : <UploadIcon className="size-3.5" aria-hidden />}
          {actionLabel}
        </Button>
      </div>

      <p id={hintId} className="mt-1 text-xs text-[var(--md-muted)]">
        {slot.hint}
      </p>

      <div
        className={cn(
          'relative mt-3 flex items-center justify-center overflow-hidden rounded-xl border border-dashed border-[var(--vc-edge)] bg-slate-50',
          slot.frameClass,
        )}
      >
        {readStatus === 'loading' ? (
          <>
            <span role="status" aria-label={`Loading ${slot.title.toLowerCase()}`} className="sr-only">
              Loading {slot.title.toLowerCase()}
            </span>
            <Skeleton className="size-full rounded-none" />
          </>
        ) : url && brokenUrl !== url ? (
          <img
            src={url}
            alt={slot.alt}
            className={slot.imageClass}
            onError={() => setBrokenUrl(url)}
          />
        ) : (
          <span className="flex flex-col items-center gap-1.5 px-3 text-center text-xs text-[var(--md-muted)]">
            {url ? (
              <>
                <ImageOffIcon className="size-5 shrink-0" aria-hidden />
                <span>Preview unavailable</span>
              </>
            ) : (
              <>
                <ImageIcon className="size-5 shrink-0" aria-hidden />
                <span>{slot.emptyNote}</span>
              </>
            )}
          </span>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={STORE_IMAGE_ACCEPT}
        aria-label={`Choose ${slot.title.toLowerCase()} image`}
        aria-describedby={hintId}
        disabled={busy}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => void handleFileChange(event)}
      />

      {readStatus === 'failed' ? (
        <div className="mt-3">
          <LoadError
            message={`Could not load ${slot.title.toLowerCase()}.`}
            retryLabel={`Retry ${slot.shortLabel}`}
            onRetry={() => setReloadToken((token) => token + 1)}
          />
        </div>
      ) : null}

      {feedback?.tone === 'success' ? (
        <p role="status" className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--md-green-700)]">
          <CheckIcon className="size-3.5 shrink-0" aria-hidden />
          {feedback.message}
        </p>
      ) : null}

      {feedback?.tone === 'error' ? (
        <p role="alert" className="mt-2.5 text-xs text-[var(--md-danger)]">
          {feedback.message}
        </p>
      ) : null}
    </section>
  )
}

/**
 * Store branding images (`THUMBNAIL` logo and `HOMEBANNER` home banner).
 *
 * Shown on a vendor's own Settings in every store state. A managed store's are in Store setup.
 */
export function StoreImagesPanel({ vendorId }: { vendorId: string }) {
  return (
    <DashboardPanel title="Store branding">
      <div className="grid gap-4 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <StoreImageCard vendorId={vendorId} kind="logo" />
        <StoreImageCard vendorId={vendorId} kind="banner" />
      </div>
    </DashboardPanel>
  )
}
