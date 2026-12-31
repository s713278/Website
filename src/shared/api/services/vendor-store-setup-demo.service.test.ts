import { getHttp } from '@mithra/api-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyOnboardingDraft, createEmptyRuntimeState } from '@/modules/vendor/data/onboarding-defaults'
import {
  applyCheckout,
  applyStorefront,
  resumePaymentDetails,
  resumeStorefrontWhatsapp,
} from '@/modules/vendor/lib/onboarding-resume'
import { validateStep } from '@/modules/vendor/lib/onboarding-validation'
import { deriveStoreState } from '@/modules/vendor/lib/store-state'
import { resetDemoState } from '../fixtures/demo-state'
import type { CheckoutDeliveryInput, CheckoutPaymentInput, StorefrontConfigInput } from '../mappers/vendor-onboarding'
import { platformVendorsService } from './platform-vendors.service'
import { vendorImagesService } from './vendor-images.service'
import { vendorOnboardingService as setup } from './vendor-onboarding.service'
import { vendorService } from './vendor.service'

vi.mock('../mode', () => ({ isLiveApi: () => false }))
vi.mock('./demo-delay', () => ({ demoDelay: () => Promise.resolve() }))

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const

beforeEach(() => {
  resetDemoState()
  for (const method of METHODS) {
    vi.spyOn(getHttp(), method).mockRejectedValue(new Error('Demo mode must not reach the backend.'))
  }
})

afterEach(() => {
  for (const method of METHODS) expect(getHttp()[method]).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})

const PICKLES = 9001
const SPICES = 9002
const UNDER_REVIEW = 9003
const SETTING_UP = 9004
const SUSPENDED = 9006
const REJECTED = 9008
const UNKNOWN = 123456
const REGULAR = 'r1'

const delivery: CheckoutDeliveryInput = {
  fulfillmentType: 'STORE_PICKUP',
  schedulingStrategy: 'PREDEFINED_DAYS',
  fixedWindow: { minDeliveryDays: 1, maxDeliveryDays: 3 },
  customerSelectDate: { minAdvanceBookingDays: 1, maxAdvanceBookingDays: 14, cutoffTime: '18:00' },
  predefinedDays: { days: ['MONDAY', 'FRIDAY'], maxOrdersPerDay: 12 },
  instant: { minPrepTimeMinutes: 30, maxPrepTimeMinutes: 60, operatingUntil: '22:00', orderCutoffTime: '21:00' },
  shippingStrategy: 'ORDER_AMOUNT_THRESHOLD',
  shipping: { charge: 45, freeDeliveryThreshold: 700 },
  slots: [{ startTime: '10:00', endTime: '11:00' }],
  consentTitle: 'Before you order',
  consentText: 'Orders cannot be cancelled after packing.',
}

const payments: CheckoutPaymentInput = {
  options: [
    { type: 'PRE_PAID', enabled: true, isDefault: true },
    { type: 'CASH_ON_DELIVERY', enabled: false, isDefault: false },
  ],
  details: {
    upiId: 'changed@upi', upiAccountHolderName: 'Changed Holder',
    bankAccountHolderName: '', bankAccountNumber: '', bankIfscCode: '', bankName: '',
  },
}

