import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export function ConsentRow({
  title,
  text,
  checked,
  onChange,
}: {
  title: string
  text: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className="border-t border-slate-100 pt-4">
      <label className="flex cursor-pointer gap-3 sm:gap-3.5">
        <span className="flex size-9 shrink-0 justify-end sm:size-10">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            className="sr-only"
          />
          <span
            className={cn(
              'mt-0.5 inline-flex size-5 items-center justify-center rounded-[5px] border-2',
              checked
                ? 'border-[var(--store-theme,var(--md-green-600))] bg-[var(--store-theme,var(--md-green-600))] text-white'
                : 'border-slate-300 bg-white',
            )}
          >
            {checked ? <Check className="size-3" strokeWidth={3} aria-hidden /> : null}
          </span>
        </span>
        <span className="min-w-0 flex-1 text-sm leading-relaxed text-slate-600">
          <span className="block font-semibold text-slate-900">{title}</span>
          {text ? <span className="mt-0.5 block">{text}</span> : null}
        </span>
      </label>
    </div>
  )
}
