import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateMeasurementCatalog } from '@/modules/vendor/lib/measurement-catalog-cache'
import { invalidateOnboardingResources } from '@/modules/vendor/lib/onboarding-resource-cache'
import { invalidateVendorContext, loadVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import { platformVendorsService, vendorImagesService as images, vendorOnboardingService as setup, vendorService } from '@/shared/api'
import { resetDemoState } from '@/shared/api/fixtures/demo-state'
import { DEMO_PLATFORM_VENDORS } from '@/shared/api/fixtures/platform-vendors'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { selectStoreIsApproved, selectStoreIsSubmitted } from '@/modules/vendor/store/onboarding-store'
import { managedSetupSection } from './managed-setup-sections'
import { createManagedSetupSession } from './managed-setup-session'

vi.mock('@/shared/api/mode', () => ({ isLiveApi: () => false }))
vi.mock('@/shared/api/services/demo-delay', () => ({ demoDelay: () => Promise.resolve() }))

const demoStore = (status: string, approval: string) =>
  String(DEMO_PLATFORM_VENDORS.find((vendor) => vendor.approval_status === approval && vendor.status === status)!.vendor_id)
const STORE = demoStore('ACTIVE', 'APPROVED')
/** Still setting up, so no checkout is saved. */
const NO_CHECKOUT = demoStore('INACTIVE', 'PENDING')
const CATEGORIES = managedSetupSection('categories')
const PRODUCTS = managedSetupSection('products')
const SIZES = managedSetupSection('sizes')
const DELIVERY = managedSetupSection('delivery')
const PAYMENTS = managedSetupSection('payments')
const STORE_DETAILS = managedSetupSection('store-details')

function signIn(id = 'admin-1') {
  useAuthStore.getState().applySession({
    token: 'admin-token',
    refreshToken: null,
    user: { id, name: 'Admin', email: 'admin@example.test', role: 'admin', roles: ['vendor', 'admin'], vendors: [{ vendorId: 'own' }], vendorId: 'own' },
  })
}

const refreshContext = (vendorId = STORE) => {
  invalidateVendorContext(vendorId)
  return loadVendorContext(vendorId, (id) => setup.getVendorContext(id), { rememberHeaderHint: false })
}

async function begin() {
  const session = createManagedSetupSession(STORE, () => refreshContext())
  session.start()
  session.applyContext(await refreshContext())
  await session.load(SIZES)
  await session.load(PRODUCTS)
  session.open(CATEGORIES)
  return session
}
type Session = Awaited<ReturnType<typeof begin>>

const draft = (session: Session) => session.store.getState().draft
const dirty = (session: Session) =>
  [CATEGORIES, PRODUCTS, SIZES].filter((section) => section.isDirty(session.store.getState())).map((section) => section.id)
const pick = (session: Session, id: number, name: string) => session.store.getState().updateDraft((current) => ({
  ...current,
  categories: [...current.categories, { id, name, businessTypeId: null, description: null, imageUrl: null, displayOrder: null }],
}), 4)
const addProduct = (session: Session, categoryId: number, name: string) =>
  session.store.getState().addPendingProduct({ name, categoryId, measurementId: 1, measurementName: 'WEIGHT' })
/** Fills a new size of the first saved product, or of `productId`. */
function addSize(session: Session, quantity: number, productId = draft(session).products[0].id) {
  const like = draft(session).skus[0]
  const id = `draft-sku-${productId}-${quantity}`
  session.store.getState().updateDraft((current) => ({
    ...current, skus: [...current.skus, { ...like, id, productId, quantity, listPrice: 100, salePrice: 90, active: true }],
  }), 6)
  return id
}

beforeEach(() => {
  resetDemoState()
  invalidateOnboardingResources()
  invalidateMeasurementCatalog()
  invalidateVendorContext()
  signIn()
})

afterEach(() => {
  useAuthStore.getState().clearSession()
  vi.restoreAllMocks()
})

describe('managed setup session', () => {
  it('saves for an administrator whose own vendor id is another store', async () => {
    const session = await begin()
    addSize(session, 750)
    await expect(session.save(SIZES)).resolves.toEqual({ kind: 'saved' })
    expect((await setup.getVendorSkus(STORE)).map((sku) => sku.quantity)).toContain(750)
    expect(dirty(session)).toEqual([])
  })

  it('discards one section back to its saved copy, with the unsaved picks that hung off it', async () => {
    const session = await begin()
    const saved = draft(session)
    pick(session, 3, 'Dairy')
    const productId = addProduct(session, saved.categories[0].id, 'Plum Pickle')
    session.store.getState().updateDraft((current) => ({
      ...current, skus: current.skus.map((sku, index) => index ? sku : { ...sku, listPrice: 999 }),
    }), 6)
    expect(dirty(session)).toEqual(['categories', 'products', 'sizes'])

    expect(session.discard(CATEGORIES)).toBe(true)
    expect(draft(session).categories).toEqual(saved.categories)
    expect(draft(session).products.some((product) => product.id === productId)).toBe(true)
    expect(dirty(session)).toEqual(['products', 'sizes'])
    session.discard(PRODUCTS)
    session.discard(SIZES)
    expect(dirty(session)).toEqual([])
    expect(draft(session)).toMatchObject({ categories: saved.categories, products: saved.products, skus: saved.skus })
  })

  it('counts an untouched new size row as clean, and one with anything typed as an edit', async () => {
    const session = await begin()
    const like = draft(session).skus[0]
    const blank = { ...like, id: `draft-sku-${like.productId}-1`, unit: 'kg', quantity: null, listPrice: null, salePrice: null }
    session.store.getState().updateDraft((current) => ({ ...current, skus: [...current.skus, blank] }), 6)
    expect(dirty(session)).toEqual([])
    session.store.getState().updateDraft((current) => ({
      ...current, skus: current.skus.map((sku) => sku.id === blank.id ? { ...sku, quantity: 1 } : sku),
    }), 6)
    expect(dirty(session)).toEqual(['sizes'])
  })

  it('keeps the products that were assigned before a save failed, and assigns only the rest again', async () => {
    const session = await begin()
    pick(session, 3, 'Dairy')
    await session.save(CATEGORIES)
    const [pickles] = draft(session).categories
    addProduct(session, pickles.id, 'Plum Pickle')
    addProduct(session, 3, 'Paneer')
    const create = vi.spyOn(setup, 'createProduct')
    const real = setup.assignProducts
    const assign = vi.spyOn(setup, 'assignProducts')
      .mockImplementationOnce(real).mockRejectedValueOnce(new Error('The server is busy.'))

    await expect(session.save(PRODUCTS)).resolves.toMatchObject({ kind: 'failed', issue: { field: 'products', message: 'The server is busy.' } })
    expect(dirty(session)).toEqual(['products'])
    await expect(session.save(PRODUCTS)).resolves.toEqual({ kind: 'saved' })
    expect(create).toHaveBeenCalledTimes(2)
    expect(assign.mock.calls.map(([, categoryId]) => categoryId)).toEqual([pickles.id, 3, 3])
  })

  it('never discards a product a failed save did assign', async () => {
    const session = await begin()
    pick(session, 3, 'Dairy')
    await session.save(CATEGORIES)
    addProduct(session, draft(session).categories[0].id, 'Plum Pickle')
    addProduct(session, 3, 'Paneer')
    const real = setup.assignProducts
    vi.spyOn(setup, 'assignProducts').mockImplementationOnce(real).mockRejectedValueOnce(new Error('Busy.'))
    await session.save(PRODUCTS)

    session.discard(PRODUCTS)
    await session.load(PRODUCTS)
    expect(draft(session).products.map((product) => product.name)).toContain('Plum Pickle')
    expect(draft(session).products.map((product) => product.name)).not.toContain('Paneer')
    expect(dirty(session)).toEqual([])
  })

  it('takes the stored id of a size created before the save failed, keeping edits still to send', async () => {
    const session = await begin()
    const second = draft(session).products[1].id
    addSize(session, 750)
    addSize(session, 800, second)
    const real = setup.createSkus
    const create = vi.spyOn(setup, 'createSkus').mockImplementationOnce(real).mockRejectedValueOnce(new Error('Busy.'))
    await expect(session.save(SIZES)).resolves.toMatchObject({ kind: 'failed' })
    const stored = draft(session).skus.find((sku) => sku.quantity === 750)!
    expect(stored.id).toMatch(/^sku-\d+$/)

    // The stored one can be repriced before the retry, which adds only the other.
    session.store.getState().updateDraft((current) => ({
      ...current, skus: current.skus.map((sku) => sku.id === stored.id ? { ...sku, salePrice: 80 } : sku),
    }), 6)
    await expect(session.save(SIZES)).resolves.toEqual({ kind: 'saved' })
    expect(create).toHaveBeenCalledTimes(3)
    const skus = await setup.getVendorSkus(STORE)
    expect(skus.filter((sku) => sku.quantity === 750).map((sku) => sku.salePrice)).toEqual([80])
    expect(skus.filter((sku) => sku.quantity === 800)).toHaveLength(1)
  })

  it('stops writing and applies nothing once another session has taken over', async () => {
    const session = await begin()
    session.store.getState().addPendingCategory({ name: 'Bakery' })
    const assign = vi.spyOn(setup, 'saveCategories')
    const real = setup.createCategory
    vi.spyOn(setup, 'createCategory').mockImplementationOnce(async (input) => {
      const id = await real(input)
      signIn('admin-2')
      return id
    })
    await expect(session.save(CATEGORIES)).resolves.toEqual({ kind: 'ended' })
    expect(assign).not.toHaveBeenCalled()
    expect(draft(session).categories.at(-1)).toMatchObject({ name: 'Bakery', pending: true })
    await expect(session.save(CATEGORIES)).resolves.toEqual({ kind: 'ended' })
  })

  it('locks Sizes only while a submitted store awaits approval, suspended or not', () => {
    const submitted = { status: 'COMPLETED', description: null, nextStep: 11 } as const
    const lock = (vendorStatus: string, approvalStatus: string) => SIZES.lock({ vendorStatus, approvalStatus, onboarding: submitted })
    expect(lock('ACTIVE', 'PENDING')).toBe('Sizes and prices are read-only while this store is under review. They unlock after approval.')
    expect(lock('SUSPENDED', 'PENDING')).toMatch(/^Sizes and prices are read-only while this suspended store awaits approval/)
    expect(lock('ACTIVE', 'APPROVED')).toBeNull()
    expect(lock('ACTIVE', 'REJECTED')).toBeNull()
    expect(lock('SUSPENDED', 'APPROVED')).toBeNull()
    expect(lock('SUSPENDED', 'REJECTED')).toBeNull()
    expect(SIZES.lock({ vendorStatus: 'INACTIVE', approvalStatus: 'PENDING', onboarding: { ...submitted, nextStep: 7 } })).toBeNull()
  })

  it('locks Sizes for a submitted store suspended while its approval is still pending', async () => {
    const real = setup.getVendorContext
    vi.spyOn(setup, 'getVendorContext').mockImplementation(async (id) =>
      ({ ...await real(id), vendorStatus: 'SUSPENDED', approvalStatus: 'PENDING' }))
    const session = await begin()
    expect(selectStoreIsSubmitted(session.store.getState())).toBe(true)
    expect(selectStoreIsApproved(session.store.getState())).toBe(false)
    const create = vi.spyOn(setup, 'createSkus')
    addSize(session, 750)

    await expect(session.save(SIZES)).resolves.toEqual({
      kind: 'locked',
      message: 'Sizes and prices are read-only while this suspended store awaits approval. They unlock after approval.',
    })
    expect(create).not.toHaveBeenCalled()
  })

  it('keeps Sizes editable for a store still setting up, though its approval is pending too', async () => {
    const real = setup.getVendorContext
    vi.spyOn(setup, 'getVendorContext').mockImplementation(async (id) => ({
      ...await real(id),
      vendorStatus: 'INACTIVE',
      approvalStatus: 'PENDING',
      onboarding: { status: 'IN_PROGRESS', description: 'Store setup is in progress.', nextStep: 7 },
    }))
    const session = await begin()
    expect(selectStoreIsSubmitted(session.store.getState())).toBe(false)
    addSize(session, 750)

    await expect(session.save(SIZES)).resolves.toEqual({ kind: 'saved' })
  })

  it('reads a store again on each visit, so a price changed on Products is not put back', async () => {
    const first = await begin()
    first.end()
    const [size] = await setup.getVendorSkus(STORE)
    await setup.updateSkuPrice(size.skuId, size.priceId!, { listPrice: 77, salePrice: 66 })
    const session = await begin()
    expect(draft(session).skus[0]).toMatchObject({ listPrice: 77, salePrice: 66 })
  })
})

describe('managed setup session: Delivery and Payments', () => {
  async function beginCheckout(vendorId = STORE) {
    const session = createManagedSetupSession(vendorId, () => refreshContext(vendorId))
    session.start()
    session.applyContext(await refreshContext(vendorId))
    await session.load(DELIVERY)
    session.open(DELIVERY)
    return session
  }
  const unsaved = (session: Session) =>
    [DELIVERY, PAYMENTS].filter((section) => section.isDirty(session.store.getState())).map((section) => section.id)
  const setCharge = (session: Session, charge: number) => session.store.getState().updateDraft((current) => ({
    ...current, delivery: { ...current.delivery, shipping: { ...current.delivery.shipping, charge } },
  }), 7)
  /** Offers exactly these methods, the first as the default. */
  const offer = (session: Session, ...types: string[]) => session.store.getState().updateDraft((current) => ({
    ...current,
    payments: current.payments.map((payment) => ({ ...payment, enabled: types.includes(payment.type), isDefault: payment.type === types[0] })),
  }), 8)
  /** Makes an offered method the default, as its radio does. */
  const offerDefault = (session: Session, type: string) => session.store.getState().updateDraft((current) => ({
    ...current, payments: current.payments.map((payment) => ({ ...payment, isDefault: payment.enabled && payment.type === type })),
  }), 8)
  const typeUpi = (session: Session, upiId: string) => {
    const { runtime, updateRuntime } = session.store.getState()
    updateRuntime({ paymentDetails: { ...runtime.paymentDetails, upiId } }, 8)
  }
  const upiId = (session: Session) => session.store.getState().runtime.paymentDetails.upiId
  const stored = async (vendorId = STORE) => {
    const checkout = await setup.getCheckoutOptions(vendorId)
    return checkout && {
      charge: checkout.shippingConfig.deliveryCharge,
      payments: checkout.payments.map((payment) => payment.type),
      upi: checkout.payments.find((payment) => payment.type === 'PRE_PAID')?.details.upi_account,
    }
  }

  it('saves Delivery with the saved payments, leaving unsaved payment edits unsaved', async () => {
    const session = await beginCheckout()
    const before = await stored()
    expect(before).toMatchObject({ charge: 40, payments: ['PRE_PAID', 'CASH_ON_DELIVERY'] })
    setCharge(session, 65)
    offer(session, 'PRE_PAID')
    typeUpi(session, 'typed@bank')

    await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'saved' })
    expect(await stored()).toEqual({ ...before, charge: 65 })
    expect(unsaved(session)).toEqual(['payments'])
    expect(upiId(session)).toBe('typed@bank')

    await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
    expect(await stored()).toEqual({ charge: 65, payments: ['PRE_PAID'], upi: 'typed@bank' })
    expect(unsaved(session)).toEqual([])
  })

  it('removes a payment method with the saved delivery, leaving unsaved delivery edits unsaved', async () => {
    const session = await beginCheckout()
    setCharge(session, 65)
    offer(session, 'CASH_ON_DELIVERY')
    await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
    expect(await stored()).toEqual({ charge: 40, payments: ['CASH_ON_DELIVERY'], upi: undefined })
    expect(unsaved(session)).toEqual(['delivery'])
    expect(draft(session).delivery.shipping.charge).toBe(65)
  })

  it('counts untouched defaults of a store with no checkout as clean, and saves them', async () => {
    const session = await beginCheckout(NO_CHECKOUT)
    expect(session.account.getState().checkoutSaved).toBe(false)
    expect(unsaved(session)).toEqual([])
    await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'saved' })
    expect(await stored(NO_CHECKOUT)).toEqual({ charge: 30, payments: [], upi: undefined })
    expect(session.account.getState().checkoutSaved).toBe(true)
  })

  it('saves Payments first with default delivery, never Delivery\'s unsaved edits', async () => {
    const session = await beginCheckout(NO_CHECKOUT)
    setCharge(session, 65)
    offer(session, 'CASH_ON_DELIVERY')
    await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
    expect(await stored(NO_CHECKOUT)).toEqual({ charge: 30, payments: ['CASH_ON_DELIVERY'], upi: undefined })
    expect(session.account.getState().checkoutSaved).toBe(true)

    expect(unsaved(session)).toEqual(['delivery'])
    session.discard(DELIVERY)
    expect(draft(session).delivery.shipping.charge).toBe(30)
    expect(unsaved(session)).toEqual([])
  })

  it('keeps typed payment details when the store\'s context is read again, and discards them to the saved ones', async () => {
    const session = await beginCheckout()
    const saved = upiId(session)
    expect(saved).toMatch(/@upi$/)
    setCharge(session, 65)
    offer(session, 'PRE_PAID')
    typeUpi(session, 'typed@bank')
    session.applyContext(await refreshContext())
    expect(upiId(session)).toBe('typed@bank')
    expect(unsaved(session)).toEqual(['delivery', 'payments'])

    expect(session.discard(PAYMENTS)).toBe(true)
    expect(upiId(session)).toBe(saved)
    expect(draft(session).payments.every((payment) => payment.enabled)).toBe(true)
    expect(draft(session)).not.toHaveProperty('paymentDetails')
    expect(unsaved(session)).toEqual(['delivery'])
  })

  it('counts a changed UPI ID alone as unsaved', async () => {
    const session = await beginCheckout()
    const saved = upiId(session)
    typeUpi(session, 'typed@bank')
    expect(unsaved(session)).toEqual(['payments'])
    typeUpi(session, saved)
    expect(unsaved(session)).toEqual([])
  })

  it('keeps both sections\' input after a refused save, and the saved delivery when Payments is saved next', async () => {
    const session = await beginCheckout()
    setCharge(session, 65)
    offer(session, 'PRE_PAID')
    typeUpi(session, 'typed@bank')
    vi.spyOn(setup, 'saveCheckoutOptions').mockRejectedValueOnce(new Error('The server is busy.'))
    await expect(session.save(DELIVERY)).resolves.toMatchObject({ kind: 'failed', issue: { step: 7, field: 'fulfillment', message: 'The server is busy.' } })
    expect(unsaved(session)).toEqual(['delivery', 'payments'])

    await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
    expect(await stored()).toEqual({ charge: 40, payments: ['PRE_PAID'], upi: 'typed@bank' })
    expect(unsaved(session)).toEqual(['delivery'])
    await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'saved' })
    expect(await stored()).toMatchObject({ charge: 65, upi: 'typed@bank' })
  })

  it('does not undo a delivery save that landed but answered with an error', async () => {
    const session = await beginCheckout(NO_CHECKOUT)
    setCharge(session, 65)
    const real = setup.saveCheckoutOptions
    vi.spyOn(setup, 'saveCheckoutOptions').mockImplementationOnce(async (...input) => {
      await real(...input)
      throw new Error('The connection dropped.')
    })
    await expect(session.save(DELIVERY)).resolves.toMatchObject({ kind: 'failed' })
    expect(session.open(PAYMENTS)).toBe(false)
    await session.load(PAYMENTS)
    offer(session, 'CASH_ON_DELIVERY')
    await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
    expect(await stored(NO_CHECKOUT)).toMatchObject({ charge: 65, payments: ['CASH_ON_DELIVERY'] })
    expect(unsaved(session)).toEqual([])
  })

  it('writes nothing once closed, and applies nothing when another administrator takes over mid-save', async () => {
    const session = await beginCheckout()
    setCharge(session, 65)
    const real = setup.saveCheckoutOptions
    const write = vi.spyOn(setup, 'saveCheckoutOptions').mockImplementationOnce(async (...input) => {
      await real(...input)
      signIn('admin-2')
    })
    await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'ended' })
    expect(unsaved(session)).toEqual(['delivery'])

    signIn()
    session.end()
    await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'ended' })
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('keeps a newer schedule edit when a save fails after another schedule was saved', async () => {
    const session = await beginCheckout()
    const schedule = (patch: Partial<ReturnType<typeof draft>['delivery']>) =>
      session.store.getState().updateDraft((current) => ({ ...current, delivery: { ...current.delivery, ...patch } }), 7)
    schedule({ fixedWindow: { minDeliveryDays: 2, maxDeliveryDays: 6 } })
    await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'saved' })
    schedule({ schedulingStrategy: 'INSTANT' })
    offer(session, 'PRE_PAID')
    typeUpi(session, 'typed@bank')
    // Stored with the instant settings alone; the unsaved payments outlive reading that back.
    await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'saved' })
    expect(unsaved(session)).toEqual(['payments'])
    expect(upiId(session)).toBe('typed@bank')

    schedule({ schedulingStrategy: 'FIXED_WINDOW', fixedWindow: { minDeliveryDays: 2, maxDeliveryDays: 5 } })
    vi.spyOn(setup, 'saveCheckoutOptions').mockRejectedValueOnce(new Error('The server is busy.'))
    await expect(session.save(DELIVERY)).resolves.toMatchObject({ kind: 'failed' })
    await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'saved' })
    expect(await setup.getCheckoutOptions(STORE)).toMatchObject({
      schedulingStrategy: 'FIXED_WINDOW', schedulingConfig: { min_delivery_days: 2, max_delivery_days: 5 },
    })
    expect(unsaved(session)).toEqual(['payments'])
  })

  it('keeps a newer payment detail when a save fails after one the server trimmed', async () => {
    const session = await beginCheckout()
    const typeHolder = (upiAccountHolderName: string) => {
      const { runtime, updateRuntime } = session.store.getState()
      updateRuntime({ paymentDetails: { ...runtime.paymentDetails, upiAccountHolderName } }, 8)
    }
    typeHolder('Ravi ')
    setCharge(session, 65)
    await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
    expect(unsaved(session)).toEqual(['delivery'])
    expect(draft(session).delivery.shipping.charge).toBe(65)

    typeHolder('Ravi Kumar')
    vi.spyOn(setup, 'saveCheckoutOptions').mockRejectedValueOnce(new Error('The server is busy.'))
    await expect(session.save(PAYMENTS)).resolves.toMatchObject({ kind: 'failed' })
    await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
    const checkout = await setup.getCheckoutOptions(STORE)
    expect(checkout!.payments[0]).toMatchObject({ type: 'PRE_PAID', details: { account_holder_name: 'Ravi Kumar' } })
    expect(unsaved(session)).toEqual(['delivery'])
  })

  it('still reports a save whose result could not be read back, leaving nothing unsaved', async () => {
    const session = await beginCheckout()
    setCharge(session, 65)
    vi.spyOn(setup, 'getCheckoutOptions').mockRejectedValueOnce(new Error('Busy.'))
    await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'saved' })
    expect(unsaved(session)).toEqual([])
    expect(await stored()).toMatchObject({ charge: 65 })
  })

  describe('with a saved bank transfer, which setup does not offer', () => {
    const BANK = { account_holder_name: 'Ravi', account_number: '000111222', ifsc_code: 'TEST0000001', bank_name: 'Test Bank' }
    /** Saves these methods to the store, the first as the default. */
    async function saveMethods(...types: ('PRE_PAID' | 'ONLINE' | 'CASH_ON_DELIVERY')[]) {
      const { delivery } = draft(await beginCheckout())
      await setup.saveCheckoutOptions(STORE, delivery, {
        options: types.map((type, index) => ({ type, enabled: true, isDefault: index === 0 })),
        details: {
          upiId: 'saved@bank', upiAccountHolderName: 'Ravi',
          bankAccountHolderName: BANK.account_holder_name, bankAccountNumber: BANK.account_number,
          bankIfscCode: BANK.ifsc_code, bankName: BANK.bank_name,
        },
      })
    }
    const methods = async () => (await setup.getCheckoutOptions(STORE))!.payments
      .map(({ type, isDefault, details }) => ({ type, isDefault, ...(type === 'ONLINE' ? { details } : {}) }))

    it('keeps it, its details and its default flag through both saves, never as an edit', async () => {
      await saveMethods('ONLINE', 'CASH_ON_DELIVERY')
      const session = await beginCheckout()
      expect(unsaved(session)).toEqual([])
      const kept = [
        { type: 'CASH_ON_DELIVERY', isDefault: false },
        { type: 'ONLINE', isDefault: true, details: BANK },
      ]
      setCharge(session, 65)
      await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'saved' })
      expect(await methods()).toEqual(kept)

      typeUpi(session, 'typed@bank')
      await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
      expect(await methods()).toEqual(kept)
      expect(unsaved(session)).toEqual([])
    })

    it('gives up the default once another method is chosen as it', async () => {
      await saveMethods('ONLINE', 'CASH_ON_DELIVERY')
      const session = await beginCheckout()
      offerDefault(session, 'CASH_ON_DELIVERY')
      await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
      expect(await methods()).toEqual([
        { type: 'CASH_ON_DELIVERY', isDefault: true },
        { type: 'ONLINE', isDefault: false, details: BANK },
      ])
    })

    it('never lets a store save two defaults', async () => {
      await saveMethods('PRE_PAID', 'ONLINE')
      const read = (await setup.getCheckoutOptions(STORE))!
      vi.spyOn(setup, 'getCheckoutOptions').mockResolvedValueOnce({
        ...read, payments: read.payments.map((payment) => ({ ...payment, isDefault: true })),
      })
      const session = await beginCheckout()
      setCharge(session, 65)
      await session.save(DELIVERY)
      expect((await methods()).map(({ type, isDefault }) => [type, isDefault])).toEqual([['PRE_PAID', true], ['ONLINE', false]])
    })

    it('saves a store whose only method it is', async () => {
      await saveMethods('ONLINE')
      const session = await beginCheckout()
      setCharge(session, 65)
      await expect(session.save(DELIVERY)).resolves.toEqual({ kind: 'saved' })
      await expect(session.save(PAYMENTS)).resolves.toEqual({ kind: 'saved' })
      expect(await methods()).toEqual([{ type: 'ONLINE', isDefault: true, details: BANK }])
    })
  })

  it('reads checkout again on each visit', async () => {
    const first = await beginCheckout()
    setCharge(first, 65)
    await first.save(DELIVERY)
    const second = await beginCheckout()
    expect(draft(second).delivery.shipping.charge).toBe(65)
  })

  it.each([
    [DELIVERY, 'Delivery settings are'],
    [PAYMENTS, 'Payment methods are'],
  ])('locks $id only while a submitted store awaits approval', (section, subject) => {
    const submitted = { status: 'COMPLETED', description: null, nextStep: 11 } as const
    const lock = (vendorStatus: string, approvalStatus: string) => section.lock({ vendorStatus, approvalStatus, onboarding: submitted })
    expect(lock('ACTIVE', 'PENDING')).toBe(`${subject} read-only while this store is under review. They unlock after approval.`)
    expect(lock('SUSPENDED', 'PENDING')).toBe(`${subject} read-only while this suspended store awaits approval. They unlock after approval.`)
    for (const [status, approval] of [['ACTIVE', 'APPROVED'], ['ACTIVE', 'REJECTED'], ['SUSPENDED', 'APPROVED'], ['SUSPENDED', 'REJECTED']]) {
      expect(lock(status, approval)).toBeNull()
    }
    expect(section.lock({ vendorStatus: 'INACTIVE', approvalStatus: 'PENDING', onboarding: { ...submitted, nextStep: 7 } })).toBeNull()
  })
})

