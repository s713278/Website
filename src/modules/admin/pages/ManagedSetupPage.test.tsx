// @vitest-environment jsdom

import { Fragment, StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type Location, type NavigateFunction } from 'react-router-dom'
import { ManagedStoreShell } from '@/modules/admin/components/ManagedStoreShell'
import { resetFirstPageReadsForTests } from '@/modules/vendor/hooks/use-onboarding-catalog'
import { invalidateMeasurementCatalog } from '@/modules/vendor/lib/measurement-catalog-cache'
import { ONBOARDING_DRAFT_STORAGE_KEY } from '@/modules/vendor/lib/onboarding-draft-keys'
import { invalidateOnboardingResources } from '@/modules/vendor/lib/onboarding-resource-cache'
import { ACCOUNT_WRITE_SIGNAL_KEY } from '@/modules/vendor/lib/page-away'
import { invalidateVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import { VendorProductsPage } from '@/modules/vendor/pages/VendorProductsPage'
import { VendorSettingsPage } from '@/modules/vendor/pages/VendorSettingsPage'
import { clearVendorHeaderHint, readVendorHeaderHint } from '@/modules/vendor/store/vendor-header-hint-store'
import { ApiError, configureApiClient, isApiEnabled, vendorImagesService, vendorOnboardingService as setup } from '@/shared/api'
import { resetDemoState } from '@/shared/api/fixtures/demo-state'
import { DEMO_PLATFORM_VENDORS } from '@/shared/api/fixtures/platform-vendors'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { ManagedSetupPage } from './ManagedSetupPage'

vi.mock('@/shared/api/services/demo-delay', () => ({ demoDelay: () => Promise.resolve() }))

/** The first demo store answering to a vendor status and approval, and the next one. */
function demoStores(status: string, approval: string): string[] {
  return DEMO_PLATFORM_VENDORS
    .filter((vendor) => vendor.status === status && vendor.approval_status === approval)
    .map((vendor) => String(vendor.vendor_id))
}
const [OPEN, OTHER_OPEN] = demoStores('ACTIVE', 'APPROVED')
const [UNDER_REVIEW] = demoStores('ACTIVE', 'PENDING')
const [SETTING_UP] = demoStores('INACTIVE', 'PENDING')

function signIn() {
  useAuthStore.getState().applySession({
    token: 'admin-token',
    refreshToken: null,
    user: {
      id: 'admin-1', name: 'Platform Admin', email: 'admin@example.test', role: 'admin', roles: ['admin'], vendors: [],
    },
  })
}

const here: { location?: Location; navigate?: NavigateFunction } = {}
function Probe() {
  here.location = useLocation()
  here.navigate = useNavigate()
  return null
}

function open(vendorId: string, search = '', state?: unknown, strict = false) {
  const Mode = strict ? StrictMode : Fragment
  render(
    <Mode><MemoryRouter initialEntries={[{ pathname: `/admin/stores/${vendorId}/setup`, search, state }]}>
      <Probe />
      <Routes>
        <Route path="/admin/stores/:vendorId" element={<ManagedStoreShell />}>
          <Route path="setup" element={<ManagedSetupPage />} />
          <Route path="products" element={<VendorProductsPage />} />
          <Route path="settings" element={<VendorSettingsPage />} />
          <Route path="*" element={<p>Another managed page</p>} />
        </Route>
        <Route path="*" element={<p>Outside the store</p>} />
      </Routes>
    </MemoryRouter></Mode>,
  )
}

/** Moves to another store's setup without leaving the managed shell, as browser history can. */
const moveTo = (vendorId: string) => act(async () => here.navigate!(`/admin/stores/${vendorId}/setup`))

/** Opens another section as browser Back and Forward do, which nothing guards. */
const browseTo = (section: string) => act(async () => here.navigate!(`?section=${section}`))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const sections = () => within(screen.getByRole('navigation', { name: 'Store setup sections' }))
const rail = () => within(screen.getByRole('complementary', { name: 'Admin navigation' }))
const goTo = (name: RegExp) => fireEvent.click(sections().getByRole('link', { name }))
// jsdom's first computed styles cost a role query over the shell about half a second, more under
// load. So wait on text or labels, which need none, and only then query by role, outside the wait.
async function card(name: RegExp | string) {
  await screen.findAllByText(typeof name === 'string' ? name : name.source.slice(1))
  return screen.getByRole('button', { name })
}
const saveButton = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name: `Save ${name}` })
async function save(name: string) {
  const button = saveButton(name)
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.click(button)
}
const size = (name: RegExp) => within(screen.getByRole('group', { name }))
async function loadedSize(name: RegExp | string) {
  await screen.findAllByLabelText('Quantity')
  return within(screen.getByRole('group', { name }))
}
const type = (label: string, value: string, scope: ReturnType<typeof within>) =>
  fireEvent.change(scope.getByLabelText(label), { target: { value } })

let storageWrites: string[]

beforeEach(() => {
  vi.stubEnv('VITE_USE_API', 'false')
  configureApiClient({ useApi: false })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  Element.prototype.scrollIntoView = vi.fn()
  resetDemoState()
  invalidateVendorContext()
  invalidateOnboardingResources()
  invalidateMeasurementCatalog()
  resetFirstPageReadsForTests()
  clearVendorHeaderHint()
  signIn()
  vi.spyOn(vendorImagesService, 'getProductImage').mockResolvedValue(null)
  storageWrites = []
  const setItem = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    storageWrites.push(key)
    setItem.call(this, key, value)
  })
})

afterEach(() => {
  cleanup()
  // Managed Setup is no vendor's browser draft, and no vendor's header.
  expect(storageWrites).not.toContain(ONBOARDING_DRAFT_STORAGE_KEY)
  for (const vendorId of [OPEN, OTHER_OPEN, UNDER_REVIEW, SETTING_UP]) expect(readVendorHeaderHint(vendorId)).toBeNull()
  useAuthStore.getState().clearSession()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  configureApiClient({ useApi: isApiEnabled() })
})

describe('Managed Setup sections', () => {
  it('opens Categories with the store\'s saved categories, leaving the browser draft unread', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    open(OPEN)

    expect((await card('Pickles')).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('heading', { level: 1, name: 'Store setup' })).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Managed store' })).toBeTruthy()
    expect(sections().getByRole('link', { name: 'Categories' }).getAttribute('aria-current')).toBe('page')
    expect(sections().getAllByRole('link').map((link) => link.textContent))
      .toEqual(['Categories', 'Products', 'Sizes', 'Delivery', 'Payments', 'Store details'])
    expect(screen.queryByText('Back to Products')).toBeNull()
    expect(saveButton('categories').disabled).toBe(true)
    expect(getItem.mock.calls.map(([key]) => key)).not.toContain(ONBOARDING_DRAFT_STORAGE_KEY)
  })

  it.each([
    ['?section=products', 'Products'],
    ['?section=sizes', 'Sizes'],
    ['?section=delivery', 'Delivery'],
    ['?section=payments', 'Payments'],
    ['?section=store-details', 'Store details'],
    ['?section=unknown', 'Categories'],
    ['', 'Categories'],
  ])('opens the section %s names, or Categories', async (search, heading) => {
    open(OPEN, search)
    await screen.findByText(/Editing this store/)
    expect(screen.getByRole('heading', { level: 2, name: heading })).toBeTruthy()
    expect(sections().getByRole('link', { current: 'page' }).textContent).toBe(heading)
    expect(rail().getByRole('link', { current: 'page' }).textContent).toBe('Store setup')
  })

  it.each([
    ['an open store', OPEN, 'Store details'],
    ['a store under review', UNDER_REVIEW, 'Delivery'],
    ['a store setting up', SETTING_UP, 'Delivery'],
  ])('opens from Settings of %s', async (_name, vendorId, heading) => {
    open(vendorId)
    await card('Dairy')
    fireEvent.click(rail().getByRole('link', { name: 'Settings' }))
    // The loading panel's own copy of the button goes once the details land.
    await screen.findByText('What you sell')
    fireEvent.click(screen.getByRole('link', { name: 'Edit store setup' }))
    expect(await screen.findByRole('heading', { level: 2, name: heading })).toBeTruthy()
    expect(here.location!.pathname).toBe(`/admin/stores/${vendorId}/setup`)
  })

  it('keeps the open section in the address and unsaved picks across a switch, saving none of them', async () => {
    const saveCategories = vi.spyOn(setup, 'saveCategories')
    const assignProducts = vi.spyOn(setup, 'assignProducts')
    open(OPEN)
    fireEvent.click(await card('Dairy'))

    await browseTo('products')
    expect(here.location!.search).toBe('?section=products')
    // Only saved categories take products.
    expect(here.location!.pathname).toBe(`/admin/stores/${OPEN}/setup`)
    fireEvent.click(await card(/^Amla Pickle/))
    expect(screen.queryByText('Dairy')).toBeNull()
    await save('products')
    expect(await screen.findByText('Products saved.')).toBeTruthy()
    expect(assignProducts).toHaveBeenCalledTimes(1)
    expect(saveCategories).not.toHaveBeenCalled()

    expect(sections().getByRole('link', { name: 'Categories, unsaved changes' })).toBeTruthy()
    await browseTo('categories')
    expect((await card(/^Dairy/)).getAttribute('aria-pressed')).toBe('true')
    expect(saveButton('categories').disabled).toBe(false)
  })

  it('starts clean when the address moves to another store', async () => {
    open(OPEN)
    fireEvent.click(await card('Dairy'))
    await moveTo(OTHER_OPEN)

    expect((await card('Spices & Masalas')).getAttribute('aria-pressed')).toBe('true')
    expect((await card('Dairy')).getAttribute('aria-pressed')).toBe('false')
    expect(saveButton('categories').disabled).toBe(true)
  })
})

