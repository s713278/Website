import { useRef, useState, type ChangeEvent } from 'react'
import { ImageIcon, UploadIcon, XIcon } from 'lucide-react'
import { Button, Spinner } from '@/shared/components/ui'
import { LoadError } from '@/shared/components/LoadError'
import type { VendorImageKind } from '@/shared/api'
import { cn } from '@/lib/utils'
import { imageSelectionError, VENDOR_IMAGE_ACCEPT } from '../../lib/onboarding-images'
import { useContextOnboardingStore } from '../../store/onboarding-store-context'
import type { ValidationIssue } from '../../types/onboarding'
import type { ResourceStatus } from '../../lib/onboarding-resume'
import { useSetupCopy } from './setup-copy'

export function StoreImageLoadNotice({ kind, onRetry }: { kind: VendorImageKind; onRetry: () => void }) {
  const copy = useSetupCopy()
  return <LoadError message={copy.savedImageLoadFailed(kind)} retryLabel={`Retry ${kind}`} onRetry={onRetry} />
}

/** The logo and banner inputs, side by side where there is room, with `note` under them. */
export function StoreImageInputs({ issues, savesReachStore, imageStates, onRetryImage, note }: {
  issues: ValidationIssue[]
  savesReachStore: boolean
  imageStates?: Record<VendorImageKind, ResourceStatus>
  onRetryImage?: (kind: VendorImageKind) => void
  note: string
}) {
  return (
    <div className="grid gap-4 pt-1 pb-5 @min-[32rem]:grid-cols-2">
      {(['logo', 'banner'] as const).map((kind) => (
        <StoreImageInput key={kind} kind={kind} issues={issues} savesReachStore={savesReachStore} loadState={imageStates?.[kind]} onRetry={onRetryImage ? () => onRetryImage(kind) : undefined} />
      ))}
      <p className="text-xs leading-5 text-[var(--ob-ink-soft)] @min-[32rem]:col-span-2">{note}</p>
    </div>
  )
}

