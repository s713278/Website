import { presentManagedStoreStateNotice } from '@/modules/vendor/lib/store-state'
import type { StoreState } from '@/modules/vendor/types/dashboard'
import { cn } from '@/shared/lib/utils'

const TONE_CLASS: Record<'neutral' | 'success' | 'warning' | 'danger', { box: string; lead: string }> = {
  neutral: {
    box: 'border-[var(--vc-edge)] bg-slate-50/90 text-slate-700 dark:bg-slate-900/40 dark:text-slate-200',
    lead: 'text-foreground',
  },
  success: {
    box: 'border-[var(--vc-tint-line)] bg-[image:var(--vc-banner)] text-slate-700 dark:text-slate-200',
    lead: 'text-[var(--vc-tint-ink)]',
  },
  warning: {
    box: 'border-amber-300 bg-amber-50/70 text-slate-700 dark:border-amber-800 dark:bg-amber-950/30 dark:text-slate-200',
    lead: 'text-[var(--badge-warning-fg)]',
  },
  danger: {
    box: 'border-destructive/30 bg-destructive/[0.04] text-slate-700 dark:text-slate-200',
    lead: 'text-destructive',
  },
}

/**
 * Non-blocking store-state notice for an administrator viewing a store that is not open.
 * Replaces vendor-only blocking screens so every tab remains inspectable.
 */
export function ManagedStoreStateNotice({
  state,
  className,
}: {
  state: Exclude<StoreState, 'OPEN'>
  className?: string
}) {
  const notice = presentManagedStoreStateNotice(state)
  const styles = TONE_CLASS[notice.tone]

  return (
    <div
      role="status"
      aria-label="Store state"
      className={cn(
        'rounded-[var(--vc-radius)] border px-4 py-3 text-sm',
        styles.box,
        className,
      )}
    >
      <strong className={cn('font-semibold', styles.lead)}>Store state: {notice.label}</strong>
      {' — '}
      {notice.description}
    </div>
  )
}
