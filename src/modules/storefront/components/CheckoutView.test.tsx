// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CheckoutView } from '@/modules/storefront/components/CheckoutView'
import type { CartLine, Store } from '@/modules/storefront/types'
import { configureApiClient, ordersService, type StorefrontCheckoutOptions } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { BEARER, installFakeApi, signIn, uninstallFakeApi } from '@/test/fake-api'
import { useDeliveryAddressStore } from '@/shared/store/delivery-address-store'
import type { User } from '@/shared/types'

const store = {
  id: '273',
  name: 'SRK Traditional Foods',
  category: 'Food',
  rating: 0,
  etaMins: 0,
  distanceKm: 0,
  image: '',
  products: [],
  phone: '919111111111',
} as Store

const line: CartLine = {
  itemId: 'sku-1',
  storeId: '273',
  storeName: store.name,
  name: 'Pickle',
  price: 120,
  qty: 1,
}

const checkoutOptions = {
  deliveryMethods: ['HOME_DELIVERY'],
  deliverySlots: [],
  paymentOptions: [
    { id: 'cod', label: 'Cash on Delivery', type: 'CASH_ON_DELIVERY', isDefault: true },
    {
      id: '38',
      label: 'UPI',
      type: 'PRE_PAID',
      details: { upiAccount: 'stage@upi', accountHolderName: 'Stage Owner' },
    },
  ],
  availableDeliveryDates: ['2026-10-06', '2026-10-08'],
  schedulingStrategy: 'FIXED_WINDOW',
  shippingStrategyType: 'ORDER_AMOUNT_THRESHOLD',
  deliveryMessage: null,
  shipping: { deliveryCharge: 30, freeDeliveryThreshold: 0 },
  pickupStores: [],
  pickupMessage: null,
  consentTitle: null,
  consentText: null,
  fulfillmentType: 'HOME_DELIVERY',
  orderAcceptancePolicy: null,
} as StorefrontCheckoutOptions

const customer = {
  id: '42',
  name: 'Aneri',
  email: 'aneri@example.com',
  phone: '9876543210',
  role: 'customer',
  roles: ['customer'],
  vendors: [],
} as User

/** The price-breakdown row for a label; radio labels can share the text, so match the `dt`. */
function summaryRow(label: string) {
  return screen
    .getAllByText(label)
    .find((el) => el.closest('dt'))
    ?.closest('div')
}

function renderCheckout(
  lines: CartLine[] = [line],
  options: StorefrontCheckoutOptions = checkoutOptions,
) {
  return render(
    <MemoryRouter>
      <CheckoutView
        store={store}
        lines={lines}
        cartCount={lines.length}
        checkoutOptions={options}
        onBack={() => undefined}
      />
    </MemoryRouter>,
  )
}

function reservedWindow() {
  return {
    closed: false,
    opener: window,
    close: vi.fn(),
    location: { href: '' },
  }
}

