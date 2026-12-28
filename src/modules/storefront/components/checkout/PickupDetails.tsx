import { MapPin, Store as StoreIcon } from 'lucide-react'
import type { StorefrontCheckoutOptions } from '@/shared/api'
import { PICKUP_SLOTS_MISSING } from '@/modules/storefront/components/checkout/checkout-helpers'
import { ChoiceRow } from '@/modules/storefront/components/checkout/checkout-primitives'
import { mapsSearchUrl } from '@/modules/storefront/lib/store-contact'
import type { Store } from '@/modules/storefront/types'

export function PickupDetails({
  store,
  pickupStores,
  selectedPickupStore,
  onSelectPickupStore,
  pickupSlotsConfigured,
}: {
  store: Store
  pickupStores: StorefrontCheckoutOptions['pickupStores']
  selectedPickupStore: StorefrontCheckoutOptions['pickupStores'][number] | null
  onSelectPickupStore: (id: string) => void
  pickupSlotsConfigured: boolean
}) {
  const storePickupPhone = (
    selectedPickupStore?.contactPhone ||
    store.phone ||
    store.supportWhatsapp ||
    ''
  )
    .replace(/\D/g, '')
    .slice(-10)
  const pickupMapsHref = selectedPickupStore
    ? mapsSearchUrl({
        label: selectedPickupStore.address ?? selectedPickupStore.name,
        latitude:
          selectedPickupStore.latitude != null ? String(selectedPickupStore.latitude) : undefined,
        longitude:
          selectedPickupStore.longitude != null ? String(selectedPickupStore.longitude) : undefined,
      })
    : undefined

  return (
    <>
      {pickupStores.length > 1 ? (
        <div className="mb-3 space-y-2.5">
          {pickupStores.map((storeOption) => (
            <ChoiceRow
              key={storeOption.id}
              checked={selectedPickupStore?.id === storeOption.id}
              onChange={() => onSelectPickupStore(storeOption.id)}
              name="pickup-store"
              title={storeOption.name}
              subtitle={storeOption.address ?? undefined}
              icon={StoreIcon}
            />
          ))}
        </div>
      ) : null}
      <div className="rounded-2xl border border-[color-mix(in_srgb,var(--store-theme,#10b981)_28%,#ffffff)] bg-[linear-gradient(135deg,var(--store-theme-soft,rgba(16,185,129,0.12)),#ffffff)] px-4 py-3.5 shadow-sm">
        <p className="text-[0.68rem] font-bold uppercase tracking-[0.04em] text-[var(--store-theme,var(--md-green-700))]">
          In-store
        </p>
        <p className="mt-1 text-[0.9rem] font-semibold leading-snug text-slate-900">
          {selectedPickupStore?.name ?? store.name}
        </p>
        {(selectedPickupStore?.address || store.location) ? (
          <p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-700">
            {selectedPickupStore?.address || store.location}
          </p>
        ) : null}
        {selectedPickupStore?.readyInMinutes != null ? (
          <p className="mt-1.5 text-xs text-slate-500">
            Ready in about {selectedPickupStore.readyInMinutes} minutes
          </p>
        ) : null}
        {selectedPickupStore?.contactName || storePickupPhone.length === 10 ? (
          <p className="mt-1.5 text-xs text-slate-500">
            Contact:{' '}
            {[
              selectedPickupStore?.contactName,
              storePickupPhone.length === 10 ? `+91 ${storePickupPhone}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        ) : null}
        {pickupMapsHref ? (
          <a
            href={pickupMapsHref}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-[var(--store-theme,var(--md-green-700))] hover:underline"
          >
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            Open in Maps
          </a>
        ) : null}
      </div>
      {!pickupSlotsConfigured ? (
        <p className="mt-3 text-sm text-amber-800">{PICKUP_SLOTS_MISSING}</p>
      ) : null}
    </>
  )
}
