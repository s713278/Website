import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  CalendarDays,
  CreditCard,
  MapPin,
  Store as StoreIcon,
  Truck,
} from 'lucide-react'
import {
  deliveryFeeForCheckout,
  formatDeliveryEstimate,
  getErrorMessage,
  isLiveApi,
  ordersService,
  type StorefrontCheckoutOptions,
} from '@/shared/api'
import { AddressEditor } from '@/modules/storefront/components/checkout/AddressEditor'
import {
  ADDRESS_NOTE_EMPTY,
  ADDRESS_NOTE_SAVED,
  EMPTY_DELIVERY_METHODS,
  EMPTY_DELIVERY_SLOTS,
  EMPTY_PAYMENT_OPTIONS,
  EMPTY_PICKUP_STORES,
  PICKUP_SLOTS_MISSING,
  checkoutCustomerName,
  deliveryMethodHint,
  deliveryMethodLabel,
  hasPrepaidDetails,
} from '@/modules/storefront/components/checkout/checkout-helpers'
import {
  CheckoutSection,
  ChoiceRow,
  SlotChipGrid,
} from '@/modules/storefront/components/checkout/checkout-primitives'
import { CheckoutUnavailable } from '@/modules/storefront/components/checkout/CheckoutUnavailable'
import { ConsentRow } from '@/modules/storefront/components/checkout/ConsentRow'
import { DeliveryAddressCard } from '@/modules/storefront/components/checkout/DeliveryAddressCard'
import { OrderSummaryCard } from '@/modules/storefront/components/checkout/OrderSummaryCard'
import {
  PaymentOptionCard,
  PrepaidPaymentPanel,
} from '@/modules/storefront/components/checkout/PaymentOptionCard'
import { PickupDetails } from '@/modules/storefront/components/checkout/PickupDetails'
import {
  CheckoutMobileActions,
  PlaceOrderCta,
} from '@/modules/storefront/components/checkout/PlaceOrderActions'
import { StorefrontHeader } from '@/modules/storefront/components/StorefrontHeader'
import { priceDetailsFromSummary } from '@/modules/storefront/lib/cart-utils'
import {
  CHECKOUT_ADDRESS_MAP_ENABLED,
  checkoutAddressError,
  checkoutAddressFormFromPin,
  customerNameFromProfile,
  formatCheckoutAddress,
  type CheckoutAddressForm,
} from '@/modules/storefront/lib/checkout-address-form'
import {
  locationMapPath,
  storeCartPath,
  storeOrderSuccessPath,
} from '@/modules/storefront/lib/store-paths'
import {
  buildWhatsAppOrderMessage,
  openWhatsAppChat,
  reserveWhatsAppWindow,
  whatsappSendHref,
} from '@/modules/storefront/lib/whatsapp-order'
import { summaryFromLines, useCartStore } from '@/modules/storefront/store/cart-store'
import type { CartLine, Store } from '@/modules/storefront/types'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { Button } from '@/shared/components'
import {
  getSelectedAddress,
  useDeliveryAddressStore,
} from '@/shared/store/delivery-address-store'
import { cn } from '@/lib/utils'

type CheckoutViewProps = {
  store: Store
  lines: CartLine[]
  cartCount: number
  checkoutOptions?: StorefrontCheckoutOptions | null
  /** True when GET checkout_options failed (e.g. vendor delivery config missing). */
  checkoutUnavailable?: boolean
  onBack: () => void
}

