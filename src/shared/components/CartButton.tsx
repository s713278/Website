import { Link } from 'react-router-dom'
import { ShoppingCart } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The cart icon every header shows. The caller decides whether it shows at all (only where
 * the session can hold a cart) and which cart it opens.
 */
export function CartButton({ to, count, className }: { to: string; count: number; className?: string }) {
  return (
    <Link
      to={to}
      className={cn(
        'relative inline-flex size-9 shrink-0 items-center justify-center overflow-visible rounded-full bg-slate-100 text-slate-700 transition hover:bg-slate-200 sm:size-10',
        className,
      )}
      aria-label={`Cart${count ? `, ${count} ${count === 1 ? 'item' : 'items'}` : ''}`}
    >
      <span className="relative inline-flex">
        <ShoppingCart className="size-[1.125rem]" strokeWidth={1.75} />
        {count > 0 ? (
          <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--store-theme,var(--md-green-600))] px-0.5 text-[10px] font-bold leading-none text-white">
            {count > 9 ? '9+' : count}
          </span>
        ) : null}
      </span>
    </Link>
  )
}