describe('demo checkout options', () => {
  it.each([PICKLES, UNDER_REVIEW, SUSPENDED, REJECTED, REGULAR])('store %s starts with a saved checkout', async (vendorId) => {
    const checkout = await setup.getCheckoutOptions(vendorId)
    expect(checkout?.schedulingStrategy).not.toBeNull()
    expect(checkout?.payments.filter((option) => option.isDefault)).toHaveLength(1)
  })

  it('reads as not configured for a store still setting up, until its first save', async () => {
    await expect(setup.getCheckoutOptions(SETTING_UP)).resolves.toBeNull()
    await setup.saveCheckoutOptions(SETTING_UP, delivery, payments)
    await expect(setup.getCheckoutOptions(SETTING_UP)).resolves.toMatchObject({ fulfillmentType: 'STORE_PICKUP' })
  })

  it('reads back what was saved, in that store only, until a reset', async () => {
    const before = await setup.getCheckoutOptions(SPICES)
    const seeded = await setup.getCheckoutOptions(PICKLES)
    await setup.saveCheckoutOptions(PICKLES, delivery, payments)

    await expect(setup.getCheckoutOptions(PICKLES)).resolves.toEqual({
      fulfillmentType: 'STORE_PICKUP',
      schedulingStrategy: 'PREDEFINED_DAYS',
      schedulingConfig: { delivery_days: ['MONDAY', 'FRIDAY'], max_orders_per_day: 12 },
      shippingStrategyType: 'ORDER_AMOUNT_THRESHOLD',
      shippingConfig: { deliveryCharge: 45, freeDeliveryThreshold: 700 },
      slots: [{ startTime: '10:00', endTime: '11:00' }],
      consentTitle: 'Before you order',
      consentText: 'Orders cannot be cancelled after packing.',
      payments: [{
        type: 'PRE_PAID', isDefault: true,
        details: { upi_account: 'changed@upi', account_holder_name: 'Changed Holder' },
      }],
    })
    await expect(setup.getCheckoutOptions(SPICES)).resolves.toEqual(before)

    resetDemoState()
    await expect(setup.getCheckoutOptions(PICKLES)).resolves.toEqual(seeded)
  })

  it('refuses a write to a store that does not exist, and reads it as Live does', async () => {
    await expect(setup.saveCheckoutOptions(UNKNOWN, delivery, payments)).rejects.toMatchObject({ status: 404 })
    // The service reports any checkout 404 as not configured, in both modes.
    await expect(setup.getCheckoutOptions(UNKNOWN)).resolves.toBeNull()
  })

  it('ends a cancelled read in its abort', async () => {
    await expect(setup.getCheckoutOptions(PICKLES, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
  })
})

const storefront: StorefrontConfigInput = {
  storeName: 'Renamed Pickles',
  tagline: 'New tagline',
  businessLocation: 'Siddipet, Telangana',
  instagram: '@renamed_pickles',
  orderWhatsapp: '9876543210',
  supportWhatsapp: '',
  welcomeMessage: 'Hello',
  announcementBar: 'Closed on Sunday',
  heroBadges: ['Family run'],
  trustStrip: [
    { icon: 'shield', title: 'Safe', subtitle: 'Packed with care', enabled: true },
    { icon: 'map-pin', title: 'Hidden', subtitle: 'Switched off', enabled: false },
  ],
  theme: {
    primaryColor: '#e11d48', accentColor: '#7c3aed', backgroundColor: '#ffffff', textColor: '#111827',
    fontFamily: 'Inter', buttonShape: 'SQUARE', cardStyle: 'FLAT', themePreset: 'BOLD',
  },
}

async function everyStoreId(): Promise<string[]> {
  const { items } = await platformVendorsService.list({ page: 0, pageSize: 100 })
  return items.map((vendor) => String(vendor.id))
}

async function listedName(vendorId: number): Promise<string | undefined> {
  const { items } = await platformVendorsService.list({ page: 0, pageSize: 100 })
  return items.find((vendor) => vendor.id === vendorId)?.name
}

describe('demo vendor record', () => {
  it('answers setup and Settings from the same record', async () => {
    await expect(setup.getVendorProfile(PICKLES)).resolves.toEqual({
      businessName: 'Sample Pickle House',
      businessType: 'Traditional Foods',
      businessTypeId: null,
      contactNumber: '5550000101',
    })
    await expect(vendorService.getStoreProfile(PICKLES)).resolves.toMatchObject({
      businessName: 'Sample Pickle House', businessType: 'Traditional Foods', contactNumber: '5550000101',
    })
    await expect(setup.getVendorProfile(REGULAR)).resolves.toMatchObject({ businessName: 'Green Bowl Grocers' })
  })

  it('answers 404 for a store that does not exist, as its context does', async () => {
    await expect(setup.getVendorContext(UNKNOWN)).rejects.toMatchObject({ status: 404 })
    await expect(setup.getVendorProfile(UNKNOWN)).rejects.toMatchObject({ status: 404 })
    await expect(vendorService.getStoreProfile(UNKNOWN)).rejects.toMatchObject({ status: 404 })
  })
})

describe('demo storefront settings', () => {
  it('can be read only for an open store', async () => {
    for (const vendorId of await everyStoreId()) {
      const state = deriveStoreState(await setup.getVendorContext(vendorId), { coercePendingApproval: false })
      const read = setup.getStorefrontSettings(vendorId)
      if (state === 'OPEN') await expect(read, vendorId).resolves.toMatchObject({ theme: { themePreset: 'WARM' } })
      else await expect(read, vendorId).rejects.toMatchObject({ status: 404 })
    }
    await expect(setup.getStorefrontSettings(REGULAR)).resolves.toMatchObject({ storeName: 'Green Bowl Grocers' })
  })

  it('answers 404 for a store that does not exist, read or write', async () => {
    await expect(setup.getStorefrontSettings(UNKNOWN)).rejects.toMatchObject({ status: 404 })
    await expect(setup.saveStorefront(UNKNOWN, storefront)).rejects.toMatchObject({ status: 404 })
  })

  it('reads back what was saved, in that store only, until a reset', async () => {
    const seeded = await setup.getStorefrontSettings(PICKLES)
    const other = await setup.getStorefrontSettings(SPICES)
    await setup.saveStorefront(PICKLES, storefront)

    await expect(setup.getStorefrontSettings(PICKLES)).resolves.toEqual({
      ...storefront,
      instagram: 'renamed_pickles',
      orderWhatsapp: '+919876543210',
      trustStrip: [storefront.trustStrip[0]],
    })
    await expect(setup.getStorefrontSettings(SPICES)).resolves.toEqual(other)

    resetDemoState()
    await expect(setup.getStorefrontSettings(PICKLES)).resolves.toEqual(seeded)
  })

  it('stays unreadable after a save while the store is not open, which still renames it', async () => {
    await setup.saveStorefront(UNDER_REVIEW, storefront)
    await expect(setup.getStorefrontSettings(UNDER_REVIEW)).rejects.toMatchObject({ status: 404 })
    await expect(setup.getVendorProfile(UNDER_REVIEW)).resolves.toMatchObject({ businessName: 'Renamed Pickles' })
  })

  it('shows a saved name in the context, setup, Settings and the Vendors list at once', async () => {
    const before = await setup.getVendorContext(PICKLES)
    const othersBefore = await setup.getVendorContext(SPICES)
    await setup.saveStorefront(PICKLES, storefront)

    // Renaming a store does not move its public address.
    await expect(setup.getVendorContext(PICKLES)).resolves.toMatchObject({
      businessName: 'Renamed Pickles', storeIdentifier: before.storeIdentifier,
    })
    await expect(setup.getVendorProfile(PICKLES)).resolves.toMatchObject({ businessName: 'Renamed Pickles' })
    await expect(vendorService.getStoreProfile(PICKLES)).resolves.toMatchObject({
      businessName: 'Renamed Pickles', storeIdentifier: before.storeIdentifier,
    })
    await expect(listedName(PICKLES)).resolves.toBe('Renamed Pickles')
    const found = await platformVendorsService.list({ page: 0, pageSize: 10, searchKey: 'renamed' })
    expect(found.items.map((vendor) => vendor.id)).toEqual([PICKLES])

    await expect(setup.getVendorContext(SPICES)).resolves.toMatchObject({ businessName: othersBefore.businessName })
    await expect(setup.getVendorContext(REGULAR)).resolves.toMatchObject({ businessName: 'Green Bowl Grocers' })

    resetDemoState()
    await expect(listedName(PICKLES)).resolves.toBe('Sample Pickle House')
    await expect(setup.getVendorContext(PICKLES)).resolves.toMatchObject({ businessName: 'Sample Pickle House' })
  })

  it('saves details that carry an uploaded demo image, which keeps its own store', async () => {
    const url = await vendorImagesService.uploadImage(String(PICKLES), 'logo', new File(['logo'], 'logo.png', { type: 'image/png' }))
    await setup.saveStorefront(PICKLES, { ...storefront, uploadedLogoUrl: url })
    await expect(vendorImagesService.getImage(String(PICKLES), 'logo')).resolves.toBe(url)
    await expect(vendorImagesService.getImage(String(SPICES), 'logo')).resolves.toBeNull()
  })

  it('keeps a demo UPI QR in this tab and on checkout details, without writing qr_code on save', async () => {
    const url = await vendorImagesService.uploadUpiQr(String(PICKLES), new File(['qr'], 'qr.png', { type: 'image/png' }))
    await expect(vendorImagesService.getUpiQr(String(PICKLES))).resolves.toBe(url)
    await expect(vendorImagesService.getUpiQr(String(SPICES))).resolves.toBeNull()
    const before = await setup.getCheckoutOptions(PICKLES)
    expect(before?.payments.find((option) => option.type === 'PRE_PAID')?.details.qr_code).toBe(url)
    await setup.saveCheckoutOptions(PICKLES, {
      fulfillmentType: 'HOME_DELIVERY',
      schedulingStrategy: 'FIXED_WINDOW',
      fixedWindow: { minDeliveryDays: 1, maxDeliveryDays: 2 },
      customerSelectDate: { minAdvanceBookingDays: 0, maxAdvanceBookingDays: 7, cutoffTime: '18:00' },
      predefinedDays: { days: ['MONDAY'], maxOrdersPerDay: 10 },
      instant: { minPrepTimeMinutes: 30, maxPrepTimeMinutes: 60, operatingUntil: '21:00', orderCutoffTime: '20:00' },
      shippingStrategy: 'FLAT',
      shipping: { charge: 25, freeDeliveryThreshold: 0 },
      slots: [],
      consentTitle: '',
      consentText: '',
    }, {
      options: [{ type: 'PRE_PAID', enabled: true, isDefault: true }],
      details: {
        upiId: 'shop@upi', upiAccountHolderName: 'Asha Rao',
        bankAccountHolderName: '', bankAccountNumber: '', bankIfscCode: '', bankName: '',
      },
    })
    const after = await setup.getCheckoutOptions(PICKLES)
    expect(after?.payments.find((option) => option.type === 'PRE_PAID')?.details).toMatchObject({
      upi_account: 'shop@upi',
      qr_code: url,
    })
  })
})

describe('demo seeds', () => {
  it('pass setup\'s own checks, so a small edit to a seeded store can be saved', async () => {
    for (const vendorId of [...await everyStoreId(), REGULAR]) {
      const checkout = await setup.getCheckoutOptions(vendorId)
      if (!checkout) continue
      const draft = applyCheckout(createEmptyOnboardingDraft(), checkout, { edited: new Set(), submitted: false })
      const runtime = createEmptyRuntimeState()
      runtime.paymentDetails = resumePaymentDetails(checkout, runtime.paymentDetails)
      expect([...validateStep(7, draft, runtime), ...validateStep(8, draft, runtime)], vendorId).toEqual([])

      const settings = await setup.getStorefrontSettings(vendorId).catch(() => null)
      if (!settings) continue
      expect(validateStep(9, applyStorefront(draft, settings), { ...runtime, ...resumeStorefrontWhatsapp(settings) }), vendorId).toEqual([])
    }
  })
})

describe('business type and go-live in demo mode', () => {
  it('lists the sample business types, by keyword and page', async () => {
    const all = await setup.getBusinessTypes()
    expect(all.items.map(({ id, name }) => [id, name])).toEqual([[1, 'Home Foods'], [2, 'Grocery']])

    await expect(setup.getBusinessTypes({ keyword: 'groc' })).resolves.toMatchObject({ items: [{ name: 'Grocery' }], totalElements: 1 })
    await expect(setup.getBusinessTypes({ pageNumber: 1, pageSize: 1 })).resolves.toMatchObject({ items: [{ name: 'Grocery' }], lastPage: true })
  })

  it('ends a cancelled business-type read in the abort', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(setup.getBusinessTypes({}, { signal: controller.signal })).rejects.toThrow()
  })

  it.each([REGULAR, SETTING_UP])('keeps the business type saved for store %s', async (vendorId) => {
    await setup.saveBusinessType(vendorId, { businessType: ' Grocery ' })
    await expect(setup.getVendorProfile(vendorId)).resolves.toMatchObject({ businessType: 'Grocery', businessTypeId: 2 })
  })

  it('puts a managed store that goes live under review', async () => {
    const before = (await setup.getVendorContext(SETTING_UP)).onboarding.status
    await setup.goLive(SETTING_UP)
    const context = await setup.getVendorContext(SETTING_UP)

    expect(context).toMatchObject({ vendorStatus: 'ACTIVE', approvalStatus: 'PENDING' })
    expect(context.onboarding.status).not.toBe(before)
    // Its own, still empty, catalog rather than a sample one seeded for an active store.
    expect(context.subscription.usage.products).toBe(0)
  })

  it('takes go-live for the regular demo vendor, whose state is fixed', async () => {
    await expect(setup.goLive(REGULAR)).resolves.toBeUndefined()
  })
})
