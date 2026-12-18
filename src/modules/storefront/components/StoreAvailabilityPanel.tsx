import { Clock3, SearchX, Store, WifiOff } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/shared/components'
import {
  storefrontDemoStorePath,
  type StorefrontAvailability,
  type StorefrontAvailabilityKind,
} from '@/modules/storefront/lib/storefront-availability'
import { cn } from '@/lib/utils'

type StoreAvailabilityPanelProps = {
  availability: StorefrontAvailability
  onRetry?: () => void
  className?: string
}

function AvailabilityIcon({ kind }: { kind: StorefrontAvailabilityKind }) {
  const className = 'size-11 text-[var(--md-green-600)] sm:size-12'
  if (kind === 'inactive') return <Store className={className} strokeWidth={1.5} aria-hidden />
  if (kind === 'pending') return <Clock3 className={className} strokeWidth={1.5} aria-hidden />
  if (kind === 'load_failed') return <WifiOff className={className} strokeWidth={1.5} aria-hidden />
  return <SearchX className={className} strokeWidth={1.5} aria-hidden />
}

/**
 * Customer-facing empty card when a public storefront cannot open.
 * Layout follows the status-card reference; colours stay on the Mithra green theme.
 */
export function StoreAvailabilityPanel({ availability, onRetry, className }: StoreAvailabilityPanelProps) {
  return (
    <div
      className={cn(
        'flex min-h-screen flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6',
        'bg-white',
        className,
      )}
    >
      <article
        role="status"
        className="w-full max-w-[22.5rem] rounded-[1.75rem] border border-[var(--md-border)] bg-white px-7 pt-9 pb-7 text-center shadow-[var(--md-shadow)] sm:max-w-[24.5rem] sm:px-8 sm:pt-10 sm:pb-8"
      >
        <div className="relative mx-auto mb-6 grid size-[7.25rem] place-items-center sm:mb-7 sm:size-32">
          <span
            aria-hidden
            className="absolute inset-x-3 top-7 h-10 rounded-full bg-[var(--md-green-50)] sm:inset-x-4 sm:top-8 sm:h-11"
          />
          <span
            aria-hidden
            className="absolute top-3 left-4 size-2 rounded-full bg-[var(--md-green-100)] sm:left-5"
          />
          <span
            aria-hidden
            className="absolute right-5 bottom-5 size-1.5 rounded-full bg-[var(--md-green-100)]"
          />
          <span className="relative grid size-[5.25rem] place-items-center rounded-full bg-[var(--md-green-50)] ring-1 ring-[var(--md-green-100)] sm:size-24">
            <AvailabilityIcon kind={availability.kind} />
          </span>
        </div>

        <h1 className="font-display text-[1.35rem] font-bold tracking-tight text-[var(--md-ink)] sm:text-2xl">
          {availability.title}
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-[var(--md-muted)] sm:mt-3 sm:text-[0.95rem]">
          {availability.message}
        </p>

        <div className="mt-7 flex flex-col gap-2.5">
          <Button
            asChild
            fullWidth
            size="lg"
            className="h-12 rounded-full bg-[var(--md-green-600)] px-5 text-sm font-semibold text-white shadow-[0_10px_22px_rgba(5,150,105,0.35)] hover:bg-[var(--md-green-700)]"
          >
            <Link to={storefrontDemoStorePath()}>{availability.primaryLabel}</Link>
          </Button>
          {availability.showRetry && onRetry ? (
            <Button
              type="button"
              variant="outline"
              fullWidth
              className="h-11 rounded-full border-[var(--md-green-100)] text-[var(--md-green-800)] hover:bg-[var(--md-green-50)]"
              onClick={onRetry}
            >
              Try again
            </Button>
          ) : null}
        </div>
      </article>
    </div>
  )
}
