import { CameraIcon, ImagePlusIcon, Undo2Icon, XIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { Textarea } from '@/components/ui/textarea'
import { CATEGORY_IMAGE_ACCEPT, categoryImageSelectionError } from '@/modules/admin/lib/category-image'
import { ConfirmDialog } from '@/shared/components/ConfirmDialog'
import { FramedPhoto, SavedPhotoStatus, type PickedPhoto } from '@/shared/components/ProductPhoto'
import { useMediaQuery } from '@/shared/hooks/useMediaQuery'
import {
  EDITOR_BODY,
  EDITOR_HINT,
  EDITOR_TITLE,
  ON_PHOTO,
  PHOTO_EMPTY,
  PHOTO_FILLED,
  PHOTO_FRAME,
} from '@/shared/lib/product-editor-ui'
import { getErrorMessage, platformCategoriesService, type PlatformCategory, type PlatformCategoryDetails } from '@/shared/api'
import { Button, Label, LoadError, Skeleton } from '@/shared/components'
import { cn } from '@/shared/lib/utils'

const IMAGE_HINT = 'JPEG, PNG, WebP or GIF, up to 1\u00a0MB.'
const DESCRIPTION_HINT = 'What customers read about this category in every store.'

/**
 * The category editor while it reads, built like the product editor's: headings and hints are
 * already known, so they are real; the image the row already showed is shown; only the
 * description is a placeholder, shaped like its box.
 */
function CategoryEditorSkeleton({ row }: { row: PlatformCategory }) {
  return (
    <div aria-busy="true" className={EDITOR_BODY}>
      <span role="status" aria-label="Loading category details" className="sr-only">
        Loading category details
      </span>

      <div>
        <h3 className={EDITOR_TITLE}>Image</h3>
        {row.imageUrl ? (
          <div className={cn(PHOTO_FRAME, PHOTO_FILLED, 'relative mt-3 bg-slate-100')}>
            <FramedPhoto src={row.imageUrl} alt={`${row.name} category image`} />
          </div>
        ) : (
          <Skeleton className={cn(PHOTO_FRAME, PHOTO_EMPTY, 'mt-3')} />
        )}
        <p className={cn(EDITOR_HINT, 'mt-2.5')}>{IMAGE_HINT}</p>
      </div>

      <div className="grid gap-3">
        <div className="grid gap-0.5">
          <h3 className={EDITOR_TITLE}>Category description</h3>
          <p className={EDITOR_HINT}>{DESCRIPTION_HINT}</p>
        </div>
        <div className="grid h-28 content-start gap-3 rounded-lg border border-[var(--md-border)] bg-white p-4" aria-hidden>
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-3/5" />
        </div>
      </div>
    </div>
  )
}

type Loaded = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; category: PlatformCategoryDetails }

/**
 * One category's image and description, saved together by Save, like the product editor: a
 * chosen image is previewed until then and can be undone or chosen again. Name and business
 * type are shown, not edited.
 */
