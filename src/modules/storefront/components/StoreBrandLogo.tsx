import { Leaf, MapPin } from 'lucide-react'
import { cn } from '@/lib/utils'

type StoreBrandLogoProps = {
  storeName: string
  logoUrl?: string
  location?: string
  pending?: boolean
  variant?: 'compact' | 'full'
  className?: string
}

/** Vendor storefront logo — mark + wordmark (no platform branding). */
export function StoreBrandLogo({
  storeName,
  logoUrl,
  location,
  pending = false,
  variant = 'full',
  className,
}: StoreBrandLogoProps) {
  const place = location?.trim()
  return (
    <div className={cn('flex min-w-0 items-center gap-2.5 sm:gap-3', className)}>
      {logoUrl ? (
        <img
          src={logoUrl}
          alt=""
          className="size-9 shrink-0 rounded-lg object-contain p-0.5 ring-1 ring-slate-200/80 sm:size-10 sm:rounded-[10px]"
        />
      ) : pending ? (
        <span
          className="inline-flex size-9 shrink-0 rounded-lg bg-slate-100 sm:size-10 sm:rounded-[10px]"
          aria-hidden
        />
      ) : (
        <span
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--store-theme,var(--md-green-600))] text-white sm:size-10 sm:rounded-[10px]"
          aria-hidden
        >
          <Leaf className="size-5 fill-current" strokeWidth={1.5} />
        </span>
      )}

      <div className={cn('min-w-0 leading-tight', variant === 'compact' && 'hidden sm:block')}>
        <p className="truncate font-display text-sm font-bold leading-4 tracking-tight text-slate-900 sm:text-base sm:leading-tight">
          {storeName}
        </p>
        {place ? (
          <p className="mt-0.5 flex min-w-0 items-center gap-0.5 text-[11px] font-medium leading-4 text-slate-500 sm:gap-1 sm:text-xs">
            <MapPin className="size-3 shrink-0 text-slate-400" strokeWidth={2} aria-hidden />
            <span className="min-w-0 truncate">{place}</span>
          </p>
        ) : null}
      </div>
    </div>
  )
}