describe('CheckoutView', () => {
  beforeEach(() => {
    useAuthStore.getState().applySession({ token: 'test-token', refreshToken: null, user: customer })
    useDeliveryAddressStore.setState({
      selectedId: 'addr-1',
      addresses: [
        {
          id: 'addr-1',
          location: 'Road No 27F, Miyapur, Hyderabad, Telangana 500049, India',
          lat: 17.49,
          lng: 78.39,
          city: 'Hyderabad',
          country: 'India',
          zipCode: '500049',
        },
      ],
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useAuthStore.getState().clearSession()
    useDeliveryAddressStore.setState({ addresses: [], selectedId: null })
  })

  it('charges ₹100 below ₹500 and shows free delivery at ₹500', () => {
    const options: StorefrontCheckoutOptions = {
      ...checkoutOptions,
      shipping: { deliveryCharge: 100, freeDeliveryThreshold: 500 },
    }

    const under = renderCheckout([{ ...line, price: 245, qty: 1, lineTotal: 245 }], options)
    expect(
      screen.getAllByText('Home delivery').some((el) => el.closest('div')?.textContent?.includes('₹100')),
    ).toBe(true)
    expect(summaryRow('Home delivery')?.textContent).toContain('₹100')
    expect(summaryRow('Home delivery')?.textContent).toContain('Free above ₹500')
    expect(screen.getAllByText('₹345').length).toBeGreaterThan(0)
    under.unmount()

    renderCheckout([{ ...line, price: 500, qty: 1, lineTotal: 500 }], options)
    expect(
      screen.getAllByText('Home delivery').some((el) => el.closest('div')?.textContent?.includes('Free')),
    ).toBe(true)
    expect(summaryRow('Home delivery')?.textContent).toContain('Free')
    expect(screen.getAllByText('₹500').length).toBeGreaterThan(0)
  })

  it('shows home delivery and store pickup when checkout_options returns both', () => {
    renderCheckout([line], {
      ...checkoutOptions,
      deliveryMethods: ['HOME_DELIVERY', 'STORE_PICKUP'],
      pickupMessage: 'Pickup is free. Your order will be ready for pickup.',
      fulfillmentType: 'BOTH',
      shipping: { deliveryCharge: 10, freeDeliveryThreshold: 100 },
    })

    expect(screen.getByText('Delivery Method')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Home delivery/i })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Store pickup/i })).toBeTruthy()
    expect(screen.getByText('Pickup is free. Your order will be ready for pickup.')).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: /Store pickup/i }))
    expect(screen.getByText('In-store')).toBeTruthy()
    expect(screen.getByText('Contact: +91 9111111111')).toBeTruthy()
    expect(screen.queryByText('Delivering here')).toBeNull()
    expect(
      screen.getAllByText('Store pickup').some((el) => el.closest('div')?.textContent?.includes('Free')),
    ).toBe(true)
    expect(
      screen.getByText(/This store has not configured pickup times yet/),
    ).toBeTruthy()
  })

  it('uses delivery_slots for pickup time when pickup stores are empty', () => {
    renderCheckout([line], {
      ...checkoutOptions,
      deliveryMethods: ['HOME_DELIVERY', 'STORE_PICKUP'],
      pickupStores: [],
      deliverySlots: [
        { id: 'slot-0-Morning', label: 'Morning' },
        { id: 'slot-1-Evening', label: 'Evening' },
      ],
      pickupMessage: 'Pickup is free.',
      shipping: { deliveryCharge: 10, freeDeliveryThreshold: 100 },
    })

    fireEvent.click(screen.getByRole('radio', { name: /Store pickup/i }))
    expect(screen.getByText('Pickup time')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /^Morning$/i })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /^Evening$/i })).toBeTruthy()
    expect(screen.queryByText(/This store has not configured pickup times yet/)).toBeNull()
  })

  it('shows API pickup slots and sends the selected slot on place', async () => {
    const placeOrder = vi.spyOn(ordersService, 'placeOrder').mockResolvedValue({
      id: 'ord-1',
      storeId: store.id,
      storeName: store.name,
      total: 120,
      status: 'placed',
      placedAt: new Date().toISOString(),
      items: [],
      deliveryMethod: 'STORE_PICKUP',
    })

    renderCheckout([line], {
      ...checkoutOptions,
      deliveryMethods: ['STORE_PICKUP'],
      pickupMessage: 'Pickup is free.',
      pickupStores: [
        {
          id: '10',
          name: 'Main Store',
          address: '123 Main St',
          latitude: 18.458436,
          longitude: 79.118518,
          readyInMinutes: 30,
          contactName: 'Ramana',
          contactPhone: '6304333175',
          pickupSlots: [
            {
              id: 'pickup-slot-0-Morning',
              label: 'Morning',
            },
            {
              id: 'pickup-slot-1-Evening',
              label: 'Evening',
            },
          ],
        },
      ],
      shipping: { deliveryCharge: 10, freeDeliveryThreshold: 100 },
    })

    expect(screen.getByText('Pickup time')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Morning/i })).toBeTruthy()
    expect(screen.getByText('Contact: Ramana · +91 6304333175')).toBeTruthy()
    const maps = screen.getByRole('link', { name: /Open in Maps/i })
    expect(maps.getAttribute('href')).toContain('18.458436%2C79.118518')
    fireEvent.click(screen.getByRole('radio', { name: /Evening/i }))

    fireEvent.click(screen.getAllByRole('button', { name: /Create Order & Send On WhatsApp/ })[0]!)

    await waitFor(() => {
      expect(placeOrder).toHaveBeenCalled()
    })
    expect(placeOrder.mock.calls[0]?.[0]).toMatchObject({
      deliveryMethod: 'STORE_PICKUP',
      pickupAddressId: '10',
      pickupSlot: 'Evening',
    })
  })

  it('edits the delivery address as a form and hides estimated delivery', async () => {
    vi.spyOn(ordersService, 'updateCustomerDeliveryAddress').mockResolvedValue(null)
    renderCheckout()

    expect(screen.getByText('Review Order')).toBeTruthy()
    expect(screen.getByText('Check address and items — delivery will be done here.')).toBeTruthy()
    expect(screen.queryByText('Estimated delivery')).toBeNull()
    expect(screen.queryByText(/we’ll send this order to the shop on WhatsApp/)).toBeNull()
    expect(screen.getByText('Pay SRK Traditional Foods when you receive your order.')).toBeTruthy()
    expect(
      screen.getByText('Pay SRK Traditional Foods directly using any UPI app, like PhonePe, Google Pay, etc.'),
    ).toBeTruthy()
    expect(screen.queryByText('Stage Owner')).toBeNull()
    expect(
      screen.queryByText('All the orders are confirmed subject to payment verification.'),
    ).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: /UPI/i }))
    expect(screen.getByText('Name')).toBeTruthy()
    expect(screen.getByText('Stage Owner')).toBeTruthy()
    expect(screen.getByText('UPI ID')).toBeTruthy()
    expect(screen.getByText('stage@upi')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy UPI ID' })).toBeTruthy()
    expect(screen.getByText('Amount to pay ₹150')).toBeTruthy()
    expect(screen.queryByAltText('UPI QR code')).toBeNull()
    expect(screen.getByText('Your order is confirmed after the vendor verifies the payment.')).toBeTruthy()

    expect(screen.getAllByRole('button', { name: /Create Order & Send On WhatsApp/ }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Create order' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))

    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Aneri')
    expect((screen.getByRole('textbox', { name: 'Phone number' }) as HTMLInputElement).value).toBe(
      '9876543210',
    )
    expect((screen.getByRole('textbox', { name: 'Address' }) as HTMLTextAreaElement).value).toBe(
      'Road No 27F, Miyapur',
    )
    expect((screen.getByRole('textbox', { name: 'City' }) as HTMLInputElement).value).toBe('Hyderabad')
    expect((screen.getByRole('textbox', { name: 'ZIP code' }) as HTMLInputElement).value).toBe(
      '500049',
    )
    expect(screen.queryByRole('button', { name: /Pin on Google Map/ })).toBeNull()
    expect((screen.getByRole('button', { name: 'Save address' }) as HTMLButtonElement).disabled).toBe(
      true,
    )

    fireEvent.change(screen.getByRole('textbox', { name: 'District' }), {
      target: { value: 'Ranga Reddy' },
    })
    expect((screen.getByRole('button', { name: 'Save address' }) as HTMLButtonElement).disabled).toBe(
      false,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save address' }))

    await waitFor(() => {
      expect(screen.getByText('Home')).toBeTruthy()
      expect(screen.getByText('Aneri')).toBeTruthy()
      expect(
        screen.getByText('Road No 27F, Miyapur, Hyderabad, Ranga Reddy, Telangana 500049'),
      ).toBeTruthy()
      expect(screen.getByText('+91 9876543210')).toBeTruthy()
    })
  })

  it('fills a missing name from the saved profile when the address form opens', async () => {
    useAuthStore
      .getState()
      .applySession({ token: 'test-token', refreshToken: null, user: { ...customer, name: '' } })
    const read = vi
      .spyOn(ordersService, 'getCustomerProfile')
      .mockResolvedValue({ success: true, data: { name: 'Riddhi' } })
    renderCheckout()

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))

    await waitFor(() => {
      expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Riddhi')
    })
    expect(read).toHaveBeenCalledWith('42')
  })

  it('creates the order, then opens WhatsApp with the vendor message', async () => {
    useDeliveryAddressStore.setState({
      selectedId: 'addr-1',
      addresses: [
        {
          id: 'addr-1',
          location: 'Road No 27F, Miyapur, Hyderabad, Ranga Reddy, Telangana 500049',
          lat: 17.49,
          lng: 78.39,
          city: 'Hyderabad',
          country: 'India',
          zipCode: '500049',
          state: 'Telangana',
          district: 'Ranga Reddy',
          address1: 'Road No 27F',
          address2: 'Miyapur',
          recipientName: 'Aneri',
          contactNumber: '9876543210',
        },
      ],
    })
    const place = vi.spyOn(ordersService, 'placeOrder').mockResolvedValue({
      id: 'ORD-91',
      storeId: '273',
      storeName: store.name,
      total: 520,
      status: 'placed',
      placedAt: '2026-10-04T00:00:00.000Z',
      items: [],
    })
    const pending = reservedWindow()
    vi.spyOn(window, 'open').mockReturnValue(pending as unknown as Window)

    renderCheckout([
      { ...line, name: 'Amla Pickle (500 gr)', skuId: '4153', price: 245, qty: 2, lineTotal: 490 },
    ])

    fireEvent.click(screen.getAllByRole('button', { name: /Create Order & Send On WhatsApp/ })[0]!)

    await waitFor(() => expect(place).toHaveBeenCalled())
    expect(place).toHaveBeenCalledWith(
      expect.objectContaining({
        address1: 'Road No 27F',
        paymentTypeId: 'cod',
        phone: '9876543210',
      }),
    )
    await waitFor(() => expect(pending.location.href).toContain('https://web.whatsapp.com/send?'))
    const opened = new URL(pending.location.href)
    expect(opened.searchParams.get('phone')).toBe('919111111111')
    const text = opened.searchParams.get('text') ?? ''
    expect(text).toContain('ORD-91')
    expect(text).toContain('Amla Pickle')
    expect(text).toContain('SKU: 4153')
    expect(text).toContain('Method: Cash on Delivery')
    expect(text).toContain('Phone: +91 9876543210')
    expect(text).toContain('Address: Road No 27F')
    expect(text).toContain('Locality: Miyapur')
    expect(text).toContain('City: Hyderabad')
    expect(text).toContain('District: Ranga Reddy')
    expect(text).toContain('State: Telangana')
    expect(text).toContain('ZIP: 500049')
  })

  it('tells the shop the delivery fee and total of the created order, not the quote', async () => {
    vi.spyOn(ordersService, 'placeOrder').mockResolvedValue({
      id: '2037',
      storeId: '273',
      storeName: store.name,
      total: 120,
      status: 'SCHEDULED',
      placedAt: '2026-12-28T00:00:00.000Z',
      items: [],
      bill: {
        itemsCount: 1,
        grossAmount: 120,
        orderSubTotal: 120,
        discount: 0,
        deliveryCharges: 0,
        serviceCharge: 0,
        taxAmount: 0,
        amount: 120,
      },
    })
    const pending = reservedWindow()
    vi.spyOn(window, 'open').mockReturnValue(pending as unknown as Window)

    renderCheckout()
    expect(summaryRow('Home delivery')?.textContent).toContain('₹30')
    fireEvent.click(screen.getAllByRole('button', { name: /Create Order & Send On WhatsApp/ })[0]!)

    await waitFor(() => expect(pending.location.href).toContain('https://web.whatsapp.com/send?'))
    const text = new URL(pending.location.href).searchParams.get('text') ?? ''
    expect(text).toContain('*Order total: ₹120*')
    expect(text).not.toContain('Home delivery: ₹30')
  })

  it('closes the address editor once the save answers, while a profile read is still pending', async () => {
    const server = installFakeApi()
    signIn()
    useAuthStore.getState().applySession({ token: BEARER.slice('Bearer '.length), refreshToken: null, user: customer })
    configureApiClient({ useApi: true })
    server.patch.mockResolvedValue({ success: true })
    server.get.mockReturnValue(new Promise(() => undefined))
    try {
      renderCheckout()
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'District' }), {
        target: { value: 'Ranga Reddy' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Save address' }))

      await waitFor(() => expect(screen.queryByRole('button', { name: /Saving/ })).toBeNull())
      expect(screen.queryByRole('textbox', { name: 'District' })).toBeNull()
      expect(server.patch).toHaveBeenCalledTimes(1)
    } finally {
      configureApiClient({ useApi: undefined })
      uninstallFakeApi()
      vi.unstubAllGlobals()
    }
  })

  it('closes the reserved WhatsApp tab when the order API fails', async () => {
    vi.spyOn(ordersService, 'placeOrder').mockRejectedValue(new Error('Shop is closed'))
    const pending = reservedWindow()
    vi.spyOn(window, 'open').mockReturnValue(pending as unknown as Window)

    renderCheckout()
    fireEvent.click(screen.getAllByRole('button', { name: /Create Order & Send On WhatsApp/ })[0]!)

    await waitFor(() => expect(pending.close).toHaveBeenCalled())
    expect(pending.location.href).toBe('')
    expect(screen.getAllByRole('button', { name: /Create Order & Send On WhatsApp/ }).length).toBeGreaterThan(0)
  })

  it('shows the uploaded QR with the UPI name and ID', () => {
    renderCheckout([line], {
      ...checkoutOptions,
      paymentOptions: [
        { id: 'cod', label: 'Cash on Delivery', type: 'CASH_ON_DELIVERY', isDefault: true },
        {
          id: '38',
          label: 'UPI',
          type: 'PRE_PAID',
          details: {
            upiAccount: 'stage@upi',
            accountHolderName: 'Stage Owner',
            qrCode: 'https://cdn.example.test/qr.png',
            paymentNote: 'Pay for your order',
          },
        },
      ],
    })
    fireEvent.click(screen.getByRole('radio', { name: /UPI/i }))
    expect(screen.getByAltText('UPI QR code').getAttribute('src')).toBe('https://cdn.example.test/qr.png')
    expect(screen.getByText('Stage Owner')).toBeTruthy()
    expect(screen.getByText('stage@upi')).toBeTruthy()
    expect(screen.getByText('Pay for your order')).toBeTruthy()
    expect(screen.getByText('Scan with any UPI app (GPay / PhonePe / Paytm) to pay.')).toBeTruthy()
    expect(screen.getByText('Amount to pay ₹150')).toBeTruthy()
  })
})