function EditorBody({
  row,
  onBusyChange,
  onDirtyChange,
  onImageSaved,
  onSaved,
}: {
  row: PlatformCategory
  onBusyChange: (busy: boolean) => void
  /** Whether the editor holds changes not yet saved. */
  onDirtyChange: (dirty: boolean) => void
  onImageSaved: (url: string) => void
  onSaved: (description: string) => void
}) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [retryToken, setRetryToken] = useState(0)
  const [description, setDescription] = useState('')
  const [picked, setPicked] = useState<PickedPhoto | null>(null)
  const [imageError, setImageError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const frameRef = useRef<HTMLButtonElement>(null)
  const descriptionId = useId()
  const hintId = useId()
  const imageHintId = useId()
  const imageStatusId = useId()
  const imageErrorId = useId()

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setLoaded({ status: 'loading' })
    void platformCategoriesService
      .get(row.id, { signal: controller.signal })
      .then((category) => {
        if (cancelled) return
        setLoaded({ status: 'ready', category })
        setDescription(category.description ?? '')
      })
      .catch(() => {
        if (!cancelled) setLoaded({ status: 'failed' })
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [row.id, retryToken])

  // A picked image's preview URL is released when it is replaced, undone, saved, or the editor closes.
  useEffect(() => (picked ? () => URL.revokeObjectURL(picked.url) : undefined), [picked])
  useEffect(() => onBusyChange(saving), [saving, onBusyChange])

  const ready = loaded.status === 'ready'
  const descriptionChanged = ready && description !== (loaded.category.description ?? '')
  const changed = descriptionChanged || picked !== null
  useEffect(() => onDirtyChange(changed), [changed, onDirtyChange])

  function choose(file: File | undefined) {
    if (!file || saving) return
    const invalid = categoryImageSelectionError(file)
    setImageError(invalid ?? '')
    if (!invalid) setPicked({ file, url: URL.createObjectURL(file) })
  }

  async function save() {
    if (!changed || loaded.status !== 'ready') return
    setSaveError('')
    setSaving(true)
    let imageSaved = false

    if (picked) {
      try {
        const url = await platformCategoriesService.uploadImage(row.id, picked.file)
        imageSaved = true
        onImageSaved(url)
        // Now the current image, so a retry after a failed description does not upload it again.
        setLoaded({ status: 'ready', category: { ...loaded.category, imageUrl: url } })
        setPicked(null)
      } catch (err) {
        // The previous image stays: nothing changed on the server.
        setSaveError(`Your image did not save. ${getErrorMessage(err, 'Could not upload this image.')}`)
        setSaving(false)
        return
      }
    }

    if (descriptionChanged) {
      try {
        await platformCategoriesService.saveDescription(loaded.category, description)
      } catch (err) {
        const message = getErrorMessage(err, 'Could not save the description.')
        setSaveError(imageSaved ? `Your image is saved, but the description is not. ${message}` : message)
        setSaving(false)
        return
      }
    }
    setSaving(false)
    onSaved(description)
  }

  const busy = saving
  const savedImageUrl = ready ? loaded.category.imageUrl : null
  const imageUrl = picked?.url ?? savedImageUrl

  return (
    <>
      <header className="flex items-start gap-3 border-b border-slate-100 px-5 pt-3 pb-3.5 sm:pt-5">
        <div className="min-w-0 flex-1">
          <DrawerTitle className="truncate text-xl">{row.name}</DrawerTitle>
          <DrawerDescription className="mt-0.5 text-sm text-[var(--md-muted)]">
            {row.businessType ? `${row.businessType} · ` : ''}Image and description every store shows.
          </DrawerDescription>
        </div>
        <DrawerClose asChild>
          <Button variant="ghost" size="sm" className="-mt-1 -mr-2.5 size-11 rounded-full px-0" aria-label="Close" disabled={busy}>
            <XIcon className="size-5" aria-hidden />
          </Button>
        </DrawerClose>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5">
        {loaded.status === 'loading' ? (
          <CategoryEditorSkeleton row={row} />
        ) : loaded.status === 'failed' ? (
          <LoadError
            className="my-5"
            message="Could not load this category's details."
            onRetry={() => setRetryToken((token) => token + 1)}
          />
        ) : (
          <div className={EDITOR_BODY}>
            <section className="grid gap-3">
              <h3 className={EDITOR_TITLE}>Image</h3>
              <div className="relative">
                <button
                  ref={frameRef}
                  type="button"
                  disabled={busy}
                  aria-label={imageUrl ? `Change the image of ${row.name}` : `Add an image of ${row.name}`}
                  aria-invalid={Boolean(imageError) || undefined}
                  aria-describedby={[imageStatusId, imageHintId, imageError ? imageErrorId : null].filter(Boolean).join(' ')}
                  className={cn(
                    PHOTO_FRAME,
                    'group relative block cursor-pointer outline-none focus-visible:ring-3 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-60',
                    imageUrl
                      ? cn(PHOTO_FILLED, 'bg-slate-100')
                      : cn(
                          PHOTO_EMPTY,
                          'border-2 border-dashed border-[var(--vc-tint-line)] bg-emerald-50/60 transition-colors enabled:hover:bg-emerald-50 motion-reduce:transition-none',
                        ),
                  )}
                  onClick={() => inputRef.current?.click()}
                >
                  {imageUrl ? (
                    <>
                      <FramedPhoto src={imageUrl} alt={picked ? 'New image preview' : `${row.name} category image`} />
                      <span
                        aria-hidden
                        className={cn(ON_PHOTO, 'right-3 transition-colors group-enabled:group-hover:bg-emerald-50 motion-reduce:transition-none')}
                      >
                        <CameraIcon className="size-4" />
                        Change image
                      </span>
                    </>
                  ) : (
                    <span className="grid h-full place-content-center justify-items-center gap-1 px-5 text-center">
                      <span className="font-display text-sm font-semibold">No image yet</span>
                      <span className="mt-3 inline-flex h-10 items-center gap-2 rounded-full bg-[var(--md-green-700)] px-5 text-sm font-semibold text-white">
                        <ImagePlusIcon className="size-4" aria-hidden />
                        Choose image
                      </span>
                    </span>
                  )}
                </button>
                {/* Beside the frame's button, not inside it: a button cannot hold another. */}
                {picked ? (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label="Undo image change"
                    className={cn(
                      ON_PHOTO,
                      'left-3 cursor-pointer outline-none after:absolute after:-inset-1 hover:bg-slate-100 focus-visible:ring-3 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-60',
                    )}
                    onClick={() => {
                      setImageError('')
                      setPicked(null)
                      frameRef.current?.focus()
                    }}
                  >
                    <Undo2Icon className="size-4" aria-hidden />
                    Undo
                  </button>
                ) : null}
              </div>
              <div className="grid gap-0.5">
                {picked ? (
                  // A long file name breaks wherever it must; the words after it stay whole.
                  <p id={imageStatusId} className="text-[0.8125rem] leading-5 font-semibold text-amber-800 [overflow-wrap:anywhere]">
                    {picked.file.name} · {'Not saved yet'}
                  </p>
                ) : savedImageUrl ? (
                  <SavedPhotoStatus id={imageStatusId} label="Saved image" />
                ) : null}
                <p id={imageHintId} className={EDITOR_HINT}>
                  {IMAGE_HINT}
                </p>
                {imageError ? (
                  <p id={imageErrorId} role="alert" className="mt-1 max-w-[60ch] text-[0.8125rem] leading-5 text-[var(--md-danger)]">
                    {imageError}
                  </p>
                ) : null}
              </div>
              <input
                ref={inputRef}
                type="file"
                accept={CATEGORY_IMAGE_ACCEPT}
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                aria-label="Choose an image"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  // Cleared so choosing the same file again still fires a change.
                  event.target.value = ''
                  choose(file)
                }}
              />
            </section>

            <section className="grid gap-3">
              <div className="grid gap-0.5">
                <Label htmlFor={descriptionId} className={EDITOR_TITLE}>
                  Category description
                </Label>
                <p id={hintId} className={EDITOR_HINT}>
                  {DESCRIPTION_HINT}
                </p>
              </div>
              <Textarea
                id={descriptionId}
                rows={4}
                value={description}
                disabled={saving}
                data-vaul-no-drag
                aria-describedby={hintId}
                className="field-sizing-content max-h-72 min-h-28 resize-y rounded-lg bg-white px-3.5 py-3 leading-6 md:leading-6"
                onChange={(event) => setDescription(event.target.value)}
              />
            </section>
          </div>
        )}
      </div>

      <footer className="grid gap-2 border-t border-slate-100 bg-card px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {saveError ? (
          <p role="alert" className="text-sm text-[var(--md-danger)]">
            {saveError}
          </p>
        ) : null}
        <div className="flex items-center gap-2 sm:justify-end">
          <p className="mr-auto hidden text-xs text-[var(--md-muted)] sm:block">{changed ? 'Unsaved changes' : ''}</p>
          <DrawerClose asChild>
            <Button variant="outline" className="hidden rounded-full bg-white px-5 sm:inline-flex" disabled={busy}>
              Cancel
            </Button>
          </DrawerClose>
          <Button
            className="w-full rounded-full sm:w-auto sm:px-7"
            disabled={!changed || busy}
            pending={saving}
            onClick={() => void save()}
          >
            Save
          </Button>
        </div>
      </footer>
    </>
  )
}

