import { useEffect, useEffectEvent, useRef, useState, type ReactNode, type Ref, type ToggleEvent } from 'react'
import { CheckIcon, ChevronRightIcon, CircleAlertIcon, InfoIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/shared/components/ui'
import type { ValidationIssue } from '../../types/onboarding'
import type { ConfirmDialogState } from '@/shared/components/ConfirmDialog'

export type RequestConfirmation = (
  request: Omit<ConfirmDialogState, 'open'>,
) => void

export function FieldError({ issues, field }: { issues: ValidationIssue[]; field: string }) {
  const message = issues.find((item) => item.field === field)?.message
  return message ? <p id={`${field}-error`} className="mt-1.5 text-xs font-medium text-destructive">{message}</p> : null
}

/**
 * A form-field label.
 *
 * Deliberately not the `ob-eyebrow` treatment: that is the wizard's structural voice —
 * stage names, ledger keys, section markers — and applying it to eight fields in a grid
 * turns a form into a wall of capitals. This matches the shared `Input` label instead,
 * so a step that mixes both kinds of field reads as one form.
 */
export function FieldLabel({ htmlFor, children, optional }: { htmlFor?: string; children: ReactNode; optional?: boolean }) {
  const content = (
    <>
      {children}
      {optional ? <span className="ml-1.5 font-normal text-[var(--ob-ink-soft)]">(optional)</span> : null}
    </>
  )
  const className = 'mb-1.5 block text-sm font-medium text-[var(--ob-ink)]'
  return htmlFor ? (
    <label htmlFor={htmlFor} className={className}>{content}</label>
  ) : (
    <span className={className}>{content}</span>
  )
}

/**
 * A titled block of related settings inside a step.
 *
 * Steps 6-9 ask for a lot at once, and an undivided run of inputs makes a vendor read
 * every one to find the thing they came to change. The section is a hairline-ruled
 * band rather than a nested card: cards inside a card is the look the redesign is
 * getting rid of.
 */
export function StepSection({
  title,
  description,
  aside,
  children,
  className,
  id,
}: {
  title: string
  description?: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
  id?: string
}) {
  const headingId = id ? `${id}-heading` : undefined
  return (
    <section aria-labelledby={headingId} className={cn('mt-7 border-t border-[var(--ob-line)] pt-6 first:mt-0 first:border-t-0 first:pt-0', className)}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h3 id={headingId} className="font-display text-[0.9375rem] leading-5 font-semibold tracking-[-0.01em] text-[var(--ob-ink)]">
            {title}
          </h3>
          {description ? <p className="mt-1 text-sm leading-5 text-[var(--ob-ink-soft)]">{description}</p> : null}
        </div>
        {aside ? <div className="shrink-0">{aside}</div> : null}
      </div>
      {children}
    </section>
  )
}

const hintTones = {
  neutral: {
    Icon: InfoIcon,
    shell: 'border-[var(--ob-line)] bg-[var(--ob-canvas)] text-[var(--ob-ink-soft)]',
    icon: 'text-[var(--ob-ink-soft)]',
  },
  brand: {
    Icon: InfoIcon,
    shell: 'border-[color-mix(in_srgb,var(--ob-brand)_30%,var(--ob-line))] bg-[var(--ob-brand-soft)] text-[var(--ob-ink)]',
    icon: 'text-[var(--ob-brand-ink)]',
  },
  warning: {
    Icon: CircleAlertIcon,
    shell: 'border-[color-mix(in_srgb,var(--md-warning)_35%,var(--ob-line))] bg-amber-50 text-amber-900 dark:bg-amber-950/35 dark:text-amber-100',
    icon: 'text-amber-700 dark:text-amber-300',
  },
  // `text-destructive` on a red tint is under 4.5:1, so the words take a deeper red.
  error: {
    Icon: CircleAlertIcon,
    shell: 'border-destructive/30 bg-destructive/5 text-red-800 dark:bg-destructive/15 dark:text-red-200',
    icon: 'text-destructive dark:text-red-300',
  },
}

/**
 * A short aside: what a field is for, what happens next, what demo mode is doing. Kept to
 * one visual form with a tone, so a vendor learns to read these once instead of per step.
 * `StepNotice` is this with a live-region role.
 */
export function Hint({
  tone = 'neutral',
  icon,
  role,
  children,
  className,
}: {
  tone?: keyof typeof hintTones
  icon?: ReactNode
  role?: 'status' | 'alert'
  children: ReactNode
  className?: string
}) {
  const { Icon, shell, icon: iconTone } = hintTones[tone]
  return (
    <div role={role} className={cn('flex gap-2.5 rounded-lg border px-3 py-2.5 text-sm leading-5', shell, className)}>
      <span className={cn('mt-0.5 shrink-0 [&>svg]:size-4', iconTone)} aria-hidden="true">
        {icon ?? <Icon />}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/**
 * A category's collapsible panel, after the design reference's `.ob-cat-panel`: a left chevron
 * disc, the name and a short status line, and a count pill, with a brand border and soft lift
 * while open.
 * Steps 5 and 6 share it so the two catalog steps read as one place.
 *
 * Deliberately still a `<details>`: the wizard's `focusField` reopens a collapsed group by
 * setting `open` on the nearest one (`closest('details')`), and native disclosure keeps the keyboard and
 * screen-reader behaviour that a hand-rolled version would have to reproduce.
 */
export function CategoryPanel({
  id,
  open,
  onToggle,
  name,
  meta,
  count,
  error,
  attention = false,
  children,
}: {
  id: string
  open: boolean
  onToggle: (event: ToggleEvent<HTMLDetailsElement>) => void
  name: string
  meta: string
  count: number
  /**
   * The group holds catalog work an earlier edit left missing: an amber outline, with the
   * `meta` line (which should say what is missing) in amber too.
   */
  attention?: boolean
  /**
   * A validation message for the whole group, shown first in the body, right under the summary.
   * Not below the panel: a list that loads after the panel opens would push it out of view.
   */
  error?: string
  children: ReactNode
}) {
  return (
    <details
      id={id}
      open={open}
      onToggle={onToggle}
      data-attention={attention || undefined}
      className={cn(
        'group overflow-hidden rounded-xl border bg-[var(--ob-sheet)] shadow-[0_1px_2px_rgba(16,36,29,0.04)] transition-[border-color,box-shadow] duration-200 motion-reduce:transition-none',
        attention
          ? 'border-[color-mix(in_srgb,var(--md-warning)_60%,var(--ob-line))] shadow-[0_0_0_1px_color-mix(in_srgb,var(--md-warning)_22%,transparent)]'
          : 'border-[var(--ob-line)] open:border-[color-mix(in_srgb,var(--ob-brand)_45%,var(--ob-line))] open:shadow-[0_2px_8px_rgba(16,36,29,0.06)]',
      )}
    >
      <summary className="grid cursor-pointer list-none rounded-[inherit] group-open:rounded-b-none grid-cols-[auto_1fr_auto] items-center gap-2.5 px-3.5 py-3 outline-none transition-colors hover:bg-[var(--ob-canvas)]/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ob-brand)] motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden="true"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--ob-canvas)] text-[var(--ob-ink-soft)] transition-[rotate,background-color,color] group-open:rotate-90 group-open:bg-[var(--ob-brand-soft)] group-open:text-[var(--ob-brand-ink)] motion-reduce:transition-none"
        >
          <ChevronRightIcon className="size-3.5" strokeWidth={2.6} />
        </span>
        <div className="min-w-0">
          <h3 className="truncate font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-[var(--ob-ink)]">{name}</h3>
          <p className={cn('ob-numeric mt-0.5 text-xs', attention ? 'font-medium text-amber-800 dark:text-amber-200' : 'text-[var(--ob-ink-soft)]')}>{meta}</p>
        </div>
        <span className="ob-numeric inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[var(--ob-canvas)] px-1.5 text-xs font-bold text-[var(--ob-ink-soft)] group-open:bg-[var(--ob-brand-soft)] group-open:text-[var(--ob-brand-ink)]">
          {count}
        </span>
      </summary>
      <div className="border-t border-[var(--ob-line-soft)] px-3 pt-3 pb-3.5 max-[30rem]:px-2">
        {error ? <p id={`${id}-error`} className="mb-3 text-xs font-medium text-destructive">{error}</p> : null}
        {children}
      </div>
    </details>
  )
}

/** The one input shell every text field in the wizard uses. */
export const fieldShell =
  'h-11 w-full rounded-lg border border-[var(--ob-line)] bg-[var(--ob-sheet)] px-3 text-sm text-[var(--ob-ink)] caret-[var(--ob-brand)] shadow-[0_1px_2px_rgba(16,36,29,0.05)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--ob-ink-soft)] enabled:not-focus:hover:border-[color-mix(in_srgb,var(--ob-brand)_38%,var(--ob-line))] focus:border-[var(--ob-brand)] focus:ring-3 focus:ring-[var(--ob-brand-soft)] disabled:opacity-60 motion-reduce:transition-none'

/**
 * `fieldShell` for the shared `Input`, whose own focus, dark and invalid classes would otherwise
 * win on Steps 7-9; `cn`, as inside `Input`, settles the overlaps. Keeps its 16px text on
 * phones, so iOS does not zoom on focus. Hover never repaints an invalid field's red border.
 */
export const stepInputClass = `${fieldShell} text-base md:text-sm focus-visible:border-[var(--ob-brand)] focus-visible:ring-[var(--ob-brand-soft)] enabled:not-focus:aria-invalid:hover:border-destructive aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-[var(--ob-sheet)] dark:aria-invalid:border-destructive`

/** Two tiles a row on phones, three once the form column is tablet-wide. */
export const choiceGrid = 'grid grid-cols-2 gap-2.5 @min-[30rem]:grid-cols-3 @min-[30rem]:gap-3'

export function ChoiceCard({
  selected,
  title,
  description,
  onClick,
  disabled,
  inactive,
  id,
  leading,
  footer,
  autoFocus,
  unsaved = false,
  ref,
}: {
  selected: boolean
  /** An optional extra chosen here and not in the account yet: a dashed outline, nothing else. */
  unsaved?: boolean
  title: string
  description?: string | null
  onClick: () => void
  disabled?: boolean
  /** Looks unavailable but stays clickable, so the step can explain why. */
  inactive?: boolean
  id?: string
  leading?: ReactNode
  /** Extra detail under the title, such as how a product is measured. */
  footer?: ReactNode
  autoFocus?: boolean
  ref?: Ref<HTMLButtonElement>
}) {
  const muted = disabled || inactive
  return (
    <button
      ref={ref}
      id={id}
      type="button"
      aria-pressed={selected}
      aria-disabled={inactive || undefined}
      disabled={disabled}
      autoFocus={autoFocus}
      onClick={onClick}
      className={cn(
        // Chosen is an emerald border plus a mint fill, as in the design reference.
        // Every pick control in the wizard wears the same mark so a vendor learns it once.
        // Focus is an offset outline, so it never reads as chosen.
        'relative flex min-h-32 w-full cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border px-3 py-4 text-center shadow-[0_1px_2px_rgba(16,36,29,0.04)] @min-[30rem]:min-h-26 @min-[30rem]:gap-2 @min-[30rem]:py-3.5 outline-none transition-[border-color,background-color,box-shadow,translate] duration-200 ease-out focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)] motion-reduce:transition-none',
        selected
          ? 'border-[var(--ob-brand)] bg-[var(--ob-brand-soft)]'
          : 'border-[var(--ob-line)] bg-[var(--ob-sheet)]',
        unsaved && 'border-2 border-dashed',
        !selected && !muted && 'hover:-translate-y-0.5 hover:border-[color-mix(in_srgb,var(--ob-brand)_55%,var(--ob-line))] hover:shadow-[0_6px_16px_-8px_rgba(16,36,29,0.22)] motion-reduce:hover:translate-y-0',
        // Cards with detail under the title line their icons up; the detail sits at the foot.
        Boolean(footer) && 'justify-start',
        muted && 'cursor-not-allowed opacity-50',
      )}
    >
      {leading}
      <span className="min-w-0">
        <span className={cn('line-clamp-2 text-sm leading-5 font-semibold text-[var(--ob-ink)]', selected && 'text-[var(--md-green-800)] dark:text-[var(--ob-ink)]')}>{title}</span>
        {/* The outline is visual only. */}
        {unsaved ? <span className="sr-only">, not saved</span> : null}
        {description ? <span className="mt-1 line-clamp-2 block text-xs leading-4 text-[var(--ob-ink-soft)]">{description}</span> : null}
      </span>
      {footer}
      <span
        className={cn(
          'absolute top-2 right-2 grid size-5 place-items-center rounded-full transition-opacity',
          selected ? 'bg-[var(--ob-brand)] text-white opacity-100' : 'opacity-0',
        )}
        aria-hidden="true"
      >
        {selected ? <CheckIcon className="size-3 stroke-[3]" /> : null}
      </span>
    </button>
  )
}

/**
 * A secondary brand-outline action: quieter than the footer's Continue. The `dark:` pairs
 * replace the outline button's own dark surface.
 */
export const brandOutline =
  'border-[color-mix(in_srgb,var(--ob-brand)_40%,var(--ob-line))] bg-[var(--ob-sheet)] text-[var(--ob-brand-ink)] hover:border-[var(--ob-brand)] hover:bg-[var(--ob-brand-soft)] hover:text-[var(--ob-brand-ink)] dark:border-[color-mix(in_srgb,var(--ob-brand)_55%,var(--ob-line))] dark:bg-[var(--ob-sheet)] dark:hover:bg-[var(--ob-brand-soft)]'

/**
 * The next-set action under a catalog grid. The first press is the vendor's; after it the
 * button gives way to an invisible marker, and each next set loads when the marker scrolls
 * into view. The press moves focus to the first card it reveals, since the button leaves.
 * With `pressOnly`, or without IntersectionObserver, the button stays and every set needs a
 * press. A disabled button stays focusable, so a press that reveals no card keeps focus on
 * it. Key it by the list it pages so a new search starts with the button again.
 */
export function LoadMoreButton({ label, disabled, pressOnly = false, shownCount, onClick }: {
  label: string
  disabled: boolean
  /** Keep the button and load only on presses, as while a search filters loaded pages client-side. */
  pressOnly?: boolean
  /**
   * How many cards show. A set revealed from loaded items never passes through `disabled`, so a
   * change here is what watches the list end again when it is still in view.
   */
  shownCount?: number
  /**
   * `pressed` is true for the vendor's press, false for a load the scroll triggered; `hadFocus`
   * says whether the button held focus as it was pressed.
   */
  onClick: (pressed: boolean, hadFocus?: boolean) => void
}) {
  const sentinelRef = useRef<HTMLDivElement>(null)
  const [armed, setArmed] = useState(false)
  const autoLoad = armed && !pressOnly && typeof IntersectionObserver !== 'undefined'
  // Read at fire time, so a re-render does not rebuild the observer and fire it again.
  const loadOnScroll = useEffectEvent(() => onClick(false))

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!autoLoad || disabled || !sentinel) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) loadOnScroll()
    }, { root: document.getElementById('onboarding-form-scroll') })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [autoLoad, disabled, shownCount])

  if (autoLoad) return <div ref={sentinelRef} className="h-px w-full" aria-hidden="true" />

  return (
    <div className="flex justify-center pt-1">
      <Button
        variant="outline"
        className={cn(brandOutline, 'rounded-full px-5 aria-disabled:pointer-events-none aria-disabled:opacity-50')}
        // Not `disabled`: that would drop the focus of a vendor waiting on the next set.
        aria-disabled={disabled}
        onClick={(event) => {
          if (disabled) return
          setArmed(true)
          onClick(true, document.activeElement === event.currentTarget)
        }}
      >
        {label}
      </Button>
    </div>
  )
}

/** Placeholder tile heights, matched to the cards each catalog grid renders. */
const loadingTileHeight = {
  choice: 'h-32 @min-[30rem]:h-26',
  product: 'h-34 @min-[30rem]:h-30',
}

/** Below a catalog grid while its next set loads; the list's own sr-only status names the wait. */
export function MoreTilesLoading({ size }: { size: keyof typeof loadingTileHeight }) {
  return (
    <div aria-hidden="true" className={choiceGrid}>
      {Array.from({ length: 3 }, (_, index) => (
        <Skeleton key={index} className={cn('rounded-xl', loadingTileHeight[size])} />
      ))}
    </div>
  )
}
