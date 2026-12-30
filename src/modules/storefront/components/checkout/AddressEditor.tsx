import type { ReactNode } from 'react'
import { MapPin } from 'lucide-react'
import {
  isCheckoutAddressComplete,
  type CheckoutAddressForm,
} from '@/modules/storefront/lib/checkout-address-form'
import { Button } from '@/shared/components'
import { cn } from '@/lib/utils'

function FieldLabel({
  htmlFor,
  label,
  children,
  className,
}: {
  htmlFor: string
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <label htmlFor={htmlFor} className={cn('block', className)}>
      <span className="mb-1.5 block text-xs font-semibold text-slate-600">
        {label}{' '}
        <abbr className="text-[var(--md-danger)] no-underline" title="Required">
          *
        </abbr>
      </span>
      {children}
    </label>
  )
}

const fieldClassName =
  'w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-[var(--store-theme,var(--md-green-600))] focus:ring-2 focus:ring-[var(--store-theme-soft,rgba(16,185,129,0.45))]'

export function AddressEditor({
  value,
  error,
  mapEnabled,
  mapPinned,
  saving,
  onChange,
  onCancel,
  onSave,
  onPinMap,
}: {
  value: CheckoutAddressForm
  error: string
  mapEnabled: boolean
  mapPinned: boolean
  saving: boolean
  onChange: (value: CheckoutAddressForm) => void
  onCancel: () => void
  onSave: () => void
  onPinMap: () => void
}) {
  const canSave =
    isCheckoutAddressComplete(value, { mapEnabled, mapPinned }) && !saving

  return (
    <div data-map-enabled={mapEnabled ? 'true' : 'false'}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FieldLabel htmlFor="checkout-addr-name" label="Name">
          <input
            id="checkout-addr-name"
            value={value.name}
            autoFocus
            autoComplete="name"
            aria-required
            aria-label="Name"
            onChange={(event) => onChange({ ...value, name: event.target.value })}
            className={cn(fieldClassName, 'h-11')}
          />
        </FieldLabel>
        <FieldLabel htmlFor="checkout-addr-phone" label="Phone number">
          <input
            id="checkout-addr-phone"
            value={value.contactNumber}
            autoComplete="tel"
            inputMode="numeric"
            maxLength={10}
            aria-required
            aria-label="Phone number"
            placeholder="10-digit mobile"
            onChange={(event) =>
              onChange({
                ...value,
                contactNumber: event.target.value.replace(/\D/g, '').slice(0, 10),
              })
            }
            className={cn(fieldClassName, 'h-11')}
          />
        </FieldLabel>
        <FieldLabel htmlFor="checkout-addr-text" label="Address" className="sm:col-span-2">
          <textarea
            id="checkout-addr-text"
            value={value.address1}
            rows={2}
            autoComplete="street-address"
            aria-required
            aria-label="Address"
            placeholder="House, street, locality"
            onChange={(event) =>
              onChange({ ...value, address1: event.target.value, address2: '' })
            }
            className={cn(fieldClassName, 'min-h-[4.5rem] resize-y py-2.5')}
          />
        </FieldLabel>
        <FieldLabel htmlFor="checkout-addr-city" label="City">
          <input
            id="checkout-addr-city"
            value={value.city}
            autoComplete="address-level2"
            aria-required
            aria-label="City"
            onChange={(event) => onChange({ ...value, city: event.target.value })}
            className={cn(fieldClassName, 'h-11')}
          />
        </FieldLabel>
        <FieldLabel htmlFor="checkout-addr-district" label="District">
          <input
            id="checkout-addr-district"
            value={value.district}
            aria-required
            aria-label="District"
            onChange={(event) => onChange({ ...value, district: event.target.value })}
            className={cn(fieldClassName, 'h-11')}
          />
        </FieldLabel>
        <FieldLabel htmlFor="checkout-addr-state" label="State">
          <input
            id="checkout-addr-state"
            value={value.state}
            autoComplete="address-level1"
            aria-required
            aria-label="State"
            onChange={(event) => onChange({ ...value, state: event.target.value })}
            className={cn(fieldClassName, 'h-11')}
          />
        </FieldLabel>
        <FieldLabel htmlFor="checkout-addr-zip" label="ZIP code">
          <input
            id="checkout-addr-zip"
            value={value.zipCode}
            autoComplete="postal-code"
            inputMode="numeric"
            maxLength={6}
            aria-required
            aria-label="ZIP code"
            placeholder="6-digit PIN"
            onChange={(event) =>
              onChange({
                ...value,
                zipCode: event.target.value.replace(/\D/g, '').slice(0, 6),
              })
            }
            className={cn(fieldClassName, 'h-11')}
          />
        </FieldLabel>
      </div>

      {mapEnabled ? (
        <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3">
          <p className="text-xs font-semibold text-slate-600">
            Google Map{' '}
            <abbr className="text-[var(--md-danger)] no-underline" title="Required">
              *
            </abbr>
          </p>
          <button
            type="button"
            onClick={onPinMap}
            className="mt-2 inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-[var(--store-theme,var(--md-green-700))] hover:border-slate-300"
          >
            <MapPin className="size-3.5" aria-hidden />
            Pin on Google Map
          </button>
          {mapPinned ? (
            <p className="mt-2 text-xs font-medium text-slate-600">Location pinned</p>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="mt-2 text-sm text-[var(--md-danger)]" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-11 rounded-full border-slate-200 px-5 text-slate-800"
          onClick={onCancel}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button
          type="button"
          className="h-11 rounded-full bg-[var(--store-theme,var(--md-green-800))] px-5 text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          onClick={onSave}
          disabled={!canSave}
        >
          {saving ? 'Saving…' : 'Save address'}
        </Button>
      </div>
    </div>
  )
}
