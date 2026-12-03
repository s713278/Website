/**
 * Layout and copy the product editor shares with its loading skeleton, so nothing moves when
 * the values arrive.
 */
export const EDITOR_BODY = 'grid gap-8 py-5'
export const EDITOR_TITLE = 'font-display text-[0.95rem] leading-6 font-semibold'
export const EDITOR_HINT = 'max-w-[60ch] text-[0.8125rem] leading-5 text-[var(--md-muted)]'

/**
 * The photo's box. The photo always shows whole inside it. A box with a photo is 4:3 below
 * desktop width; a desktop window is too short for that at full width, so there its height
 * follows the window's, leaving the description in view. With no photo the box is shorter.
 */
export const PHOTO_FRAME = 'w-full overflow-hidden rounded-2xl'
export const PHOTO_FILLED = 'aspect-[4/3] lg:aspect-auto lg:h-[clamp(14rem,34dvh,18rem)]'
export const PHOTO_EMPTY = 'h-48'

/** A control set on the photo itself, such as "Change photo" and "Undo". */
export const ON_PHOTO =
  'absolute bottom-3 inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-slate-900 shadow-[0_2px_12px_rgba(15,23,42,0.28)]'

/**
 * The editor's words that differ by side: what a vendor's edit changes (their shop only) is not
 * what an administrator's does (what every store inherits). The side that opens the editor supplies them.
 */
export type ProductEditorCopy = {
  /** The current photo's alt text. */
  photoAlt: (productName: string) => string
  /** The empty photo box's title and the note under it. */
  photoEmptyTitle: string
  photoEmptyNote: string
  /** Leads the line under a framed photo: how it is cropped where it shows. Ends with a space. */
  photoCropNote: string
  descriptionHint: string
  descriptionPlaceholder: string
  /** Under the description: while it holds text, and while it is empty. */
  descriptionFilledNote: string
  descriptionEmptyNote: string
  featuresHint: string
  /** Under the editor's title, when a side has something to say about what its edits change. */
  overrideNote?: string
}

/** The line under the photo. With a photo in the frame, it also says how it is cropped. */
export function photoHint(framed: boolean, copy: ProductEditorCopy): string {
  const trim = framed ? copy.photoCropNote : ''
  return `${trim}JPEG, PNG, WebP or GIF, up to 3\u00a0MB.`
}

/** The feature table's frame, and its columns: label, detail, remove. A phone stacks the first two. */
export const FEATURE_TABLE = 'overflow-hidden rounded-lg border border-[var(--md-border)] bg-white'
export const FEATURE_COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_3rem] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_3rem]'
