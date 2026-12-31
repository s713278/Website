import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { StorefrontCheckoutPayment } from '@/shared/api'
import {
  paymentIcon,
  paymentNote,
} from '@/modules/storefront/components/checkout/checkout-helpers'
import { RadioMark } from '@/modules/storefront/components/checkout/checkout-primitives'
import { formatCurrency } from '@/shared/lib/utils'
import { cn } from '@/lib/utils'

export function PaymentOptionCard({
  option,
  checked,
  storeName,
  onSelect,
}: {
  option: StorefrontCheckoutPayment
  checked: boolean
  storeName: string
  onSelect: () => void
}) {
  const Icon = paymentIcon(option.type)
  const subtitle = paymentNote(option, storeName)

  return (
    <label
      className={cn(
        'flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-2xl border px-2.5 py-2.5 transition sm:gap-3 sm:px-3 sm:py-3',
        checked
          ? 'border-[var(--store-theme,var(--md-green-500))] bg-[var(--store-theme-soft,rgba(16,185,129,0.12))]'
          : 'border-slate-200 bg-white hover:border-slate-300',
      )}
    >
      <input
        type="radio"
        name="payment-method"
        checked={checked}
        onChange={onSelect}
        className="sr-only"
      />
      <span
        className={cn(
          'inline-flex size-8 shrink-0 items-center justify-center rounded-xl sm:size-9',
          checked
            ? 'bg-white/80 text-[var(--store-theme,var(--md-green-700))]'
            : 'bg-slate-100 text-slate-600',
        )}
      >
        <Icon className="size-4" strokeWidth={1.75} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-900">{option.label}</span>
        {subtitle ? (
          <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500 max-sm:sr-only sm:block sm:text-xs">
            {subtitle}
          </span>
        ) : null}
      </span>
      <RadioMark checked={checked} />
    </label>
  )
}

export function PrepaidPaymentPanel({
  details,
  amount,
}: {
  details: NonNullable<StorefrontCheckoutPayment['details']>
  amount: number
}) {
  const [copied, setCopied] = useState(false)
  const upi = details.upiAccount?.trim() ?? ''
  const holder = details.accountHolderName?.trim() ?? ''
  const qr = details.qrCode?.trim() ?? ''
  const note = details.paymentNote?.trim() ?? ''

  async function copyUpi() {
    if (!upi || !navigator.clipboard?.writeText) return
    try {
      await navigator.clipboard.writeText(upi)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      /* Clipboard may be blocked; the UPI id stays visible to copy manually. */
    }
  }

  return (
    <div className="mt-3 min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
      <p className="text-sm font-bold text-slate-900">Amount to pay {formatCurrency(amount)}</p>
      {note ? <p className="mt-1.5 text-xs text-slate-500">{note}</p> : null}

      <div
        className={cn(
          'mt-3 grid min-w-0 gap-3',
          qr
            ? 'md:grid-cols-[auto_minmax(0,1fr)] md:items-start lg:grid-cols-1 xl:grid-cols-[auto_minmax(0,1fr)]'
            : undefined,
        )}
      >
        {qr ? (
          <div className="flex min-w-0 flex-col items-center gap-2 md:items-start">
            <img
              src={qr}
              alt="UPI QR code"
              width={176}
              height={176}
              className="size-32 max-w-full rounded-lg border border-slate-200 bg-white object-contain sm:size-36 md:size-40 lg:size-36 xl:size-44"
            />
            <p className="text-center text-xs text-slate-500 md:text-left lg:text-center xl:text-left">
              Scan with any UPI app (GPay / PhonePe / Paytm) to pay.
            </p>
          </div>
        ) : null}

        <div className="min-w-0">
          {holder ? (
            <div>
              <p className="text-xs font-medium text-slate-500">Name</p>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">{holder}</p>
            </div>
          ) : null}
          {upi ? (
            <div className={cn(holder ? 'mt-2.5' : undefined)}>
              <p className="text-xs font-medium text-slate-500">UPI ID</p>
              <div className="mt-1 flex min-w-0 flex-col gap-2 xl:flex-row xl:items-center">
                <p className="w-full min-w-0 break-all rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800">
                  {upi}
                </p>
                <button
                  type="button"
                  onClick={() => void copyUpi()}
                  className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 xl:w-auto"
                  aria-label={copied ? 'UPI ID copied' : 'Copy UPI ID'}
                >
                  {copied ? (
                    <Check className="size-4 text-[var(--store-theme,var(--md-green-700))]" />
                  ) : (
                    <Copy className="size-4" />
                  )}
                  {copied ? 'Copied' : 'Copy UPI ID'}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