describe('Managed Setup saving', () => {
  it('authors a category, a product and its size, each saved in place, and shows them on Products', async () => {
    const readContext = vi.spyOn(setup, 'getVendorContext')
    open(SETTING_UP)
    // A store with no business type is asked for none.
    fireEvent.change(await screen.findByLabelText(/Create your own category/), { target: { value: 'Bakery' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Category' }))
    await save('categories')
    expect(await screen.findByText('Categories saved.')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Categories' })).toBeTruthy()
    expect(storageWrites).toContain(ACCOUNT_WRITE_SIGNAL_KEY)
    // The shell's account, and with it plan usage, is read again.
    await waitFor(() => expect(readContext).toHaveBeenCalledTimes(2))

    goTo(/^Products/)
    fireEvent.change(await screen.findByLabelText(/Can’t find it/), { target: { value: 'Milk Bread' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Product' }))
    await save('products')
    expect(await screen.findByText('Products saved.')).toBeTruthy()

    goTo(/^Sizes/)
    const row = await loadedSize('Milk Bread, Size 1 size')
    // The starter row is not an edit.
    expect(saveButton('sizes').disabled).toBe(true)
    expect(sections().getByRole('link', { name: 'Sizes' })).toBeTruthy()
    type('Quantity', '400', row)
    type('MRP (₹)', '60', row)
    type('Discounted price (₹)', '55', row)
    await save('sizes')
    expect(await screen.findByText('Sizes saved.')).toBeTruthy()

    fireEvent.click(rail().getByRole('link', { name: 'Products' }))
    expect(await screen.findByText('Milk Bread')).toBeTruthy()
    expect(screen.getByText('From ₹55')).toBeTruthy()
    expect(here.location!.pathname).toBe(`/admin/stores/${SETTING_UP}/products`)
  })

  it('never offers to remove a saved category or product', async () => {
    open(OPEN)
    fireEvent.click(await card('Pickles'))
    expect(await screen.findByText('Pickles is saved and can’t be removed here.')).toBeTruthy()
    goTo(/^Products/)
    fireEvent.click(await card(/^Mango Pickle/))
    expect(await screen.findByText('Mango Pickle is saved and can’t be removed here.')).toBeTruthy()
    expect((await card(/^Mango Pickle/)).getAttribute('aria-pressed')).toBe('true')
  })

  it('holds the store to its plan limits', async () => {
    const context = await setup.getVendorContext(OPEN)
    vi.spyOn(setup, 'getVendorContext').mockResolvedValue({
      ...context,
      subscription: { ...context.subscription, limits: { ...context.subscription.limits, maxCategories: 1, maxProducts: 3, maxSkus: 4 } },
    })
    open(OPEN)
    const dairy = await card('Dairy')
    expect(dairy.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(dairy)
    expect(saveButton('categories').disabled).toBe(true)

    goTo(/^Products/)
    expect(await screen.findByText(/This store has reached its plan’s limit of 3 products/)).toBeTruthy()
    expect((await card(/^Amla Pickle/)).getAttribute('aria-disabled')).toBe('true')

    goTo(/^Sizes/)
    expect(await screen.findByText(/4 of 4 sizes used/)).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add another size to Mango Pickle' }).disabled).toBe(true)
  })

  it('keeps Sizes read-only under review, while Categories still saves', async () => {
    const createSkus = vi.spyOn(setup, 'createSkus')
    open(UNDER_REVIEW, '?section=sizes')
    expect(await screen.findByText(/read-only while this store is under review/)).toBeTruthy()
    await screen.findAllByText('+ Size')
    const add = screen.getAllByRole<HTMLButtonElement>('button', { name: /Add another size/ })[0]
    expect(add.matches(':disabled')).toBe(true)
    expect(screen.queryByRole('button', { name: 'Save sizes' })).toBeNull()
    expect(screen.queryByLabelText('Quantity')).toBeNull()

    goTo(/^Categories/)
    fireEvent.click(await card('Pickles'))
    await save('categories')
    expect(await screen.findByText('Categories saved.')).toBeTruthy()
    expect(createSkus).not.toHaveBeenCalled()
  })

  it('refuses a size save once the store turns out to be under review', async () => {
    const context = await setup.getVendorContext(OPEN)
    open(OPEN, '?section=sizes')
    type('MRP (₹)', '99', await loadedSize(/Mango Pickle, 250 gr/))

    // Another tab wrote to this store, so the account is read again before the save.
    const update = vi.spyOn(setup, 'updateSkuPrice')
    vi.spyOn(setup, 'getVendorContext').mockResolvedValue({ ...context, approvalStatus: 'PENDING' })
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: ACCOUNT_WRITE_SIGNAL_KEY, newValue: JSON.stringify({ vendorId: OPEN, at: 1 }),
      }))
    })
    await save('sizes')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save sizes' })).toBeNull())
    expect(update).not.toHaveBeenCalled()
  })

  it('needs one switched-on size per product, and can switch a saved-off size on again', async () => {
    const updateStatus = vi.spyOn(setup, 'updateSkuStatus')
    open(OPEN, '?section=sizes')
    const lemon = /Lemon Pickle, 250 gr/
    fireEvent.click((await loadedSize(lemon)).getByRole('switch'))
    await save('sizes')
    expect((await screen.findAllByText('Turn on at least one size for Lemon Pickle.')).length).toBeGreaterThan(0)
    expect(updateStatus).not.toHaveBeenCalled()
    fireEvent.click(size(lemon).getByRole('switch'))

    const mango = /Mango Pickle, 500 gr/
    fireEvent.click(size(mango).getByRole('switch'))
    await save('sizes')
    expect(await screen.findByText('Sizes saved.')).toBeTruthy()
    expect((await setup.getVendorSkus(OPEN)).map((sku) => sku.size)).toEqual(['250 gr', '250 gr', '250 gr'])

    goTo(/^Products/)
    await card(/^Mango Pickle/)
    goTo(/^Sizes/)
    expect((await loadedSize(mango)).getByRole('switch').getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText(/^4 of 25 sizes used/)).toBeTruthy()
    fireEvent.click(size(mango).getByRole('switch'))
    await save('sizes')
    await waitFor(async () => expect(await setup.getVendorSkus(OPEN)).toHaveLength(4))
  })

  it('edits, adds and removes sizes', async () => {
    open(OPEN, '?section=sizes')
    const row = await loadedSize(/Mango Pickle, 250 gr/)
    type('Discounted price (₹)', '50', row)
    fireEvent.click(size(/Mango Pickle, 500 gr/).getByRole('button', { name: 'Remove 500 gr' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add another size to Mango Pickle' }))
    const added = size(/Mango Pickle, Size 2 size/)
    type('Quantity', '2', added)
    type('Unit', 'kg', size(/Mango Pickle, 2 /))
    type('MRP (₹)', '500', size(/Mango Pickle, 2 kg/))
    type('Discounted price (₹)', '450', size(/Mango Pickle, 2 kg/))
    await save('sizes')
    expect(await screen.findByText('Sizes saved.')).toBeTruthy()

    const saved = (await setup.getVendorSkus(OPEN)).filter((sku) => sku.displayName === 'Mango Pickle')
    expect(saved.map((sku) => [sku.size, sku.salePrice])).toEqual([['250 gr', 50], ['2 kg', 450]])
    expect(saveButton('sizes').disabled).toBe(true)
  })
})

describe('Managed Setup failures', () => {
  it('shows a failed load with a retry, and keeps the administrator signed in', async () => {
    vi.spyOn(setup, 'getVendorCategories').mockRejectedValueOnce(new ApiError('Not allowed here.', 403, null, undefined, 'forbidden'))
    open(OPEN)
    await screen.findByText('Not allowed here.')
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Not allowed here.')
    expect(saveButton('categories').disabled).toBe(true)
    expect(useAuthStore.getState().user?.role).toBe('admin')
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await card('Pickles')).toBeTruthy()
  })

  it('shows the inline store error for a store that does not exist', async () => {
    open('123456')
    await screen.findByText('Store not found')
    const alert = screen.getByRole('alert')
    expect(within(alert).getByRole('link', { name: 'Back to all stores' })).toBeTruthy()
    expect(useAuthStore.getState().user?.role).toBe('admin')
  })

  it('keeps an authored category after its assignment fails, and creates it once', async () => {
    const create = vi.spyOn(setup, 'createCategory')
    const assign = vi.spyOn(setup, 'saveCategories').mockRejectedValueOnce(new Error('The server is busy.'))
    open(OPEN)
    fireEvent.change(await screen.findByLabelText(/Create your own category/), { target: { value: 'Bakery' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Category' }))
    await save('categories')
    expect((await screen.findAllByText('The server is busy.')).length).toBeGreaterThan(0)
    expect((await card(/^Bakery/)).getAttribute('aria-pressed')).toBe('true')

    await save('categories')
    expect(await screen.findByText('Categories saved.')).toBeTruthy()
    expect(create).toHaveBeenCalledTimes(1)
    expect(assign).toHaveBeenCalledTimes(2)
    expect((await setup.getVendorCategories(OPEN)).map((item) => item.name)).toEqual(['Pickles', 'Bakery'])
  })

  it('ignores a section read that lands after the administrator moved to another store', async () => {
    const late = deferred<Awaited<ReturnType<typeof setup.getVendorCategories>>>()
    const read = vi.spyOn(setup, 'getVendorCategories').mockReturnValueOnce(late.promise)
    open(OPEN)
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    await moveTo(OTHER_OPEN)
    expect((await card('Spices & Masalas')).getAttribute('aria-pressed')).toBe('true')
    await act(async () => late.resolve([{ platformCategoryId: 3, name: 'Dairy', imageUrl: null } as never]))
    expect((await card('Dairy')).getAttribute('aria-pressed')).toBe('false')
  })

  it('lets a save that finishes after a move to another store neither block nor mark that store', async () => {
    const late = deferred<void>()
    vi.spyOn(setup, 'saveCategories').mockReturnValueOnce(late.promise)
    open(OPEN)
    fireEvent.click(await card('Dairy'))
    await save('categories')

    const other = await setup.getVendorContext(OTHER_OPEN)
    const context = deferred<typeof other>()
    vi.spyOn(setup, 'getVendorContext').mockReturnValue(context.promise)
    await moveTo(OTHER_OPEN)
    await act(async () => late.resolve())
    await act(async () => context.resolve(other))

    expect((await card('Spices & Masalas')).getAttribute('aria-pressed')).toBe('true')
    expect((await card('Dairy')).getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByText('Categories saved.')).toBeNull()
  })

  it('says which section failed when the administrator has moved to another one', async () => {
    const late = deferred<void>()
    vi.spyOn(setup, 'saveCategories').mockReturnValueOnce(late.promise)
    open(OPEN)
    fireEvent.click(await card('Dairy'))
    await save('categories')
    await browseTo('products')
    await card(/^Mango Pickle/)
    await act(async () => late.reject(new Error('The server is busy.')))
    expect(await screen.findByText('Categories not saved. The server is busy.')).toBeTruthy()
    expect(sections().getByRole('link', { name: 'Categories, unsaved changes' })).toBeTruthy()
  })
})

const asked = () => screen.queryByText('Leave without saving?') !== null
const stay = () => fireEvent.click(screen.getByText('Keep editing'))
const leave = () => fireEvent.click(screen.getByText('Discard and leave'))
/** Whether the browser would warn before the tab reloads or closes. */
const warnsOnUnload = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

/** As another tab saving to the open store does. */
const otherTabWrote = () => act(() => {
  window.dispatchEvent(new StorageEvent('storage', {
    key: ACCOUNT_WRITE_SIGNAL_KEY, newValue: JSON.stringify({ vendorId: OPEN, at: 1 }),
  }))
})

describe('Managed Setup Delivery and Payments', () => {
  const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
  const enter = (label: string, value: string) => fireEvent.change(field(label), { target: { value } })
  const choose = (title: string) => fireEvent.click(screen.getByText(title))
  const deliveryLoaded = () => screen.findByLabelText('Delivery charge (₹)')
  const paymentsLoaded = () => screen.findByText('Cash on Delivery')
  const toggle = (type: string) => fireEvent.click(within(screen.getByText(type).closest('section')!).getByRole('checkbox'))
  const NOTE = 'This store has no delivery settings saved yet, so saving payments also saves the default ones.'

  it('edits every part of Delivery, saved in place with the store\'s saved payments', async () => {
    const before = (await setup.getCheckoutOptions(OPEN))!
    const readContext = vi.spyOn(setup, 'getVendorContext')
    open(OPEN, '?section=delivery')
    await deliveryLoaded()
    expect(saveButton('delivery').disabled).toBe(true)
    choose('Home delivery')
    choose('Predefined days')
    fireEvent.click(screen.getByRole('button', { name: 'Mon' }))
    choose('Flat charge')
    enter('Delivery charge (₹)', '25')
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove delivery slot' })[0])
    enter('Consent title (optional)', 'Please note')
    enter('Consent message (optional)', 'Fresh items cannot be returned.')
    const reads = readContext.mock.calls.length
    await save('delivery')

    expect(await screen.findByText('Delivery saved.')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Delivery' })).toBeTruthy()
    expect(saveButton('delivery').disabled).toBe(true)
    expect(storageWrites).toContain(ACCOUNT_WRITE_SIGNAL_KEY)
    await waitFor(() => expect(readContext.mock.calls.length).toBeGreaterThan(reads))
    const after = (await setup.getCheckoutOptions(OPEN))!
    expect(after).toMatchObject({
      fulfillmentType: 'HOME_DELIVERY',
      schedulingStrategy: 'PREDEFINED_DAYS',
      shippingConfig: { deliveryCharge: 25, freeDeliveryThreshold: 0 },
      slots: [{ startTime: '16:00', endTime: '19:00' }],
      consentTitle: 'Please note',
      consentText: 'Fresh items cannot be returned.',
    })
    expect(after.payments).toEqual(before.payments)
  })

  it('changes the default method and UPI details, with the store\'s saved delivery', async () => {
    const before = (await setup.getCheckoutOptions(OPEN))!
    open(OPEN, '?section=payments')
    await paymentsLoaded()
    expect(screen.queryByText(/prototype|this tab/)).toBeNull()
    expect(screen.queryByText(NOTE)).toBeNull()
    enter('UPI ID', 'new@bank')
    enter('Account holder name', 'New Holder')
    fireEvent.click(screen.getAllByLabelText('Default')[1])
    await save('payments')
    expect(await screen.findByText('Payments saved.')).toBeTruthy()

    const { payments, ...delivery } = (await setup.getCheckoutOptions(OPEN))!
    expect(payments).toMatchObject([
      { type: 'PRE_PAID', isDefault: false, details: { upi_account: 'new@bank', account_holder_name: 'New Holder' } },
      { type: 'CASH_ON_DELIVERY', isDefault: true },
    ])
    expect({ ...delivery, payments: before.payments }).toEqual(before)
  })

  describe('with a saved bank transfer, which setup does not offer', () => {
    const BANK = { account_holder_name: 'Ravi', account_number: '000111222', ifsc_code: 'TEST0000001', bank_name: 'Test Bank' }
    const note = () => screen.queryByText(/^This store’s bank transfer/)?.textContent
    /** Saves bank transfer as the store's default method, with cash on delivery beside it when `cash`. */
    async function openPayments(cash: boolean) {
      const { schedulingConfig: _config, shippingConfig: _shipping, payments: _payments, ...saved } = (await setup.getCheckoutOptions(OPEN))!
      await setup.saveCheckoutOptions(OPEN, {
        ...saved, fulfillmentType: 'BOTH', schedulingStrategy: 'FIXED_WINDOW', fixedWindow: { minDeliveryDays: 1, maxDeliveryDays: 2 },
        customerSelectDate: { minAdvanceBookingDays: 1, maxAdvanceBookingDays: 14, cutoffTime: '18:00' },
        predefinedDays: { days: [], maxOrdersPerDay: 25 },
        instant: { minPrepTimeMinutes: 30, maxPrepTimeMinutes: 60, operatingUntil: '22:00', orderCutoffTime: '21:00' },
        shippingStrategy: 'FLAT', shipping: { charge: 40, freeDeliveryThreshold: 0 },
      }, {
        options: [{ type: 'ONLINE', enabled: true, isDefault: true }, { type: 'CASH_ON_DELIVERY', enabled: cash, isDefault: false }],
        details: {
          upiId: '', upiAccountHolderName: '', bankAccountHolderName: BANK.account_holder_name,
          bankAccountNumber: BANK.account_number, bankIfscCode: BANK.ifsc_code, bankName: BANK.bank_name,
        },
      })
      open(OPEN, '?section=payments')
      await paymentsLoaded()
    }
    const methods = async () => (await setup.getCheckoutOptions(OPEN))!.payments.map(({ type, isDefault }) => [type, isDefault])

    it('says it is kept, offering no control for it and showing none of its details', async () => {
      await openPayments(true)
      expect(note()).toBe('This store’s bank transfer is kept as its default and can’t be changed here.')
      expect(within(screen.getByRole('main')).getAllByRole('checkbox')).toHaveLength(2)
      for (const detail of Object.values(BANK)) expect(screen.getByRole('main').textContent).not.toContain(detail)
      expect(saveButton('payments').disabled).toBe(true)
      expect(warnsOnUnload()).toBe(false)
    })

    it('stays the default when a method is switched on, until that one is made the default', async () => {
      await openPayments(false)
      toggle('Cash on Delivery')
      await save('payments')
      expect(await screen.findByText('Payments saved.')).toBeTruthy()
      expect(await methods()).toEqual([['CASH_ON_DELIVERY', false], ['ONLINE', true]])

      fireEvent.click(screen.getAllByLabelText('Default')[1])
      expect(note()).toBe('This store’s bank transfer is kept and can’t be changed here.')
      await save('payments')
      await waitFor(async () => expect(await methods()).toEqual([['CASH_ON_DELIVERY', true], ['ONLINE', false]]))
    })

    it('lets every other method be switched off, taking the default back', async () => {
      await openPayments(true)
      fireEvent.click(screen.getAllByLabelText('Default')[1])
      toggle('Cash on Delivery')
      expect(note()).toContain('as its default')
      await save('payments')
      expect(await screen.findByText('Payments saved.')).toBeTruthy()
      expect(await methods()).toEqual([['ONLINE', true]])
    })
  })

  it('offers the defaults of a store with no checkout for saving, without counting them as unsaved', async () => {
    open(SETTING_UP, '?section=delivery')
    await deliveryLoaded()
    expect(saveButton('delivery').disabled).toBe(false)
    expect(sections().getByRole('link', { name: 'Delivery' })).toBeTruthy()
    expect(warnsOnUnload()).toBe(false)
    goTo(/^Payments/)
    expect(asked()).toBe(false)
    await paymentsLoaded()

    goTo(/^Delivery/)
    await deliveryLoaded()
    enter('Delivery charge (₹)', '45')
    expect(warnsOnUnload()).toBe(true)
    enter('Delivery charge (₹)', '30')
    expect(warnsOnUnload()).toBe(false)
    await save('delivery')
    expect(await screen.findByText('Delivery saved.')).toBeTruthy()
    expect(saveButton('delivery').disabled).toBe(true)
    expect(await setup.getCheckoutOptions(SETTING_UP)).toMatchObject({ shippingConfig: { deliveryCharge: 30 }, payments: [] })
  })

  it('saves Payments first on a store with no checkout, saying the default delivery goes with it', async () => {
    open(SETTING_UP, '?section=payments')
    await paymentsLoaded()
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(saveButton('payments').disabled).toBe(true)
    toggle('Cash on Delivery')
    await save('payments')
    expect(await screen.findByText('Payments saved.')).toBeTruthy()
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(await setup.getCheckoutOptions(SETTING_UP)).toMatchObject({
      fulfillmentType: 'HOME_DELIVERY', shippingConfig: { deliveryCharge: 30 }, payments: [{ type: 'CASH_ON_DELIVERY', isDefault: true }],
    })

    goTo(/^Delivery/)
    expect(asked()).toBe(false)
    await deliveryLoaded()
    expect(saveButton('delivery').disabled).toBe(true)
  })

  it.each([
    ['delivery', /^Delivery settings are read-only while this store is under review/, 'Delivery charge (₹)'],
    ['payments', /^Payment methods are read-only while this store is under review/, 'UPI ID'],
  ])('shows %s read-only under review', async (id, notice, label) => {
    const write = vi.spyOn(setup, 'saveCheckoutOptions')
    open(UNDER_REVIEW, `?section=${id}`)
    expect((await screen.findByLabelText(label)).matches(':disabled')).toBe(true)
    expect(screen.getByText(notice)).toBeTruthy()
    expect(screen.queryByRole('button', { name: `Save ${id}` })).toBeNull()
    expect(write).not.toHaveBeenCalled()
  })

  it('marks a Delivery problem on its field, focuses it and saves nothing', async () => {
    const write = vi.spyOn(setup, 'saveCheckoutOptions')
    open(OPEN, '?section=delivery')
    await deliveryLoaded()
    choose('Predefined days')
    enter('Consent message (optional)', '')
    await save('delivery')
    // Once, beside the field: no toast repeats it.
    expect((await screen.findAllByText('Choose at least one delivery day.'))).toHaveLength(1)
    await waitFor(() => expect(document.activeElement?.id).toBe('predefined-days'))
    expect(screen.getByText('Add both a consent title and consent message, or leave both blank.')).toBeTruthy()
    expect(write).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Mon' }))
    expect(screen.queryByText('Choose at least one delivery day.')).toBeNull()
  })

  it('marks a Payments problem on its field and focuses it', async () => {
    const write = vi.spyOn(setup, 'saveCheckoutOptions')
    open(OPEN, '?section=payments')
    await paymentsLoaded()
    enter('UPI ID', 'not a upi id')
    await save('payments')
    expect(await screen.findByText('Enter the UPI ID in the form name@bank.')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(field('UPI ID')))

    toggle('UPI')
    toggle('Cash on Delivery')
    await save('payments')
    expect(await screen.findByText('Choose at least one payment method.')).toBeTruthy()
    expect(write).not.toHaveBeenCalled()
  })

  it('asks before typed payment details are dropped, then puts the saved ones back', async () => {
    open(OPEN, '?section=payments')
    await paymentsLoaded()
    const saved = field('UPI ID').value
    enter('UPI ID', 'typed@bank')
    expect(sections().getByRole('link', { name: 'Payments, unsaved changes' })).toBeTruthy()
    expect(warnsOnUnload()).toBe(true)

    goTo(/^Delivery/)
    expect(asked()).toBe(true)
    stay()
    await waitFor(() => expect(asked()).toBe(false))
    expect(field('UPI ID').value).toBe('typed@bank')
    goTo(/^Delivery/)
    leave()
    await deliveryLoaded()
    expect(warnsOnUnload()).toBe(false)
    goTo(/^Payments/)
    await paymentsLoaded()
    expect(field('UPI ID').value).toBe(saved)
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('typed@bank')
  })

  it('saves Payments with the delivery another tab has saved since', async () => {
    open(OPEN, '?section=payments')
    await paymentsLoaded()
    const upiId = field('UPI ID').value
    enter('UPI ID', 'typed@bank')
    await setup.saveCheckoutOptions(OPEN, {
      fulfillmentType: 'STORE_PICKUP', schedulingStrategy: 'FIXED_WINDOW', fixedWindow: { minDeliveryDays: 2, maxDeliveryDays: 4 },
      customerSelectDate: { minAdvanceBookingDays: 1, maxAdvanceBookingDays: 14, cutoffTime: '18:00' },
      predefinedDays: { days: [], maxOrdersPerDay: 25 },
      instant: { minPrepTimeMinutes: 30, maxPrepTimeMinutes: 60, operatingUntil: '22:00', orderCutoffTime: '21:00' },
      shippingStrategy: 'FLAT', shipping: { charge: 99, freeDeliveryThreshold: 0 }, slots: [], consentTitle: '', consentText: '',
    }, {
      options: [{ type: 'PRE_PAID', enabled: true, isDefault: true }],
      details: { upiId, upiAccountHolderName: field('Account holder name').value, bankAccountHolderName: '', bankAccountNumber: '', bankIfscCode: '', bankName: '' },
    })
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: ACCOUNT_WRITE_SIGNAL_KEY, newValue: JSON.stringify({ vendorId: OPEN, at: 1 }),
      }))
    })
    await save('payments')
    expect(await screen.findByText('Payments saved.')).toBeTruthy()
    expect(await setup.getCheckoutOptions(OPEN)).toMatchObject({
      fulfillmentType: 'STORE_PICKUP', shippingConfig: { deliveryCharge: 99 }, payments: [{ type: 'PRE_PAID', details: { upi_account: 'typed@bank' } }],
    })
  })

  it('shows a failed checkout read with a retry, and a failed save with the edit kept', async () => {
    vi.spyOn(setup, 'getCheckoutOptions').mockRejectedValueOnce(new ApiError('Checkout is unavailable.', 503, null, undefined, 'server'))
    open(OPEN, '?section=delivery')
    await screen.findByText('Checkout is unavailable.')
    expect(saveButton('delivery').disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await deliveryLoaded()

    vi.spyOn(setup, 'saveCheckoutOptions').mockRejectedValueOnce(new Error('The server is busy.'))
    enter('Delivery charge (₹)', '65')
    await save('delivery')
    expect((await screen.findAllByText('The server is busy.')).length).toBeGreaterThan(0)
    expect(field('Delivery charge (₹)').value).toBe('65')
    await save('delivery')
    expect(await screen.findByText('Delivery saved.')).toBeTruthy()
    expect(await setup.getCheckoutOptions(OPEN)).toMatchObject({ shippingConfig: { deliveryCharge: 65 } })
  })

  it('starts from the other store\'s own checkout after a move between stores', async () => {
    open(OPEN, '?section=payments')
    await paymentsLoaded()
    const first = field('UPI ID').value
    enter('UPI ID', 'typed@bank')
    await act(async () => here.navigate!(`/admin/stores/${OTHER_OPEN}/setup?section=payments`))
    await waitFor(() => expect(field('UPI ID').value).toMatch(/@upi$/))
    expect(field('UPI ID').value).not.toBe(first)
    expect(saveButton('payments').disabled).toBe(true)
  })
})

describe('Managed Setup Store details', () => {
  const REJECTED = demoStores('ACTIVE', 'REJECTED')[0]
  const SUSPENDED = demoStores('SUSPENDED', 'REJECTED')[0]
  const LOGO = new File(['logo'], 'logo.png', { type: 'image/png' })
  const BANNER = new File(['banner'], 'banner.png', { type: 'image/png' })
  const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
  const enter = (label: string, value: string) => fireEvent.change(field(label), { target: { value } })
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const loaded = () => screen.findByLabelText('Store name')
  const choose = (kind: 'logo' | 'banner', file: File) =>
    fireEvent.change(screen.getByLabelText(`Choose ${kind} image`, { selector: 'input' }), { target: { files: [file] } })
  const pick = (label: string) => fireEvent.click(screen.getByText(label).closest('button')!)
  let revoked: string[]

  beforeEach(() => {
    let urls = 0
    revoked = []
    // jsdom has no object URLs.
    URL.createObjectURL = vi.fn((file: Blob) => `blob:${(file as File).name}-${++urls}`)
    URL.revokeObjectURL = vi.fn((url: string) => { revoked.push(url) })
  })

  it('opens on the saved values in the administrator\'s words, with nothing to save', async () => {
    open(OPEN, '?section=store-details')
    await loaded()
    expect(field('Store name').value).toBe('Sample Pickle House')
    expect(saveButton('store details').disabled).toBe(true)
    expect(screen.queryByText(/preview only|your (whole )?(logo|banner|store)/i)).toBeNull()
    expect(screen.queryByLabelText('Storefront preview')).toBeNull()
  })

  it('edits the name and contact details, saved with the storefront write alone', async () => {
    const typeSave = vi.spyOn(setup, 'saveBusinessType')
    open(OPEN, '?section=store-details')
    await loaded()
    enter('Store name', 'Renamed Pickles')
    enter('Tagline (optional)', 'Fresh daily')
    enter('Business location', 'Hyderabad')
    enter('Order WhatsApp', '9123456780')
    enter('Support WhatsApp (optional)', '9123456781')
    enter('Instagram (optional)', 'renamed_pickles')
    await save('store details')

    expect(await screen.findByText('Store details saved.')).toBeTruthy()
    expect(saveButton('store details').disabled).toBe(true)
    expect(warnsOnUnload()).toBe(false)
    expect(typeSave).not.toHaveBeenCalled()
    expect(storageWrites).toContain(ACCOUNT_WRITE_SIGNAL_KEY)
    const after = await setup.getStorefrontSettings(OPEN)
    expect(after).toMatchObject({
      storeName: 'Renamed Pickles', tagline: 'Fresh daily', businessLocation: 'Hyderabad',
      orderWhatsapp: '+919123456780', supportWhatsapp: '+919123456781',
    })
    expect(after.instagram).toContain('renamed_pickles')
  })

  it('edits the look', async () => {
    const before = await setup.getStorefrontSettings(OPEN)
    open(OPEN, '?section=store-details')
    await loaded()
    pick('Minimal')
    pick('Lora')
    enter('Primary', '#123456')
    press('square')
    press('flat')
    await save('store details')
    expect(await screen.findByText('Store details saved.')).toBeTruthy()
    const { theme } = await setup.getStorefrontSettings(OPEN)
    expect(theme).toMatchObject({ primaryColor: '#123456', fontFamily: 'Lora', buttonShape: 'SQUARE', cardStyle: 'FLAT' })
    expect(theme.backgroundColor).not.toBe(before.theme.backgroundColor)
  })

  it('edits the messages, badges and trust strip', async () => {
    open(OPEN, '?section=store-details')
    await loaded()
    enter('Welcome message (optional)', 'Hello')
    enter('Announcement bar (optional)', 'Closed on Monday')
    enter('Hero badge 1', 'Small batch')
    fireEvent.click(screen.getByLabelText(/Hygienic & safe/))
    await save('store details')
    expect(await screen.findByText('Store details saved.')).toBeTruthy()
    const after = await setup.getStorefrontSettings(OPEN)
    expect(after).toMatchObject({
      welcomeMessage: 'Hello', announcementBar: 'Closed on Monday', heroBadges: ['Small batch', 'Order direct'],
    })
    expect(after.trustStrip.map((badge) => badge.title)).toEqual(['Local business'])
  })

  it('shows a saved store name at once in the shell and on Settings', async () => {
    open(OPEN, '?section=store-details')
    await loaded()
    enter('Store name', 'Renamed Pickles')
    await save('store details')
    // The banner and the page's subtitle.
    await waitFor(() => expect(screen.getByText(/Editing this store/).textContent).toContain('Renamed Pickles'))
    expect(screen.getByRole('status', { name: 'Managed store' }).textContent).toContain('Renamed Pickles')
    expect(screen.queryByText('Sample Pickle House')).toBeNull()
    await act(async () => here.navigate!(`/admin/stores/${OPEN}/settings`))
    await screen.findByText('What you sell')
    expect(screen.getByText('Store name').closest('div')!.textContent).toContain('Renamed Pickles')
  })

  it('uploads a chosen logo and banner, which Store details then shows', async () => {
    const write = vi.spyOn(setup, 'saveStorefront')
    open(OPEN, '?section=store-details')
    await loaded()
    choose('logo', LOGO)
    choose('banner', BANNER)
    expect(screen.getByText('logo.png · Not saved yet')).toBeTruthy()
    expect(sections().getByRole('link', { name: 'Store details, unsaved changes' })).toBeTruthy()
    await save('store details')
    expect(await screen.findByText('Store details saved.')).toBeTruthy()
    expect(screen.getAllByText('Saved image')).toHaveLength(2)
    expect(write).toHaveBeenCalledTimes(1)

    const logo = await vendorImagesService.getImage(OPEN, 'logo')
    // Settings offers no second place to change them.
    await act(async () => here.navigate!(`/admin/stores/${OPEN}/settings`))
    await screen.findByText('What you sell')
    expect(screen.queryByText('Store branding')).toBeNull()
    await act(async () => here.navigate!(`/admin/stores/${OPEN}/setup?section=store-details`))
    await loaded()
    await waitFor(() => expect(screen.getAllByText('Saved image')).toHaveLength(2))
    expect([...document.querySelectorAll('img')].some((image) => image.getAttribute('src') === logo)).toBe(true)
    expect(revoked).not.toContain(logo)
  })

  it.each([
    [SETTING_UP, /Only the logo and banner can be changed while this store is setting up/],
    [UNDER_REVIEW, /Only the logo and banner can be changed while this store is under review/],
    [REJECTED, /Only the logo and banner can be changed because this store was not approved/],
    [SUSPENDED, /Only the logo and banner can be changed while this store is suspended/],
  ])('lets only the logo and banner of store %s be replaced, reading nothing else', async (vendorId, notice) => {
    const others = [
      vi.spyOn(setup, 'getVendorProfile'), vi.spyOn(setup, 'getStorefrontSettings'), vi.spyOn(setup, 'saveStorefront'),
    ]
    open(vendorId)
    await card('Dairy')
    goTo(/^Store details/)
    expect(await screen.findByText(notice)).toBeTruthy()
    expect(screen.queryByLabelText('Store name')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save store details' })).toBeNull()
    expect(saveButton('logo and banner').disabled).toBe(true)

    choose('logo', LOGO)
    expect(warnsOnUnload()).toBe(true)
    await save('logo and banner')
    expect(await screen.findByText('Logo and banner saved.')).toBeTruthy()
    expect(screen.getByText('Saved image')).toBeTruthy()
    expect(await vendorImagesService.getImage(vendorId, 'logo')).toMatch(/^blob:logo\.png/)
    expect(warnsOnUnload()).toBe(false)
    expect(saveButton('logo and banner').disabled).toBe(true)
    for (const call of others) expect(call).not.toHaveBeenCalled()
  })

  it('asks before an image chosen for a suspended store is dropped', async () => {
    open(SUSPENDED, '?section=store-details')
    await screen.findByText(/while this store is suspended/)
    await screen.findByRole('button', { name: 'Choose banner image' })
    choose('banner', BANNER)
    goTo(/^Delivery/)
    expect(asked()).toBe(true)
    leave()
    await waitFor(() => expect(revoked).toEqual(['blob:banner.png-1']))
    expect(warnsOnUnload()).toBe(false)
  })

  it('marks a refused image of a suspended store beside it, and saves it on a retry', async () => {
    vi.spyOn(vendorImagesService, 'uploadImage').mockRejectedValueOnce(new Error('Too busy.'))
    open(SUSPENDED, '?section=store-details')
    await screen.findByRole('button', { name: 'Choose banner image' })
    choose('banner', BANNER)
    await save('logo and banner')
    expect((await screen.findAllByText('Banner: Too busy.')).length).toBeGreaterThan(0)
    await save('logo and banner')
    expect(await screen.findByText('Logo and banner saved.')).toBeTruthy()
  })

  it('locks, and writes nothing, when the store turns out to have closed', async () => {
    const context = await setup.getVendorContext(OPEN)
    open(OPEN, '?section=store-details')
    await loaded()
    enter('Business location', 'Hyderabad')
    const write = vi.spyOn(setup, 'saveStorefront')
    const read = vi.spyOn(setup, 'getStorefrontSettings')
    vi.spyOn(setup, 'getVendorContext').mockResolvedValue({ ...context, approvalStatus: 'PENDING' })
    otherTabWrote()
    await save('store details')
    expect((await screen.findAllByText(/changed while this store is under review/)).length).toBeGreaterThan(0)
    await waitFor(() => expect(screen.queryByLabelText('Store name')).toBeNull())
    expect(write).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
  })

  it('opens with a retry, never default values, when the storefront cannot be read', async () => {
    vi.spyOn(setup, 'getStorefrontSettings').mockRejectedValueOnce(new ApiError('Storefront is unavailable.', 503, null, undefined, 'server'))
    open(OPEN, '?section=store-details')
    await screen.findByText('Storefront is unavailable.')
    expect(screen.queryByLabelText('Store name')).toBeNull()
    expect(saveButton('store details').disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await loaded()
    expect(field('Store name').value).toBe('Sample Pickle House')
  })

  it('retries a failed logo on its own, while the form stays editable and saves without it', async () => {
    const real = vendorImagesService.getImage
    let fail = true
    const read = vi.spyOn(vendorImagesService, 'getImage').mockImplementation((id, kind) =>
      fail && kind === 'logo' ? Promise.reject(new Error('Busy.')) : real(id, kind))
    const write = vi.spyOn(setup, 'saveStorefront')
    open(OPEN, '?section=store-details')
    await loaded()
    await screen.findByText(/Could not load this store’s saved logo/)
    expect(screen.queryByText(/saved banner/)).toBeNull()
    enter('Business location', 'Hyderabad')
    await save('store details')
    await screen.findByText('Store details saved.')
    expect(write.mock.calls[0][1]).toMatchObject({ uploadedLogoUrl: null, uploadedBannerUrl: null })

    fail = false
    read.mockClear()
    press('Retry logo')
    await waitFor(() => expect(screen.queryByText(/Could not load/)).toBeNull())
    expect(read.mock.calls.map(([, kind]) => kind)).toEqual(['logo'])
  })

  it('marks a refused banner beside it, keeps the stored logo, and sends only the rest again', async () => {
    const real = vendorImagesService.uploadImage
    const upload = vi.spyOn(vendorImagesService, 'uploadImage').mockImplementationOnce(real).mockRejectedValueOnce(new Error('Too busy.'))
    open(OPEN, '?section=store-details')
    await loaded()
    choose('logo', LOGO)
    choose('banner', BANNER)
    await save('store details')
    expect((await screen.findAllByText('Banner: Too busy.')).length).toBeGreaterThan(0)
    expect(screen.getByText('Saved image')).toBeTruthy()
    expect(screen.getByText('banner.png · Not saved yet')).toBeTruthy()

    await save('store details')
    expect(await screen.findByText('Store details saved.')).toBeTruthy()
    expect(screen.queryByText('Banner: Too busy.')).toBeNull()
    expect(upload.mock.calls.map(([, kind]) => kind)).toEqual(['logo', 'banner', 'banner'])
  })

  it('can save again after the logo was stored but the details were refused', async () => {
    const write = vi.spyOn(setup, 'saveStorefront').mockRejectedValueOnce(new Error('The server is busy.'))
    const upload = vi.spyOn(vendorImagesService, 'uploadImage')
    open(OPEN, '?section=store-details')
    await loaded()
    choose('logo', LOGO)
    await save('store details')
    await screen.findAllByText('The server is busy.')
    expect(sections().getByRole('link', { name: 'Store details, unsaved changes' })).toBeTruthy()
    await save('store details')
    expect(await screen.findByText('Store details saved.')).toBeTruthy()
    expect(upload).toHaveBeenCalledTimes(1)
    expect(write.mock.calls[1][1].uploadedLogoUrl).toMatch(/^blob:/)
    expect(saveButton('store details').disabled).toBe(true)
  })

  it('marks a problem beside its field, focuses it and saves nothing', async () => {
    const write = vi.spyOn(setup, 'saveStorefront')
    open(OPEN, '?section=store-details')
    await loaded()
    enter('Order WhatsApp', '123')
    await save('store details')
    expect(await screen.findAllByText('Enter the 10-digit order WhatsApp number, such as 9876543210.')).toHaveLength(1)
    await waitFor(() => expect(document.activeElement).toBe(field('Order WhatsApp')))
    expect(write).not.toHaveBeenCalled()
  })

  it('asks before numbers and a chosen image are dropped, then puts the saved ones back', async () => {
    open(OPEN, '?section=store-details')
    await loaded()
    const saved = field('Order WhatsApp').value
    enter('Order WhatsApp', '9123456780')
    expect(warnsOnUnload()).toBe(true)
    enter('Order WhatsApp', saved)
    expect(warnsOnUnload()).toBe(false)
    choose('logo', LOGO)
    expect(warnsOnUnload()).toBe(true)
    enter('Order WhatsApp', '9123456780')
    enter('Store name', 'Dropped Name')

    goTo(/^Delivery/)
    expect(asked()).toBe(true)
    leave()
    await screen.findByLabelText('Delivery charge (₹)')
    expect(revoked).toEqual(['blob:logo.png-1'])
    expect(warnsOnUnload()).toBe(false)
    goTo(/^Store details/)
    await loaded()
    expect(field('Order WhatsApp').value).toBe(saved)
    expect(field('Store name').value).toBe('Sample Pickle House')
    expect(screen.queryByText(/logo\.png/)).toBeNull()
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('9123456780')
  })

  it('revokes the preview of a chosen image when the page closes', async () => {
    open(OPEN, '?section=store-details')
    await loaded()
    choose('banner', BANNER)
    cleanup()
    expect(revoked).toEqual(['blob:banner.png-1'])
  })

  it('works as StrictMode mounts it', async () => {
    open(OPEN, '?section=store-details', undefined, true)
    await loaded()
    choose('logo', LOGO)
    await save('store details')
    expect(await screen.findByText('Store details saved.')).toBeTruthy()
    expect(await vendorImagesService.getImage(OPEN, 'logo')).toMatch(/^blob:logo\.png/)
  })

  it('keeps a later edit to a detail the server stored in its own form', async () => {
    open(OPEN, '?section=store-details')
    await loaded()
    enter('Instagram (optional)', '@first.handle')
    await save('store details')
    await screen.findByText('Store details saved.')
    enter('Instagram (optional)', '@second.handle')
    otherTabWrote()
    await save('store details')
    await waitFor(async () => expect((await setup.getStorefrontSettings(OPEN)).instagram).toContain('second.handle'))
  })
})

describe('Managed Setup unsaved changes', () => {
  const bottomBar = () => within(screen.getByRole('navigation', { name: 'Admin sections' }))
  const vendorsList = { searchKey: 'Pickle', status: 'ACTIVE', subscriptionStatus: 'ACTIVE', page: 1, pageSize: 20 }

  /** Every way off the page: its link, and where it goes. */
  const exits: [string, () => HTMLElement, string][] = [
    ['a sidebar link', () => rail().getByRole('link', { name: 'Orders' }), `/admin/stores/${OPEN}/orders`],
    ['a bottom bar link', () => bottomBar().getByRole('link', { name: 'Customers' }), `/admin/stores/${OPEN}/customers`],
    ['the brand link', () => screen.getByRole('link', { name: 'Mithra Direct home' }), '/'],
    ['Back to all stores', () => screen.getByRole('link', { name: 'Back to all stores' }), '/admin/vendors'],
    ['View storefront', () => rail().getByRole('link', { name: 'View storefront' }), '/stores/'],
  ]

  it.each(exits)('asks before %s drops an edit, and stays or leaves as told', async (_name, find, destination) => {
    open(OPEN)
    const dairy = await card('Dairy')
    fireEvent.click(dairy)
    const link = find()

    fireEvent.click(link)
    expect(asked()).toBe(true)
    stay()
    await waitFor(() => expect(asked()).toBe(false))
    expect(here.location!.pathname).toBe(`/admin/stores/${OPEN}/setup`)
    expect(dairy.isConnected && dairy.getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(link))

    fireEvent.click(link)
    leave()
    await waitFor(() => expect(here.location!.pathname.startsWith(destination)).toBe(true))
    expect(here.location!.pathname).not.toContain('/setup')
    await waitFor(() => expect(asked()).toBe(false))
    expect(warnsOnUnload()).toBe(false)
  })

  it.each(exits)('follows %s at once when nothing is unsaved', async (_name, find, destination) => {
    open(OPEN)
    await card('Dairy')
    fireEvent.click(find())
    expect(asked()).toBe(false)
    expect(here.location!.pathname.startsWith(destination)).toBe(true)
    expect(here.location!.pathname).not.toContain('/setup')
  })

  it('asks before a section switch, keeping the edit or discarding it', async () => {
    open(OPEN)
    fireEvent.click(await card('Dairy'))
    const products = sections().getByRole('link', { name: 'Products' })
    fireEvent.click(products)
    expect(asked()).toBe(true)
    stay()
    await waitFor(() => expect(asked()).toBe(false))
    expect(here.location!.search).toBe('')
    expect((await card(/^Dairy/)).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(products)
    leave()
    await waitFor(() => expect(here.location!.search).toBe('?section=products'))
    await card(/^Mango Pickle/)
    expect(warnsOnUnload()).toBe(false)
    goTo(/^Categories/)
    expect(asked()).toBe(false)
    expect((await card('Dairy')).getAttribute('aria-pressed')).toBe('false')
  })

  it('switches a clean section at once, and never asks on the section already open', async () => {
    open(OPEN)
    await card('Dairy')
    goTo(/^Products/)
    expect(asked()).toBe(false)
    expect(here.location!.search).toBe('?section=products')

    fireEvent.click(await card(/^Amla Pickle/))
    const { key } = here.location!
    goTo(/^Products/)
    expect(asked()).toBe(false)
    expect(here.location!.key).toBe(key)
    expect((await card(/^Amla Pickle/)).getAttribute('aria-pressed')).toBe('true')
  })

  it('discards every section with unsaved edits, not only the open one', async () => {
    open(OPEN)
    fireEvent.click(await card('Dairy'))
    await browseTo('products')
    fireEvent.click(await card(/^Amla Pickle/))
    goTo(/^Sizes/)
    expect(asked()).toBe(true)
    leave()
    await waitFor(() => expect(here.location!.search).toBe('?section=sizes'))
    await screen.findAllByLabelText('Quantity')
    expect(screen.queryByText(/unsaved changes/)).toBeNull()

    goTo(/^Products/)
    expect((await card(/^Amla Pickle/)).getAttribute('aria-pressed')).toBe('false')
    goTo(/^Categories/)
    expect((await card('Dairy')).getAttribute('aria-pressed')).toBe('false')
    expect(asked()).toBe(false)
  })

  it('asks about an edit left in a section that is not open', async () => {
    open(OPEN)
    fireEvent.click(await card('Dairy'))
    await browseTo('products')
    await card(/^Mango Pickle/)
    goTo(/^Sizes/)
    expect(asked()).toBe(true)
  })

  it('asks in Store setup\'s name before its own sidebar link drops an edit, then opens Categories clean', async () => {
    open(OPEN, '?section=delivery')
    fireEvent.change(await screen.findByLabelText('Delivery charge (₹)'), { target: { value: '77' } })
    fireEvent.click(rail().getByRole('link', { name: 'Store setup' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('Changes you haven’t saved in Store setup will be lost')
    leave()
    expect((await card('Dairy')).getAttribute('aria-pressed')).toBe('false')
    expect(here.location!.search).toBe('')
    expect(sections().queryByRole('link', { name: /unsaved changes/ })).toBeNull()
  })

  it('drops a failed save\'s error with the edit when the discard stays on the section', async () => {
    vi.spyOn(setup, 'saveCategories').mockRejectedValueOnce(new Error('The server is busy.'))
    open(OPEN)
    fireEvent.click(await card('Dairy'))
    await save('categories')
    expect((await screen.findAllByText('The server is busy.')).length).toBeGreaterThan(0)
    fireEvent.click(rail().getByRole('link', { name: 'Store setup' }))
    leave()
    await waitFor(() => expect(asked()).toBe(false))
    expect((await card('Dairy')).getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByText('The server is busy.')).toBeNull()
  })

  it('closes the phone menu when its Store setup link only switches section', async () => {
    open(OPEN, '?section=delivery')
    await screen.findByLabelText('Delivery charge (₹)')
    const menu = screen.getByRole('button', { name: 'Open menu' })
    fireEvent.click(menu)
    fireEvent.click(rail().getByRole('link', { name: 'Store setup' }))
    await card('Dairy')
    expect(menu.getAttribute('aria-expanded')).toBe('false')
  })

  it('returns the vendors list state through the question', async () => {
    open(OPEN, '', { vendorsList })
    fireEvent.click(await card('Dairy'))
    fireEvent.click(screen.getByText('Back to all stores'))
    leave()
    await screen.findByText('Outside the store')
    expect(here.location!.state).toEqual({ vendorsList })
  })

  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }])(
    'lets a click that opens elsewhere through: %o',
    async (init) => {
      open(OPEN)
      fireEvent.click(await card('Dairy'))
      const prevented: boolean[] = []
      // Last to see the click: notes whether the app stopped it, then keeps jsdom from navigating.
      const observe = (event: Event) => {
        prevented.push(event.defaultPrevented)
        event.preventDefault()
      }
      window.addEventListener('click', observe)
      try {
        for (const text of ['Back to all stores', 'Store & Share', 'Sizes']) fireEvent.click(screen.getByText(text), init)
      } finally {
        window.removeEventListener('click', observe)
      }
      expect(prevented).toEqual([false, false, false])
      expect(asked()).toBe(false)
      expect(here.location!.pathname).toBe(`/admin/stores/${OPEN}/setup`)
      expect(here.location!.search).toBe('')
    },
  )

  it('has the browser warn only while something is unsaved', async () => {
    open(OPEN)
    const dairy = await card('Dairy')
    expect(warnsOnUnload()).toBe(false)
    fireEvent.click(dairy)
    expect(warnsOnUnload()).toBe(true)
    fireEvent.click(dairy)
    expect(warnsOnUnload()).toBe(false)

    fireEvent.click(dairy)
    await save('categories')
    await screen.findByText('Categories saved.')
    expect(warnsOnUnload()).toBe(false)

    fireEvent.click(await card('Spices & Masalas'))
    expect(warnsOnUnload()).toBe(true)
    cleanup()
    expect(warnsOnUnload()).toBe(false)
  })

  it('drops the question, and the guard, when browser Back leaves the page under it', async () => {
    open(OPEN)
    fireEvent.click(await card('Dairy'))
    fireEvent.click(rail().getByRole('link', { name: 'Orders' }))
    expect(asked()).toBe(true)
    await act(async () => here.navigate!(`/admin/stores/${OPEN}/orders`))
    await waitFor(() => expect(asked()).toBe(false))
    expect(warnsOnUnload()).toBe(false)
    fireEvent.click(screen.getByText('Back to all stores'))
    expect(asked()).toBe(false)
    expect(here.location!.pathname).toBe('/admin/vendors')
  })

  it('keeps the open phone menu under the question, and returns to it on Escape', async () => {
    open(OPEN)
    fireEvent.click(await card('Dairy'))
    const menu = screen.getByRole('button', { name: 'Open menu' })
    const orders = rail().getByRole('link', { name: 'Orders' })
    fireEvent.click(menu)
    fireEvent.click(orders)
    expect(asked()).toBe(true)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(asked()).toBe(false))
    expect(menu.getAttribute('aria-expanded')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(orders))

    fireEvent.click(orders)
    leave()
    await screen.findByText('Another managed page')
    expect(menu.getAttribute('aria-expanded')).toBe('false')
  })

  describe('while a save runs', () => {
    async function startSave() {
      const late = deferred<void>()
      vi.spyOn(setup, 'saveCategories').mockReturnValueOnce(late.promise)
      open(OPEN)
      fireEvent.click(await card('Dairy'))
      await save('categories')
      await waitFor(() => expect(setup.saveCategories).toHaveBeenCalledTimes(1))
      return late
    }

    it('holds the section tabs until it settles', async () => {
      const late = await startSave()
      const products = sections().getByRole('link', { name: 'Products' })
      expect(products.getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(products)
      expect(asked()).toBe(false)
      expect(here.location!.search).toBe('')
      expect(warnsOnUnload()).toBe(true)

      await act(async () => late.resolve())
      await screen.findByText('Categories saved.')
      expect(products.getAttribute('aria-disabled')).toBeNull()
      fireEvent.click(products)
      expect(asked()).toBe(false)
      expect(here.location!.search).toBe('?section=products')
    })

    it('holds the sidebar link to the page already open, which otherwise asks and discards', async () => {
      const late = await startSave()
      const setupLink = rail().getByRole('link', { name: 'Store setup' })
      const { key } = here.location!
      fireEvent.click(setupLink)
      expect(asked()).toBe(false)
      expect(here.location!.key).toBe(key)

      await act(async () => late.resolve())
      await screen.findByText('Categories saved.')
      fireEvent.click(await card('Spices & Masalas'))
      fireEvent.click(setupLink)
      expect(asked()).toBe(true)
      leave()
      await waitFor(() => expect(here.location!.key).not.toBe(key))
      expect((await card('Spices & Masalas')).getAttribute('aria-pressed')).toBe('false')
      expect(warnsOnUnload()).toBe(false)
    })

    it('asks before leaving, and leaves without reporting the save', async () => {
      const late = await startSave()
      fireEvent.click(screen.getByText('Back to all stores'))
      expect(asked()).toBe(true)
      leave()
      await screen.findByText('Outside the store')
      await act(async () => late.resolve())
      expect(screen.queryByText('Categories saved.')).toBeNull()
      expect(warnsOnUnload()).toBe(false)
    })

    it('keeps what was saved when the save lands under the question', async () => {
      const late = await startSave()
      fireEvent.click(screen.getByText('Back to all stores'))
      await act(async () => late.resolve())
      await screen.findByText('Categories saved.')
      expect(asked()).toBe(true)
      stay()
      await waitFor(() => expect(asked()).toBe(false))
      expect((await card('Dairy')).getAttribute('aria-pressed')).toBe('true')
      fireEvent.click(screen.getByText('Back to all stores'))
      expect(asked()).toBe(false)
      expect(here.location!.pathname).toBe('/admin/vendors')
    })

    it.each([
      ['lands', (late: Awaited<ReturnType<typeof startSave>>) => late.resolve()],
      ['fails', (late: Awaited<ReturnType<typeof startSave>>) => late.reject(new Error('The server is busy.'))],
    ])('still leaves when the save %s under the question', async (_how, settle) => {
      const late = await startSave()
      fireEvent.click(screen.getByText('Back to all stores'))
      await act(async () => settle(late))
      leave()
      await screen.findByText('Outside the store')
      expect(here.location!.pathname).toBe('/admin/vendors')
      expect(warnsOnUnload()).toBe(false)
    })
  })
})
