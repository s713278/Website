import { Button } from '@/shared/components'
import type { getSelectedAddress } from '@/shared/store/delivery-address-store'
import { cn } from '@/lib/utils'

export function DeliveryAddressCard({
  selected,
  onAddAddress,
}: {
  selected: ReturnType<typeof getSelectedAddress>
  onAddAddress: () => void
}) {
  return selected ? (
    <div className="rounded-2xl border border-[color-mix(in_srgb,var(--store-theme,#10b981)_28%,#ffffff)] bg-[linear-gradient(135deg,var(--store-theme-soft,rgba(16,185,129,0.12)),#ffffff)] px-4 py-3.5 shadow-sm">
      <p className="text-[0.68rem] font-bold uppercase tracking-[0.04em] text-[var(--store-theme,var(--md-green-700))]">
        Home
      </p>
      {selected.recipientName ? (
        <p className="mt-1 text-sm font-bold text-slate-900">{selected.recipientName}</p>
      ) : null}
      <p
        className={cn(
          'whitespace-pre-wrap text-[0.9rem] font-semibold leading-snug text-slate-900',
          selected.recipientName ? 'mt-0.5' : 'mt-1',
        )}
      >
        {selected.location}
      </p>
      {selected.contactNumber ? (
        <p className="mt-1.5 text-xs text-slate-500">+91 {selected.contactNumber}</p>
      ) : null}
    </div>
  ) : (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/80 px-4 py-4 text-center sm:py-5">
      <p className="text-sm text-slate-600">Add your delivery address</p>
      <Button
        type="button"
        className="mt-3 rounded-xl bg-[var(--store-theme,var(--md-green-800))] px-6 text-white hover:opacity-90"
        onClick={onAddAddress}
      >
        Add address
      </Button>
    </div>
  )
}