describe('managed setup session: Store details', () => {
  const LOGO = new File(['logo'], 'logo.png', { type: 'image/png' })
  const BANNER = new File(['banner'], 'banner.png', { type: 'image/png' })
  const LOGO_URL = 'https://images.example.test/logo.png'
  const BANNER_URL = 'https://images.example.test/banner.png'

  async function beginDetails(vendorId = STORE) {
    const session = createManagedSetupSession(vendorId, () => refreshContext(vendorId))
    session.start()
    session.applyContext(await refreshContext(vendorId))
    await session.load(STORE_DETAILS)
    session.open(STORE_DETAILS)
    return session
  }
  const isDirty = (session: Session) => STORE_DETAILS.isDirty(session.store.getState())
  const runtime = (session: Session) => session.store.getState().runtime
  const edit = (session: Session, patch: Partial<ReturnType<typeof draft>['storefront']>) => session.store.getState().updateDraft((current) => ({
    ...current,
    business: { ...current.business, businessName: patch.storeName ?? current.business.businessName },
    storefront: { ...current.storefront, ...patch },
  }), 9)
  const typeNumbers = (session: Session, orderWhatsapp: string, supportWhatsapp: string) =>
    session.store.getState().updateRuntime({ orderWhatsapp, supportWhatsapp }, 9)
  const choose = (session: Session, kind: 'logo' | 'banner', file: File) =>
    session.store.getState().setImage(kind, file, `blob:${file.name}`)
  const imageStates = (session: Session) => session.account.getState().images
  const settled = () => new Promise((resolve) => setTimeout(resolve))
  /** The context is no longer known to be current, as after another tab's write. */
  const contextGoesStale = () => invalidateVendorContext(STORE)

  function spyReads() {
    return [
      vi.spyOn(setup, 'getVendorProfile'),
      vi.spyOn(setup, 'getStorefrontSettings'),
      vi.spyOn(images, 'getImage'),
    ]
  }

  it('is editable only when the store is open, never taking a pending approval for one', () => {
    const submitted = { status: 'COMPLETED', description: null, nextStep: 11 } as const
    const lock = (vendorStatus: string, approvalStatus: string, nextStep = 11) =>
      STORE_DETAILS.lock({ vendorStatus, approvalStatus, onboarding: { ...submitted, nextStep } })
    expect(lock('ACTIVE', 'APPROVED')).toBeNull()
    expect(lock('ACTIVE', 'PENDING')).toBe('Only the logo and banner can be changed while this store is under review. Other store details unlock once it is open.')
    expect(lock('INACTIVE', 'PENDING', 7)).toBe('Only the logo and banner can be changed while this store is setting up. Other store details unlock once it is open.')
    expect(lock('ACTIVE', 'APPROVED', 7)).toMatch(/while this store is setting up/)
    expect(lock('ACTIVE', 'REJECTED')).toBe('Only the logo and banner can be changed because this store was not approved. Other store details unlock once it is open.')
    expect(lock('SUSPENDED', 'APPROVED')).toBe('Only the logo and banner can be changed while this store is suspended. Other store details unlock once it is open.')
    expect(lock('SUSPENDED', 'PENDING')).toMatch(/suspended/)
  })

  const CLOSED_STORES = [NO_CHECKOUT, demoStore('ACTIVE', 'PENDING'), demoStore('ACTIVE', 'REJECTED'), demoStore('SUSPENDED', 'REJECTED')]

  it.each(CLOSED_STORES)('reads and replaces only the images of store %s, which is not open', async (id) => {
    const [profile, settings, image] = spyReads()
    const write = vi.spyOn(setup, 'saveStorefront')
    const session = await beginDetails(id)
    await settled()
    expect(image.mock.calls.map(([, kind]) => kind)).toEqual(['logo', 'banner'])
    expect(session.open(STORE_DETAILS)).toBe(true)

    choose(session, 'logo', LOGO)
    expect(isDirty(session)).toBe(true)
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'saved' })
    expect(await images.getImage(id, 'logo')).toBe(runtime(session).logoUrl)
    expect(runtime(session).logoFile).toBeNull()
    expect(session.account.getState().unsentImages).toEqual([])
    expect(isDirty(session)).toBe(false)
    for (const call of [profile, settings, write]) expect(call).not.toHaveBeenCalled()
  })

  it('keeps the logo stored for a suspended store when its banner is refused, and sends only the banner again', async () => {
    const session = await beginDetails(CLOSED_STORES[3])
    choose(session, 'logo', LOGO)
    choose(session, 'banner', BANNER)
    const upload = vi.spyOn(images, 'uploadImage')
      .mockResolvedValueOnce(LOGO_URL).mockRejectedValueOnce(new Error('Too busy.')).mockResolvedValueOnce(BANNER_URL)
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({
      kind: 'images-failed', issues: [{ step: 9, field: 'store-banner-file', message: 'Banner: Too busy.' }],
    })
    expect(runtime(session)).toMatchObject({ logoFile: null, logoUrl: LOGO_URL, bannerFile: BANNER })
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'saved' })
    expect(upload.mock.calls.map(([, kind]) => kind)).toEqual(['logo', 'banner', 'banner'])
    expect(isDirty(session)).toBe(false)
  })

  it('discards an image chosen for a store that is not open', async () => {
    const session = await beginDetails(CLOSED_STORES[3])
    choose(session, 'banner', BANNER)
    session.discard(STORE_DETAILS)
    expect(runtime(session)).toMatchObject({ bannerFile: null, bannerUrl: null })
    expect(isDirty(session)).toBe(false)
  })

  it('uploads only the images asked for when a suspended store has opened since', async () => {
    const id = CLOSED_STORES[3]
    const session = await beginDetails(id)
    choose(session, 'logo', LOGO)
    const context = await setup.getVendorContext(id)
    vi.spyOn(setup, 'getVendorContext').mockResolvedValue({ ...context, vendorStatus: 'ACTIVE', approvalStatus: 'APPROVED' })
    const settings = await setup.getStorefrontSettings(STORE)
    vi.spyOn(setup, 'getStorefrontSettings').mockResolvedValue(settings)
    const write = vi.spyOn(setup, 'saveStorefront')
    invalidateVendorContext(id)
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'saved' })
    expect(runtime(session).logoFile).toBeNull()
    expect(write).not.toHaveBeenCalled()
  })

  it('writes nothing, and reads nothing more, once the store has stopped being open', async () => {
    const session = await beginDetails()
    edit(session, { tagline: 'Fresh daily' })
    choose(session, 'logo', LOGO)
    const reads = spyReads()
    const writes = [vi.spyOn(setup, 'saveStorefront'), vi.spyOn(images, 'uploadImage')]
    const context = await setup.getVendorContext(STORE)
    vi.spyOn(setup, 'getVendorContext').mockResolvedValue({ ...context, vendorStatus: 'SUSPENDED' })
    contextGoesStale()

    await expect(session.save(STORE_DETAILS)).resolves.toEqual({
      kind: 'locked', message: 'Only the logo and banner can be changed while this store is suspended. Other store details unlock once it is open.',
    })
    for (const call of [...reads, ...writes]) expect(call).not.toHaveBeenCalled()
  })

  it('stops before the storefront write when the store closes while an image uploads', async () => {
    const session = await beginDetails()
    choose(session, 'logo', LOGO)
    const context = await setup.getVendorContext(STORE)
    vi.spyOn(images, 'uploadImage').mockImplementationOnce(async () => {
      session.applyContext({ ...context, approvalStatus: 'PENDING' })
      return LOGO_URL
    })
    const write = vi.spyOn(setup, 'saveStorefront')
    await expect(session.save(STORE_DETAILS)).resolves.toMatchObject({ kind: 'locked' })
    expect(write).not.toHaveBeenCalled()
    // The chosen logo is kept, and can still be saved on its own.
    expect(runtime(session).logoFile).toBe(LOGO)
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'saved' })
    expect(isDirty(session)).toBe(false)
    expect(write).not.toHaveBeenCalled()
  })

  it('starts clean from the storefront, with its own WhatsApp numbers and the profile\'s only as a fallback', async () => {
    const profile = await setup.getVendorProfile(STORE)
    vi.spyOn(setup, 'getVendorProfile').mockResolvedValue({ ...profile, contactNumber: '+919123456780' })
    const saved = await setup.getStorefrontSettings(STORE)
    const read = vi.spyOn(setup, 'getStorefrontSettings').mockResolvedValue({ ...saved, orderWhatsapp: '+919876543211', supportWhatsapp: '' })
    const first = await beginDetails()
    expect(draft(first).storefront).toMatchObject({ storeName: 'Sample Pickle House', fontFamily: 'Poppins', themePreset: 'WARM' })
    expect(runtime(first)).toMatchObject({ orderWhatsapp: '9876543211', supportWhatsapp: '' })
    expect(isDirty(first)).toBe(false)

    read.mockResolvedValue({ ...saved, orderWhatsapp: '' })
    const second = await beginDetails()
    expect(runtime(second).orderWhatsapp).toBe('9123456780')
    expect(isDirty(second)).toBe(false)
  })

  it('saves with the storefront write alone, and shows the new name everywhere', async () => {
    const session = await beginDetails()
    const writes = [vi.spyOn(setup, 'saveBusinessType'), vi.spyOn(setup, 'saveCheckoutOptions'), vi.spyOn(images, 'uploadImage')]
    edit(session, { storeName: '  Renamed Pickles ', instagram: '@renamed.pickles', heroBadges: ['Fresh', '  '] })
    typeNumbers(session, '9123456780', '')
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'saved' })

    for (const write of writes) expect(write).not.toHaveBeenCalled()
    expect(await setup.getStorefrontSettings(STORE)).toMatchObject({ storeName: 'Renamed Pickles', orderWhatsapp: '+919123456780', supportWhatsapp: '' })
    expect((await setup.getVendorContext(STORE)).businessName).toBe('Renamed Pickles')
    expect((await vendorService.getStoreProfile(STORE)).businessName).toBe('Renamed Pickles')
    const listed = await platformVendorsService.list({ page: 0, pageSize: 20, searchKey: 'renamed' })
    expect(listed.items.map((vendor) => [String(vendor.id), vendor.name])).toEqual([[STORE, 'Renamed Pickles']])
    // What the server made of it, so nothing is left unsaved.
    expect(draft(session).storefront).toMatchObject({ storeName: 'Renamed Pickles', heroBadges: ['Fresh'] })
    expect(isDirty(session)).toBe(false)
  })

  it('still reports a save whose result could not be read back, leaving nothing unsaved', async () => {
    const session = await beginDetails()
    edit(session, { tagline: 'Fresh daily' })
    vi.spyOn(setup, 'getStorefrontSettings').mockRejectedValueOnce(new Error('Busy.'))
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'saved' })
    expect(isDirty(session)).toBe(false)
    expect(draft(session).storefront.tagline).toBe('Fresh daily')
  })

  it('keeps typed WhatsApp numbers when the context is read again, and puts the saved ones back on discard', async () => {
    const session = await beginDetails()
    const { orderWhatsapp, supportWhatsapp } = runtime(session)
    const saved = draft(session)
    typeNumbers(session, '9123456780', '9123456781')
    expect(isDirty(session)).toBe(true)
    session.applyContext(await refreshContext())
    expect(runtime(session)).toMatchObject({ orderWhatsapp: '9123456780', supportWhatsapp: '9123456781' })

    edit(session, { storeName: 'Other Name' })
    expect(session.discard(STORE_DETAILS)).toBe(true)
    expect(runtime(session)).toMatchObject({ orderWhatsapp, supportWhatsapp })
    expect(draft(session)).toEqual(saved)
    expect(isDirty(session)).toBe(false)
  })

  it('fails the load, showing no form, when the storefront cannot be read', async () => {
    vi.spyOn(setup, 'getStorefrontSettings').mockRejectedValueOnce(new Error('Storefront is unavailable.'))
    const session = createManagedSetupSession(STORE, () => refreshContext())
    session.start()
    session.applyContext(await refreshContext())
    await expect(session.load(STORE_DETAILS)).rejects.toThrow('Storefront is unavailable.')
    expect(session.open(STORE_DETAILS)).toBe(false)
    await session.load(STORE_DETAILS)
    expect(session.open(STORE_DETAILS)).toBe(true)
  })

  it('reads the logo and banner apart, so neither holds up the form or a save that leaves them out', async () => {
    let resolveBanner!: (url: string) => void
    const read = vi.spyOn(images, 'getImage').mockImplementation((_id, kind) => kind === 'logo'
      ? Promise.reject(new Error('Busy.'))
      : new Promise((resolve) => { resolveBanner = resolve }))
    const session = await beginDetails()
    await settled()
    expect(imageStates(session)).toEqual({ logo: 'failed', banner: 'loading' })

    const write = vi.spyOn(setup, 'saveStorefront')
    edit(session, { tagline: 'Fresh daily' })
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'saved' })
    resolveBanner(BANNER_URL)
    await settled()
    expect(runtime(session)).toMatchObject({ logoUrl: null, bannerUrl: BANNER_URL })

    read.mockResolvedValue(LOGO_URL)
    const reads = read.mock.calls.length
    session.retryImage('banner')
    session.retryImage('logo')
    await settled()
    expect(read.mock.calls.slice(reads).map(([, kind]) => kind)).toEqual(['logo'])
    expect(imageStates(session)).toEqual({ logo: 'loaded', banner: 'loaded' })

    // Read by now, but still not chosen here.
    edit(session, { tagline: 'Fresh every day' })
    await session.save(STORE_DETAILS)
    for (const [, input] of write.mock.calls) expect(input).toMatchObject({ uploadedLogoUrl: null, uploadedBannerUrl: null })
  })

  it('never lets a late image read replace a chosen or uploaded file, or land after the visit', async () => {
    const late: ((url: string) => void)[] = []
    vi.spyOn(images, 'getImage').mockImplementation(() => new Promise((resolve) => { late.push(resolve) }))
    vi.spyOn(images, 'uploadImage').mockResolvedValue(LOGO_URL)
    vi.spyOn(setup, 'saveStorefront').mockResolvedValue(undefined)
    const session = await beginDetails()
    choose(session, 'logo', LOGO)
    choose(session, 'banner', BANNER)
    late[1]('https://images.example.test/old-banner.png')
    await settled()
    expect(runtime(session)).toMatchObject({ bannerFile: BANNER, bannerUrl: 'blob:banner.png' })
    session.store.getState().setImage('banner', null, null)

    await session.save(STORE_DETAILS)
    late[0]('https://images.example.test/old-logo.png')
    await settled()
    expect(runtime(session)).toMatchObject({ logoFile: null, logoUrl: LOGO_URL, savedLogoUrl: LOGO_URL })

    const closed = await beginDetails()
    closed.end()
    for (const resolve of late) resolve('https://images.example.test/late.png')
    await settled()
    expect(runtime(closed)).toMatchObject({ logoUrl: null, bannerUrl: null })
  })

  it('keeps every edit and the uploaded logo after the details are refused, and sends them on a retry', async () => {
    const session = await beginDetails()
    edit(session, { tagline: 'Fresh daily' })
    typeNumbers(session, '9123456780', '')
    choose(session, 'logo', LOGO)
    const upload = vi.spyOn(images, 'uploadImage').mockResolvedValue(LOGO_URL)
    const write = vi.spyOn(setup, 'saveStorefront').mockRejectedValueOnce(new Error('The server is busy.'))
    await expect(session.save(STORE_DETAILS)).resolves.toMatchObject({ kind: 'failed', issue: { step: 9, field: 'store-name', message: 'The server is busy.' } })
    expect(isDirty(session)).toBe(true)

    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'saved' })
    expect(upload).toHaveBeenCalledTimes(1)
    expect(write.mock.calls[1][1]).toMatchObject({ tagline: 'Fresh daily', orderWhatsapp: '9123456780', supportWhatsapp: '', uploadedLogoUrl: LOGO_URL, uploadedBannerUrl: null })
    expect(isDirty(session)).toBe(false)
  })

  it('keeps an uploaded logo when the banner is refused, and uploads only the banner again', async () => {
    const session = await beginDetails()
    choose(session, 'logo', LOGO)
    choose(session, 'banner', BANNER)
    const upload = vi.spyOn(images, 'uploadImage')
      .mockResolvedValueOnce(LOGO_URL).mockRejectedValueOnce(new Error('Too busy.')).mockResolvedValueOnce(BANNER_URL)
    const write = vi.spyOn(setup, 'saveStorefront')
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({
      kind: 'images-failed', issues: [{ step: 9, field: 'store-banner-file', message: 'Banner: Too busy.' }],
    })
    expect(write).not.toHaveBeenCalled()
    expect(runtime(session)).toMatchObject({ logoFile: null, logoUrl: LOGO_URL, bannerFile: BANNER })

    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'saved' })
    expect(upload.mock.calls.map(([id, kind]) => [id, kind])).toEqual([[STORE, 'logo'], [STORE, 'banner'], [STORE, 'banner']])
    expect(write).toHaveBeenCalledTimes(1)
    expect(write.mock.calls[0][1]).toMatchObject({ uploadedLogoUrl: LOGO_URL, uploadedBannerUrl: BANNER_URL })
    expect(isDirty(session)).toBe(false)
  })

  it('reads an image again after its upload reported an error, since it may have landed', async () => {
    const session = await beginDetails()
    await settled()
    expect(runtime(session).logoUrl).toBeNull()
    choose(session, 'logo', LOGO)
    const real = images.uploadImage
    vi.spyOn(images, 'uploadImage').mockImplementationOnce(async (...input) => {
      await real(...input)
      throw new Error('The connection dropped.')
    })
    const read = vi.spyOn(images, 'getImage')
    await expect(session.save(STORE_DETAILS)).resolves.toMatchObject({ kind: 'images-failed' })
    await settled()
    // The chosen file stays for a retry; without it, what did land shows.
    expect(runtime(session)).toMatchObject({ logoFile: LOGO, logoUrl: 'blob:logo.png' })
    session.discard(STORE_DETAILS)
    expect(read.mock.calls.map(([, kind]) => kind)).toEqual(['logo'])
    expect(runtime(session).logoUrl).toMatch(/^blob:/)
    expect(runtime(session).logoUrl).toBe(await images.getImage(STORE, 'logo'))
  })

  it('discards only what was not stored after a partial upload, revoking the dropped preview', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const session = await beginDetails()
    edit(session, { tagline: 'Fresh daily' })
    choose(session, 'logo', LOGO)
    choose(session, 'banner', BANNER)
    vi.spyOn(images, 'uploadImage').mockResolvedValueOnce(LOGO_URL).mockRejectedValueOnce(new Error('Too busy.'))
    await session.save(STORE_DETAILS)
    session.discard(STORE_DETAILS)

    expect(runtime(session)).toMatchObject({ logoUrl: LOGO_URL, bannerFile: null, bannerUrl: null })
    expect(revoke.mock.calls).toEqual([['blob:logo.png'], ['blob:banner.png']])
    expect(session.account.getState().unsentImages).toEqual([])
    expect(isDirty(session)).toBe(false)
  })

  it('never revokes the saved image itself when a new one is chosen and dropped', async () => {
    const saved = await images.uploadImage(STORE, 'logo', LOGO)
    expect(saved).toMatch(/^blob:/)
    const session = await beginDetails()
    await settled()
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    choose(session, 'logo', BANNER)
    session.discard(STORE_DETAILS)
    expect(runtime(session).logoUrl).toBe(saved)
    expect(revoke.mock.calls).toEqual([['blob:banner.png']])
  })

  it('drops chosen files when the visit ends, and starts again whole when it begins twice', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const session = createManagedSetupSession(STORE, () => refreshContext())
    const context = await refreshContext()
    // As StrictMode mounts.
    session.start()
    session.applyContext(context)
    const dropped = session.load(STORE_DETAILS)
    session.end()
    session.start()
    session.applyContext(context)
    await Promise.all([dropped, session.load(STORE_DETAILS)])
    await settled()
    expect(session.open(STORE_DETAILS)).toBe(true)
    expect(imageStates(session)).toEqual({ logo: 'loaded', banner: 'loaded' })

    choose(session, 'logo', LOGO)
    session.end()
    expect(revoke.mock.calls).toEqual([['blob:logo.png']])
    expect(runtime(session).logoFile).toBeNull()
  })

  it('stops after an upload once another administrator has signed in', async () => {
    const session = await beginDetails()
    choose(session, 'logo', LOGO)
    choose(session, 'banner', BANNER)
    const upload = vi.spyOn(images, 'uploadImage').mockImplementationOnce(async () => {
      signIn('admin-2')
      return LOGO_URL
    })
    const write = vi.spyOn(setup, 'saveStorefront')
    await expect(session.save(STORE_DETAILS)).resolves.toEqual({ kind: 'ended' })
    expect(upload).toHaveBeenCalledTimes(1)
    expect(write).not.toHaveBeenCalled()
    expect(runtime(session)).toMatchObject({ logoFile: LOGO, savedLogoUrl: null })
  })
})