export function CheckoutView({
  store,
  lines,
  cartCount,
  checkoutOptions = null,
  checkoutUnavailable = false,
  onBack,
}: CheckoutViewProps) {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const storedSummary = useCartStore((s) => s.summaries?.[store.id])
  const summary = useMemo(
    () => storedSummary ?? summaryFromLines(lines),
    [storedSummary, lines],
  )

  const user = useAuthStore((s) => s.user)
  const phone = user?.phone ?? ''
  const addresses = useDeliveryAddressStore((s) => s.addresses)
  const selectedId = useDeliveryAddressStore((s) => s.selectedId)
  const updateAddress = useDeliveryAddressStore((s) => s.updateAddress)
  const selected = getSelectedAddress(addresses, selectedId)

  const deliverySlots = checkoutOptions?.deliverySlots ?? EMPTY_DELIVERY_SLOTS
  const paymentOptions = checkoutOptions?.paymentOptions ?? EMPTY_PAYMENT_OPTIONS
  const deliveryMethods = checkoutOptions?.deliveryMethods ?? EMPTY_DELIVERY_METHODS
  const pickupStores = checkoutOptions?.pickupStores ?? EMPTY_PICKUP_STORES
  const estimateDates = checkoutOptions?.availableDeliveryDates ?? []
  const estimateLabel = formatDeliveryEstimate(estimateDates)
  const consentTitle = checkoutOptions?.consentTitle
  const consentText = checkoutOptions?.consentText
  const requiresConsent = Boolean(consentTitle || consentText)

  const defaultPaymentId =
    paymentOptions.find((option) => option.isDefault)?.id ?? paymentOptions[0]?.id ?? ''
  const defaultDeliveryMethod = deliveryMethods[0] ?? 'HOME_DELIVERY'
  const defaultPickupStoreId = pickupStores[0]?.id ?? ''

  const [deliverySlot, setDeliverySlot] = useState(deliverySlots[0]?.id ?? '')
  const [pickupStoreId, setPickupStoreId] = useState(defaultPickupStoreId)
  const [pickupSlot, setPickupSlot] = useState(pickupStores[0]?.pickupSlots[0]?.id ?? '')
  const [payment, setPayment] = useState(defaultPaymentId)
  const [deliveryMethod, setDeliveryMethod] =
    useState<StorefrontCheckoutOptions['deliveryMethods'][number]>(defaultDeliveryMethod)
  const [consentAccepted, setConsentAccepted] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [error, setError] = useState('')
  const [editingAddress, setEditingAddress] = useState(false)
  const [addressForm, setAddressForm] = useState<CheckoutAddressForm | null>(null)
  const [addressError, setAddressError] = useState('')
  const [addressSaving, setAddressSaving] = useState(false)
  const [addressMapPinned, setAddressMapPinned] = useState(false)

  useEffect(() => {
    if (!deliverySlots.some((slot) => slot.id === deliverySlot) && deliverySlots[0]) {
      setDeliverySlot(deliverySlots[0].id)
    }
  }, [deliverySlots, deliverySlot])

  useEffect(() => {
    if (!pickupStores.some((storeOption) => storeOption.id === pickupStoreId) && pickupStores[0]) {
      setPickupStoreId(pickupStores[0].id)
    }
  }, [pickupStores, pickupStoreId])

  const selectedPickupStore =
    pickupStores.find((storeOption) => storeOption.id === pickupStoreId) ?? pickupStores[0] ?? null
  const storePickupSlots = selectedPickupStore?.pickupSlots ?? EMPTY_DELIVERY_SLOTS
  const pickupSlots = storePickupSlots.length > 0 ? storePickupSlots : deliverySlots

  useEffect(() => {
    if (!pickupSlots.some((slot) => slot.id === pickupSlot) && pickupSlots[0]) {
      setPickupSlot(pickupSlots[0].id)
    }
  }, [pickupSlots, pickupSlot])

  useEffect(() => {
    if (!paymentOptions.some((option) => option.id === payment) && defaultPaymentId) {
      setPayment(defaultPaymentId)
    }
  }, [paymentOptions, payment, defaultPaymentId])

  useEffect(() => {
    if (!deliveryMethods.includes(deliveryMethod) && defaultDeliveryMethod) {
      setDeliveryMethod(defaultDeliveryMethod)
    }
  }, [deliveryMethods, deliveryMethod, defaultDeliveryMethod])

  useEffect(() => {
    setConsentAccepted(false)
  }, [consentTitle, consentText])

  const selectedSlot = deliverySlots.find((slot) => slot.id === deliverySlot)
  const selectedPickupSlot = pickupSlots.find((slot) => slot.id === pickupSlot)
  const isStorePickup = deliveryMethod === 'STORE_PICKUP'
  const pickupSlotsConfigured = pickupSlots.length > 0
  const deliveryDate = estimateDates[0] ?? selectedSlot?.date ?? ''
  // Item totals stay on the cart summary. The delivery line comes from checkout_options
  // shipping_config, which the cart payload does not include.
  const totals = useMemo(() => {
    const base = priceDetailsFromSummary(summary)
    if (isStorePickup) {
      return {
        ...base,
        delivery: 0,
        total: base.total - base.delivery,
      }
    }
    const quoted = deliveryFeeForCheckout({
      subtotal: base.subtotal,
      method: deliveryMethod,
      strategy: checkoutOptions?.shippingStrategyType,
      shipping: checkoutOptions?.shipping,
    })
    if (quoted == null) return base
    return {
      ...base,
      delivery: quoted,
      total: base.total - base.delivery + quoted,
    }
  }, [
    summary,
    deliveryMethod,
    isStorePickup,
    checkoutOptions?.shipping,
    checkoutOptions?.shippingStrategyType,
  ])

  const selectedPayment = paymentOptions.find((option) => option.id === payment)
  const selectedPaymentLabel = selectedPayment?.label ?? 'Payment'
  const needsDeliveryAddress = !isStorePickup
  const canPlace =
    (needsDeliveryAddress ? Boolean(selected) : true) &&
    !editingAddress &&
    Boolean(estimateLabel || deliverySlot || deliverySlots.length === 0 || isStorePickup) &&
    (!isStorePickup || (pickupSlotsConfigured && Boolean(selectedPickupSlot))) &&
    Boolean(payment || paymentOptions.length === 0) &&
    (!requiresConsent || consentAccepted) &&
    !placing

  function openAddressMap(editId?: string) {
    navigate(locationMapPath(store.id, { from: `${pathname}${search}`, editId }))
  }

  function startAddressEdit() {
    if (!selected) {
      openAddressMap()
      return
    }
    const draft = checkoutAddressFormFromPin({
      userName: user?.name,
      userPhone: phone,
      location: selected.location,
      city: selected.city,
      state: selected.state,
      zipCode: selected.zipCode,
      recipientName: selected.recipientName,
      contactNumber: selected.contactNumber,
      address1: selected.address1,
      address2: selected.address2,
      district: selected.district,
    })
    setAddressForm(draft)
    setAddressError('')
    setAddressMapPinned(
      Number.isFinite(selected.lat) && Number.isFinite(selected.lng),
    )
    setEditingAddress(true)
    if (!draft.name && user?.id) fillNameFromProfile(user.id)
  }

  function fillNameFromProfile(userId: string) {
    void ordersService
      .getCustomerProfile(userId)
      .then((payload) => {
        const name = customerNameFromProfile(payload)
        if (!name) return
        setAddressForm((current) =>
          current && !current.name.trim() ? { ...current, name } : current,
        )
      })
      .catch(() => {
        /* The form stays editable when the profile name cannot be read. */
      })
  }

  function cancelAddressEdit() {
    setEditingAddress(false)
    setAddressForm(null)
    setAddressError('')
    setAddressSaving(false)
    setAddressMapPinned(false)
  }

  async function saveAddressEdit() {
    if (!addressForm || !selected) {
      openAddressMap()
      return
    }

    const problem = checkoutAddressError(addressForm, {
      mapEnabled: CHECKOUT_ADDRESS_MAP_ENABLED,
      mapPinned: addressMapPinned,
    })
    if (problem) {
      setAddressError(problem)
      return
    }

    const location = formatCheckoutAddress(addressForm)
    const next = {
      location,
      lat: selected.lat,
      lng: selected.lng,
      city: addressForm.city.trim(),
      country: selected.country || 'India',
      zipCode: addressForm.zipCode.trim(),
      state: addressForm.state.trim(),
      district: addressForm.district.trim() || undefined,
      address1: addressForm.address1.trim(),
      address2: addressForm.address2.trim() || undefined,
      recipientName: addressForm.name.trim(),
      contactNumber: addressForm.contactNumber.trim(),
      backendAddressId: selected.backendAddressId,
    }

    setAddressSaving(true)
    setAddressError('')
    try {
      if (user?.id && isLiveApi()) {
        const backendAddressId = await ordersService.updateCustomerDeliveryAddress({
          userId: user.id,
          name: next.recipientName,
          location: next.location,
          lat: next.lat,
          lng: next.lng,
          city: next.city,
          country: next.country,
          zipCode: next.zipCode,
          state: next.state,
          district: next.district,
          address1: next.address1,
          address2: next.address2,
          setAsDefault: false,
        })
        if (backendAddressId) next.backendAddressId = backendAddressId
      }

      updateAddress(selected.id, next)
      setEditingAddress(false)
      setAddressForm(null)
      setAddressMapPinned(false)
      setError('')
    } catch (err) {
      setAddressError(getErrorMessage(err))
    } finally {
      setAddressSaving(false)
    }
  }

  async function placeOrderOnWhatsApp() {
    if (editingAddress) {
      setError('Save your delivery address to continue.')
      return
    }
    if (needsDeliveryAddress && !selected) {
      setError('Add a delivery address to continue.')
      openAddressMap()
      return
    }
    if (isStorePickup && !pickupSlotsConfigured) {
      setError(PICKUP_SLOTS_MISSING)
      return
    }
    if (isStorePickup && !selectedPickupSlot) {
      setError('Choose a pickup time to continue.')
      return
    }
    if (requiresConsent && !consentAccepted) {
      setError('Please accept the store terms to continue.')
      return
    }

    const whatsappWindow = reserveWhatsAppWindow(store.theme?.primaryColor)
    setPlacing(true)
    setError('')
    try {
      const order = await ordersService.placeOrder({
        storeId: store.id,
        storeName: store.name,
        address: selected?.location ?? store.name,
        phone: selected?.contactNumber || phone,
        note: [
          isStorePickup ? 'Method: Store pickup' : null,
          selectedPickupSlot
            ? `Slot: ${selectedPickupSlot.label}`
            : selectedSlot
              ? `Slot: ${selectedSlot.label}`
              : null,
          `Payment: ${selectedPaymentLabel}`,
        ]
          .filter(Boolean)
          .join(' · '),
        lines,
        deliveryFee: totals.delivery,
        total: totals.total,
        userId: user?.id,
        userName: selected?.recipientName || user?.name,
        addressId: selected?.backendAddressId ?? selected?.id,
        lat: selected?.lat,
        lng: selected?.lng,
        city: selected?.city,
        country: selected?.country,
        zipCode: selected?.zipCode,
        address1: selected?.address1,
        address2: selected?.address2,
        district: selected?.district,
        state: selected?.state,
        deliveryMethod,
        deliveryDate: isStorePickup ? undefined : deliveryDate,
        orderTimingType: checkoutOptions?.schedulingStrategy,
        paymentTypeId: selectedPayment?.id ?? payment,
        pickupAddressId: selectedPickupStore?.id,
        pickupSlot: selectedPickupSlot?.label,
      })

      if (order.addressId && selected) {
        useDeliveryAddressStore.getState().updateAddress(selected.id, {
          location: selected.location,
          lat: selected.lat,
          lng: selected.lng,
          city: selected.city,
          country: selected.country,
          zipCode: selected.zipCode,
          state: selected.state,
          district: selected.district,
          address1: selected.address1,
          address2: selected.address2,
          recipientName: selected.recipientName,
          contactNumber: selected.contactNumber,
          backendAddressId: order.addressId,
        })
      }

      // The backend prices the order; the checkout quote is only the fallback.
      const billed = order.bill
      const message = buildWhatsAppOrderMessage({
        orderId: order.id,
        storeName: store.name,
        customerName: checkoutCustomerName(selected?.recipientName, user?.name),
        location: selected?.location ?? (isStorePickup ? 'Store pickup' : ''),
        phone: selected?.contactNumber || phone,
        address1: selected?.address1,
        address2: selected?.address2,
        city: selected?.city,
        district: selected?.district,
        state: selected?.state,
        zipCode: selected?.zipCode,
        lines,
        subtotal: totals.subtotal,
        itemsSubTotal: totals.itemsSubTotal,
        deliveryFee: billed?.deliveryCharges ?? totals.delivery,
        packagingFee: totals.packaging,
        discount: totals.discount,
        serviceFee: billed?.serviceCharge ?? totals.service,
        total: billed?.amount ?? totals.total,
        paymentLabel: selectedPaymentLabel,
        deliveryMethodLabel: deliveryMethodLabel(deliveryMethod),
        deliverySlotLabel: selectedPickupSlot?.label ?? selectedSlot?.label,
        deliveryDateLabel: isStorePickup ? undefined : estimateLabel || deliveryDate || undefined,
      })

      const waLink = whatsappSendHref(store.phone ?? '', message)
      openWhatsAppChat(waLink, whatsappWindow)

      navigate(storeOrderSuccessPath(store.id, order.id), {
        replace: true,
        state: {
          storeName: store.name,
          whatsappMessage: message,
          whatsappHref: waLink,
        },
      })
    } catch (err) {
      whatsappWindow?.close()
      setError(getErrorMessage(err, 'Could not place order'))
    } finally {
      setPlacing(false)
    }
  }

  return (
    <>
      <StorefrontHeader store={store} cartCount={cartCount} />

      {checkoutUnavailable ? (
        <CheckoutUnavailable store={store} onBack={onBack} />
      ) : (
        <>
          <main
            className={cn(
              'store-shell-inner min-w-0 flex-1 overflow-x-clip py-3 sm:py-5',
              'pb-40 sm:pb-44 lg:pb-8',
            )}
          >
            <div className="grid min-w-0 gap-4 max-lg:pr-14 lg:pr-14 xl:pr-0 lg:grid-cols-[minmax(0,1fr)_minmax(280px,360px)] lg:items-start lg:gap-6">
              <section className="min-w-0 space-y-3 rounded-3xl border border-slate-100 bg-white p-3 shadow-[0_10px_40px_rgba(15,23,42,0.04)] sm:space-y-4 sm:p-5 lg:p-6">
                <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-[1.35rem]">
                  Review Order
                </h1>

                {deliveryMethods.length > 0 ? (
                  <CheckoutSection title="Delivery Method" icon={Truck}>
                    <div
                      className={cn(
                        'grid min-w-0 gap-2',
                        deliveryMethods.length > 1
                          ? 'grid-cols-1 min-[430px]:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2'
                          : 'grid-cols-1',
                      )}
                    >
                      {deliveryMethods.map((method) => (
                        <ChoiceRow
                          key={method}
                          checked={deliveryMethod === method}
                          onChange={() => setDeliveryMethod(method)}
                          name="delivery-method"
                          title={deliveryMethodLabel(method)}
                          subtitle={deliveryMethodHint(method, checkoutOptions)}
                          icon={method === 'STORE_PICKUP' ? StoreIcon : Truck}
                          compact
                        />
                      ))}
                    </div>
                  </CheckoutSection>
                ) : null}

                {!isStorePickup ? (
                <CheckoutSection
                  icon={MapPin}
                  title="Delivering here"
                  hint={selected ? ADDRESS_NOTE_SAVED : ADDRESS_NOTE_EMPTY}
                  action={
                    !editingAddress && selected ? (
                      <button
                        type="button"
                        onClick={startAddressEdit}
                        className="inline-flex shrink-0 items-center text-sm font-semibold text-[var(--store-theme,var(--md-green-700))] hover:underline"
                      >
                        Edit
                      </button>
                    ) : null
                  }
                >
                  {editingAddress && addressForm ? (
                    <AddressEditor
                      value={addressForm}
                      error={addressError}
                      mapEnabled={CHECKOUT_ADDRESS_MAP_ENABLED}
                      mapPinned={addressMapPinned}
                      saving={addressSaving}
                      onChange={(next) => {
                        setAddressForm(next)
                        if (addressError) setAddressError('')
                      }}
                      onCancel={cancelAddressEdit}
                      onSave={() => {
                        void saveAddressEdit()
                      }}
                      onPinMap={() => {
                        setAddressMapPinned(true)
                        openAddressMap(selected?.id)
                      }}
                    />
                  ) : (
                    <DeliveryAddressCard selected={selected} onAddAddress={() => openAddressMap()} />
                  )}
                </CheckoutSection>
                ) : (
                  <CheckoutSection
                    icon={StoreIcon}
                    title="Store pickup"
                    hint={
                      checkoutOptions?.pickupMessage?.trim() ||
                      'Pickup is free. Collect your order from the store.'
                    }
                  >
                    <PickupDetails
                      store={store}
                      pickupStores={pickupStores}
                      selectedPickupStore={selectedPickupStore}
                      onSelectPickupStore={setPickupStoreId}
                      pickupSlotsConfigured={pickupSlotsConfigured}
                    />
                  </CheckoutSection>
                )}

                {isStorePickup && pickupSlotsConfigured ? (
                  <CheckoutSection title="Pickup time" icon={CalendarDays}>
                    <SlotChipGrid
                      name="pickup-slot"
                      slots={pickupSlots}
                      selectedId={pickupSlot}
                      onSelect={setPickupSlot}
                    />
                  </CheckoutSection>
                ) : null}

                {!isStorePickup && deliverySlots.length > 0 ? (
                  <CheckoutSection title="Delivery time" icon={CalendarDays}>
                    <SlotChipGrid
                      name="delivery-slot"
                      slots={deliverySlots}
                      selectedId={deliverySlot}
                      onSelect={setDeliverySlot}
                    />
                  </CheckoutSection>
                ) : null}

                {paymentOptions.length > 0 ? (
                  <CheckoutSection title="Payment" icon={CreditCard}>
                    <div
                      className={cn(
                        'grid min-w-0 gap-2',
                        paymentOptions.length > 1
                          ? 'grid-cols-1 min-[430px]:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2'
                          : 'grid-cols-1',
                      )}
                    >
                      {paymentOptions.map((option) => (
                        <PaymentOptionCard
                          key={option.id}
                          option={option}
                          checked={payment === option.id}
                          storeName={store.name}
                          onSelect={() => setPayment(option.id)}
                        />
                      ))}
                    </div>
                    {selectedPayment &&
                    (selectedPayment.type === 'PRE_PAID' || selectedPayment.type === 'ONLINE') &&
                    hasPrepaidDetails(selectedPayment) &&
                    selectedPayment.details ? (
                      <PrepaidPaymentPanel details={selectedPayment.details} amount={totals.total} />
                    ) : null}
                    {selectedPayment?.type === 'PRE_PAID' ? (
                      <p className="mt-2.5 text-xs leading-5 text-slate-500">
                        Your order is confirmed after the vendor verifies the payment.
                      </p>
                    ) : null}
                  </CheckoutSection>
                ) : null}

                {requiresConsent ? (
                  <ConsentRow
                    title={consentTitle ?? 'Terms'}
                    text={consentText ?? ''}
                    checked={consentAccepted}
                    onChange={setConsentAccepted}
                  />
                ) : null}
              </section>

              <aside className="min-w-0 space-y-3 lg:sticky lg:top-24 lg:self-start lg:pb-16">
                <OrderSummaryCard
                  lines={lines}
                  totals={totals}
                  isStorePickup={isStorePickup}
                  checkoutOptions={checkoutOptions}
                  selectedPayment={selectedPayment}
                  selectedPaymentLabel={selectedPaymentLabel}
                />

                <p
                  className={cn(
                    'text-sm text-[var(--md-danger)]',
                    error ? 'hidden lg:block' : 'hidden',
                  )}
                  aria-live="polite"
                >
                  {error}
                </p>

                <Button
                  type="button"
                  fullWidth
                  size="lg"
                  className="hidden h-auto min-h-12 justify-between rounded-full bg-[var(--store-theme,var(--md-green-700))] px-5 py-2.5 text-base font-semibold text-white shadow-sm hover:opacity-90 disabled:bg-slate-300 disabled:text-slate-600 disabled:opacity-100 disabled:shadow-none lg:inline-flex"
                  disabled={!canPlace}
                  onClick={() => void placeOrderOnWhatsApp()}
                >
                  <PlaceOrderCta placing={placing} />
                </Button>

                {requiresConsent ? (
                  <p
                    className={cn(
                      'hidden min-h-4 text-center text-xs text-slate-500 lg:block',
                      consentAccepted ? 'invisible' : 'visible',
                    )}
                  >
                    Accept the store terms to place your order
                  </p>
                ) : null}

                <Link
                  to={storeCartPath(store.id)}
                  className="hidden pt-1 text-center text-sm font-medium text-[var(--store-theme,var(--md-green-700))] hover:underline lg:block"
                >
                  Back to cart
                </Link>
              </aside>
            </div>
          </main>

          <CheckoutMobileActions
            error={error}
            requiresConsent={requiresConsent}
            consentAccepted={consentAccepted}
            total={totals.total}
            canPlace={canPlace}
            placing={placing}
            onPlaceOrder={() => void placeOrderOnWhatsApp()}
          />
        </>
      )}
    </>
  )
}