/**
 * The category editor's drawer: from the bottom on a phone, from the right from tablet width,
 * like the product editor. It cannot be dismissed while a save runs, and closing it with
 * unsaved changes asks first.
 */
export function CategoryEditor({
  category,
  onClose,
  onImageSaved,
  onSaved,
}: {
  /** The category being edited, as its row knows it, or null when the editor is closed. */
  category: PlatformCategory | null
  onClose: () => void
  /** The image saved, which the row can show even if the description then fails. */
  onImageSaved: (category: PlatformCategory, url: string) => void
  onSaved: (category: PlatformCategory, description: string) => void
}) {
  const wide = useMediaQuery('(min-width: 640px)')
  // The last category stays rendered while the drawer animates closed, so it does not empty first.
  const [shown, setShown] = useState(category)
  if (category && category !== shown) setShown(category)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const sheet = useRef<HTMLDivElement>(null)
  const discarding = useRef(false)

  // Every way of closing lands here: the close button, Cancel, Escape, a tap outside and a swipe.
  function requestClose() {
    if (busy) return
    if (dirty) setConfirming(true)
    else onClose()
  }

  return (
    <>
      <Drawer
        open={category !== null}
        direction={wide ? 'right' : 'bottom'}
        dismissible={!busy}
        autoFocus
        onOpenChange={(open) => {
          if (!open) requestClose()
        }}
      >
        {/* Portalled to <body>, outside `.vendor-console`, so it brings the console tokens with it. */}
        <DrawerContent ref={sheet} className="vendor-portal-scope">
          {shown ? (
            <EditorBody
              key={shown.id}
              row={shown}
              onBusyChange={setBusy}
              onDirtyChange={setDirty}
              onImageSaved={(url) => onImageSaved(shown, url)}
              onSaved={(description) => onSaved(shown, description)}
            />
          ) : null}
        </DrawerContent>
      </Drawer>
      <ConfirmDialog
        open={confirming}
        title="Discard your changes?"
        description={`Your changes to ${shown?.name ?? 'this category'} are not saved.`}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="danger"
        overSheet
        onConfirm={() => {
          discarding.current = true
          onClose()
        }}
        onOpenChange={setConfirming}
        onCloseAutoFocus={(event) => {
          // A discard leaves focus to the drawer's own close; keeping on returns it to the editor.
          if (discarding.current) {
            discarding.current = false
            return
          }
          event.preventDefault()
          sheet.current?.focus()
        }}
      />
    </>
  )
}