export function StoreImageInput({ kind, issues, savesReachStore, loadState = 'loaded', onRetry }: {
  kind: VendorImageKind
  issues: ValidationIssue[]
  /** Whether saving sends the chosen image to the store, rather than only previewing it here. */
  savesReachStore: boolean
  loadState?: ResourceStatus
  onRetry?: () => void
}) {
  const copy = useSetupCopy()
  const inputRef = useRef<HTMLInputElement>(null)
  const chooseButtonRef = useRef<HTMLButtonElement>(null)
  const [selectionError, setSelectionError] = useState<string | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const runtime = useContextOnboardingStore((state) => state.runtime)
  const setImage = useContextOnboardingStore((state) => state.setImage)
  const isLogo = kind === 'logo'
  const file = isLogo ? runtime.logoFile : runtime.bannerFile
  const url = isLogo ? runtime.logoUrl : runtime.bannerUrl
  const label = isLogo ? 'Logo' : 'Banner'
  const id = `store-${kind}-file`
  const error = selectionError ?? issues.find((issue) => issue.field === id)?.message

  const selectImage = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!chosen) return
    const invalid = imageSelectionError(chosen, kind)
    if (invalid) {
      setSelectionError(copy.imageProblem(invalid))
      return
    }
    try {
      setImage(kind, chosen, URL.createObjectURL(chosen))
      setSelectionError(null)
    } catch {
      const message = 'This image could not be opened for preview. Choose another file.'
      setSelectionError(message)
    }
  }

  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-[var(--ob-line)] bg-[var(--ob-sheet)] p-4 text-[var(--ob-ink)] shadow-[0_1px_2px_rgba(16,36,29,0.04)]">
      <h3 className="text-sm font-semibold">{isLogo ? 'Store logo' : 'Home banner'}</h3>
      <p id={`${id}-guidance`} className="mt-1 text-xs leading-5 text-[var(--ob-ink-soft)] @min-[32rem]:min-h-10">
        {isLogo ? 'Recommended: 512 × 512 px · 1:1 square. Minimum: 200 × 200 px.' : 'Recommended: 2400 × 800 px · 3:1 wide. Minimum: 1200 × 400 px.'}
      </p>
      {/* Both boxes sit centred in wells of one height, so the square and the wide card balance. */}
      <div className="mt-3 flex items-center justify-center rounded-lg bg-[var(--ob-canvas)]/70 p-2 @min-[32rem]:min-h-44">
        <div className={cn(
          'relative',
          isLogo ? 'aspect-square w-40 max-w-full' : 'aspect-[3/1] w-full',
        )}>
          <button
            ref={chooseButtonRef}
            id={`${id}-button`}
            type="button"
            aria-label={`${url ? 'Replace' : 'Choose'} ${kind} image`}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={`${id}-guidance ${id}-formats${error ? ` ${id}-error` : ''}`}
            onClick={() => inputRef.current?.click()}
            className="absolute inset-0 grid size-full cursor-pointer grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden rounded-xl border-2 border-dashed border-[color-mix(in_srgb,var(--ob-ink-soft)_70%,var(--ob-line))] bg-[var(--ob-sheet)] p-0.5 text-[var(--ob-ink-soft)] outline-none transition-[border-color,background-color] duration-150 enabled:hover:border-[var(--ob-brand)] enabled:hover:bg-[var(--ob-brand-soft)] focus-visible:border-[var(--ob-brand)] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)] motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50"
          >
            {url && failedUrl !== url ? (
              <img src={url} alt={`${label} upload preview`} className={cn('size-full min-h-0 min-w-0 rounded-md', isLogo ? 'object-contain' : 'object-cover object-center')} onError={() => setFailedUrl(url)} />
            ) : (
              <span className="flex flex-col items-center gap-1.5 text-center text-xs">
                <ImageIcon className="size-6 shrink-0" aria-hidden="true" />
                <span className="font-medium">{url ? 'Preview unavailable' : `Upload ${kind}`}</span>
              </span>
            )}
          </button>
          {file ? (
            <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${kind} selection`} className="absolute top-1.5 right-1.5 z-10 size-6 cursor-pointer before:absolute before:-inset-[11px] before:content-[''] rounded-full bg-black/55 p-0 text-white hover:bg-[rgba(220,38,38,0.9)] hover:text-white focus-visible:ring-white dark:hover:bg-[rgba(220,38,38,0.9)]" onClick={() => {
              setImage(kind, null, null)
              setSelectionError(null)
              chooseButtonRef.current?.focus()
            }}><XIcon className="size-3" aria-hidden="true" /></Button>
          ) : null}
        </div>
      </div>
      <input ref={inputRef} id={id} type="file" aria-label={`Choose ${kind} image`} aria-invalid={Boolean(error) || undefined} aria-describedby={`${id}-guidance ${id}-formats${error ? ` ${id}-error` : ''}`} accept={VENDOR_IMAGE_ACCEPT} className="sr-only" tabIndex={-1} onChange={selectImage} />
      <Button type="button" variant="link" size="sm" className="mt-1 h-8 cursor-pointer px-0 text-xs text-[var(--ob-brand-ink)]" aria-describedby={`${id}-guidance ${id}-formats${error ? ` ${id}-error` : ''}`} onClick={() => inputRef.current?.click()}>
        <UploadIcon className="size-3.5" aria-hidden="true" />{url ? 'Replace' : 'Upload'} {kind}
      </Button>
      <p id={`${id}-formats`} className="mt-2 text-xs text-[var(--ob-ink-soft)]">JPEG, PNG, WebP or GIF · {isLogo ? '1' : '5'} MB max</p>
      <p className="mt-1 text-xs leading-5 text-[var(--ob-ink-soft)]">{isLogo ? copy.logoFit : 'Banner edges may be cropped. Keep important content in the centre.'}</p>
      {file ? <p className="mt-2 [overflow-wrap:anywhere] text-xs font-medium">{file.name} · {savesReachStore ? 'Not saved yet' : 'Preview only'}</p>
        : url ? <p className="mt-2 text-xs font-medium text-[var(--ob-brand-ink)]">Saved image</p> : null}
      {!file && (loadState === 'idle' || loadState === 'loading') ? <span className="mt-2 inline-flex"><Spinner label={`Loading saved ${kind}`} /></span> : null}
      {!file && loadState === 'failed' && onRetry ? <div className="mt-3"><StoreImageLoadNotice kind={kind} onRetry={onRetry} /></div> : null}
      {error ? <p id={`${id}-error`} className="mt-2 text-xs font-medium text-destructive">{error}</p> : null}
    </div>
  )
}
