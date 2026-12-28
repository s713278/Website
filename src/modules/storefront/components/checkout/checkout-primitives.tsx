import type { ReactNode } from 'react'
import { Check, type Banknote, type MapPin } from 'lucide-react'
import type { StorefrontCheckoutOptions } from '@/shared/api'
import { cn } from '@/lib/utils'

export function CheckoutSection({
  icon: Icon,
  title,
  hint,
  action,
  children,
}: {
  icon: typeof MapPin
  title: string
  hint?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex gap-3.5 sm:gap-4">
      <span className="mt-0.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--store-theme-soft,rgba(16,185,129,0.14))] text-[var(--store-theme,var(--md-green-700))]">
        <Icon className="size-5" strokeWidth={1.75} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-[15px] font-bold text-slate-900">{title}</h2>
          {action}
        </div>
        {hint ? <p className="mt-0.5 text-sm text-slate-500">{hint}</p> : null}
        <div className="mt-3">{children}</div>
      </div>
    </section>
  )
}

export function SlotChipGrid({
  name,
  slots,
  selectedId,
  onSelect,
}: {
  name: string
  slots: StorefrontCheckoutOptions['deliverySlots']
  selectedId: string
  onSelect: (id: string) => void
}) {
  return (
    <div
      className={cn(
        'grid gap-2',
        slots.length <= 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3',
      )}
      role="radiogroup"
      aria-label={name === 'pickup-slot' ? 'Pickup time' : 'Delivery time'}
    >
      {slots.map((slot) => {
        const checked = selectedId === slot.id
        return (
          <label
            key={slot.id}
            className={cn(
              'flex cursor-pointer items-center justify-center rounded-xl border px-3 py-3.5 text-center transition sm:py-4',
              checked
                ? 'border-[var(--store-theme,var(--md-green-500))] bg-[var(--store-theme-soft,rgba(16,185,129,0.12))] text-[var(--store-theme,var(--md-green-800))]'
                : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300',
            )}
          >
            <input
              type="radio"
              name={name}
              checked={checked}
              onChange={() => onSelect(slot.id)}
              className="sr-only"
            />
            <span className="text-sm font-semibold leading-none">{slot.label}</span>
          </label>
        )
      })}
    </div>
  )
}

export function ChoiceRow({
  checked,
  onChange,
  name,
  title,
  subtitle,
  recommended,
  icon: Icon,
}: {
  checked: boolean
  onChange: () => void
  name: string
  title: string
  subtitle?: string
  recommended?: boolean
  icon?: typeof Banknote
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3.5 transition',
        checked
          ? 'border-[var(--store-theme,var(--md-green-500))] bg-[var(--store-theme-soft,rgba(16,185,129,0.12))]'
          : 'border-slate-200 bg-white hover:border-slate-300',
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      {Icon ? (
        <span
          className={cn(
            'inline-flex size-9 shrink-0 items-center justify-center rounded-xl',
            checked
              ? 'bg-white/80 text-[var(--store-theme,var(--md-green-700))]'
              : 'bg-slate-100 text-slate-600',
          )}
        >
          <Icon className="size-4" strokeWidth={1.75} aria-hidden />
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">{title}</span>
          {recommended ? (
            <span className="rounded-full bg-[var(--store-theme-soft,rgba(16,185,129,0.18))] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--store-theme,var(--md-green-700))]">
              Suggested
            </span>
          ) : null}
        </span>
        {subtitle ? <span className="mt-0.5 block text-xs text-slate-500">{subtitle}</span> : null}
      </span>
      <RadioMark checked={checked} />
    </label>
  )
}

export function RadioMark({ checked }: { checked: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex size-5 shrink-0 items-center justify-center rounded-full border-2',
        checked
          ? 'border-[var(--store-theme,var(--md-green-600))] bg-[var(--store-theme,var(--md-green-600))] text-white'
          : 'border-slate-300 bg-white',
      )}
    >
      {checked ? <Check className="size-3" strokeWidth={3} aria-hidden /> : null}
    </span>
  )
}
