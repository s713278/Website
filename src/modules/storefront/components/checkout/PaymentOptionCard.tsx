import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { StorefrontCheckoutPayment } from '@/shared/api'
import {
  hasPrepaidDetails,
  paymentIcon,
  paymentNote,
} from '@/modules/storefront/components/checkout/checkout-helpers'
import { RadioMark } from '@/modules/storefront/components/checkout/checkout-primitives'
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
  const showDetails =
    checked &&
    (option.type === 'PRE_PAID' || option.type === 'ONLINE') &&
    hasPrepaidDetails(option)

  return (
    <div
      className={cn(
        'overflow-hidden rounded-2xl border transition',
        checked
          ? 'border-[var(--store-theme,var(--md-green-500))] bg-[var(--store-theme-soft,rgba(16,185,129,0.12))]'
          : 'border-slate-200 bg-white',
      )}
    >
      <label className="flex cursor-pointer items-center gap-3 px-4 py-3.5">
        <input
          type="radio"
          name="payment-method"
          checked={checked}
          onChange={onSelect}
          className="sr-only"
        />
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
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{option.label}</span>
          {subtitle ? <span className="mt-0.5 block text-xs text-slate-500">{subtitle}</span> : null}
        </span>
        <RadioMark checked={checked} />
      </label>

      {showDetails && option.details ? (
        <div className="px-4 pb-3.5">
          <PrepaidPaymentDetails details={option.details} />
        </div>
      ) : null}
    </div>
  )
}

function PrepaidPaymentDetails({
  details,
}: {
  details: NonNullable<StorefrontCheckoutPayment['details']>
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
    <div className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-sm">
      {qr ? (
        <div className="mb-3 flex flex-col items-center gap-2">
          <img
            src={qr}
            alt="UPI QR code"
            width={240}
            height={240}
            className="size-60 max-w-full rounded-lg border border-slate-200 bg-white object-contain"
          />
          <p className="text-center text-xs text-slate-500">Scan with any UPI app (GPay / PhonePe / Paytm) to pay.</p>
        </div>
      ) : null}
      {note ? <p className="mb-2.5 text-xs text-slate-500">{note}</p> : null}
      {holder ? (
        <div>
          <p className="text-xs font-medium text-slate-500">Name</p>
          <p className="mt-0.5 text-sm font-semibold text-slate-900">{holder}</p>
        </div>
      ) : null}
      {upi ? (
        <div className={cn(holder ? 'mt-2.5' : undefined)}>
          <p className="text-xs font-medium text-slate-500">UPI ID</p>
          <div className="mt-1 flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800">
              {upi}
            </p>
            <button
              type="button"
              onClick={() => void copyUpi()}
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
              aria-label={copied ? 'UPI ID copied' : 'Copy UPI ID'}
              title={copied ? 'Copied' : 'Copy'}
            >
              {copied ? (
                <Check className="size-4 text-[var(--store-theme,var(--md-green-700))]" />
              ) : (
                <Copy className="size-4" />
              )}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
