import { cn } from '@/shared/lib/utils'

/**
 * The inline Retry beside a secondary read's "unavailable" note, where a full `LoadError` would
 * crowd out the content that did load. `label` names what it retries for screen readers.
 */
export function RetryButton({ label, onRetry, className }: { label: string; onRetry: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onRetry}
      className={cn(
        'inline-flex min-h-6 items-center rounded font-semibold text-[var(--vc-tint-ink)] underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/60 max-sm:min-h-11',
        className,
      )}
    >
      Retry
    </button>
  )
}
