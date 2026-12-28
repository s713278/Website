import { Link } from 'react-router-dom'
import { Store as StoreIcon, Truck } from 'lucide-react'
import { storePath } from '@/modules/storefront/lib/store-paths'
import type { Store } from '@/modules/storefront/types'
import { Button } from '@/shared/components'

export function CheckoutUnavailable({ store, onBack }: { store: Store; onBack: () => void }) {
  return (
    <main className="store-shell-inner flex flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <div className="mx-auto w-full max-w-md">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-orange-50 text-orange-600 ring-1 ring-orange-100">
          <Truck className="size-7" strokeWidth={1.75} aria-hidden />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-slate-900">
          Delivery isn't available right now
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-slate-600">
          {store.name} isn't accepting orders for delivery at the moment.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Button
            type="button"
            size="lg"
            className="h-12 rounded-xl bg-[var(--store-theme,var(--md-green-800))] px-6 text-white hover:opacity-90"
            onClick={onBack}
          >
            Back to cart
          </Button>
          <Link
            to={storePath(store.id)}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-6 text-sm font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50"
          >
            <StoreIcon className="size-4" aria-hidden />
            Browse store
          </Link>
        </div>
      </div>
    </main>
  )
}
