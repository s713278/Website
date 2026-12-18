import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateMeasurementCatalog } from '@/modules/vendor/lib/measurement-catalog-cache'
import { invalidateOnboardingResources } from '@/modules/vendor/lib/onboarding-resource-cache'
import { invalidateVendorContext, loadVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import { vendorOnboardingService as setup } from '@/shared/api'
import { resetDemoState } from '@/shared/api/fixtures/demo-state'
import { DEMO_PLATFORM_VENDORS } from '@/shared/api/fixtures/platform-vendors'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { selectStoreIsApproved, selectStoreIsSubmitted } from '@/modules/vendor/store/onboarding-store'
import { managedSetupSection } from './managed-setup-sections'
import { createManagedSetupSession } from './managed-setup-session'

vi.mock('@/shared/api/mode', () => ({ isLiveApi: () => false }))
vi.mock('@/shared/api/services/demo-delay', () => ({ demoDelay: () => Promise.resolve() }))

const STORE = String(DEMO_PLATFORM_VENDORS.find((vendor) => vendor.approval_status === 'APPROVED' && vendor.status === 'ACTIVE')!.vendor_id)
const CATEGORIES = managedSetupSection('categories')
const PRODUCTS = managedSetupSection('products')
const SIZES = managedSetupSection('sizes')

function signIn(id = 'admin-1') {
  useAuthStore.getState().applySession({
    token: 'admin-token',
    refreshToken: null,
    user: { id, name: 'Admin', email: 'admin@example.test', role: 'admin', roles: ['vendor', 'admin'], vendors: [{ vendorId: 'own' }], vendorId: 'own' },
  })
}

const refreshContext = () => {
  invalidateVendorContext(STORE)
  return loadVendorContext(STORE, (id) => setup.getVendorContext(id), { rememberHeaderHint: false })
}

async function begin() {
  const session = createManagedSetupSession(STORE, refreshContext)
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
