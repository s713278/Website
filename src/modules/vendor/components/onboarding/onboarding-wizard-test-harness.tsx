import { StrictMode } from 'react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { configureApiClient, mapVendorContext, vendorImagesService, vendorOnboardingService, type VendorSkuRef, type VendorStorefrontSettings } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { SAMPLE_MEASUREMENT_CATALOG } from '../../data/onboarding-measurement-sample'
import { invalidateMeasurementCatalog } from '../../lib/measurement-catalog-cache'
import { resetFirstPageReadsForTests } from '../../hooks/use-onboarding-catalog'
import { invalidateOnboardingResources } from '../../lib/onboarding-resource-cache'
import { invalidateVendorContext } from '../../lib/vendor-context-cache'
import { useOnboardingStore } from '../../store/onboarding-store'
import { createEmptyOnboardingDraft } from '../../data/onboarding-defaults'
import type { OnboardingStep } from '../../types/onboarding'
import { AWAY_AFTER_MS } from '../../lib/page-away'
import { OnboardingWizard } from './OnboardingWizard'

export type OnboardingStoreState = ReturnType<typeof useOnboardingStore.getState>

export const savedSize: VendorSkuRef = {
  vendorProductId: 900, skuId: 4001, priceId: 8001,
  name: 'Test Juice-1 L', size: '1 L', displayName: 'Test Juice', description: '',
  isActive: true, quantity: 1, unit: 'L', listPrice: 100, salePrice: 90,
}

export function savedSettings(): VendorStorefrontSettings {
  const store = createEmptyOnboardingDraft().storefront
  return {
    storeName: 'Test Store', tagline: 'Existing tagline', businessLocation: 'Test City',
    instagram: 'teststore', orderWhatsapp: '+919876543210', supportWhatsapp: '+919000000001',
    welcomeMessage: 'Welcome back', announcementBar: 'Saved announcement',
    heroBadges: [], trustStrip: [],
    theme: { primaryColor: '#123456', accentColor: '#456789', backgroundColor: '#ffffff', textColor: '#222222',
      fontFamily: store.fontFamily, buttonShape: 'SQUARE', cardStyle: 'BORDER', themePreset: null },
  }
}

export function invalidateAll() {
  invalidateOnboardingResources()
  resetFirstPageReadsForTests()
  invalidateVendorContext()
  invalidateMeasurementCatalog()
}

export const SAVED_CATEGORIES = [{ vendorCategoryId: 500, platformCategoryId: 10, name: 'Juices', imageUrl: null }]

export const SAVED_PRODUCTS = [{ vendorProductId: 900, platformProductId: 31, platformCategoryId: 10, name: 'Test Juice', measurementId: 2 }]

/**
 * The account's `next_step`, set by `renderAccount`. Every save moves it past its own step, so
 * by default the account holds only what the steps before it saved.
 */
export let accountPosition = 11

export let scrollIntoView: PropertyDescriptor | undefined

export let scrollTo: PropertyDescriptor | undefined

/** Register the shared setup and teardown; each suite file calls this once, at its top level. */
export function installWizardTestHooks() {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_API', 'true')
    vi.stubEnv('DEV', false)
    vi.stubGlobal('CSS', { escape: (value: string) => value })
    scrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo')
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
    // Showing issues focuses and scrolls to the first field after a timer, which jsdom does not
    // implement; that timer can fire in any test whose Continue fails.
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    scrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
    localStorage.clear()
    accountPosition = 11
    invalidateAll()
    useOnboardingStore.getState().abandonDraft()
    useAuthStore.getState().applySession({
      token: 'test-token', refreshToken: null,
      user: {
        id: 'test-user', name: 'Test Vendor', email: 'vendor@example.test',
        role: 'vendor', roles: ['vendor'], vendorId: '91', vendors: [{ vendorId: '91' }],
      },
    })
    useAuthStore.getState().setHydrated(true)
    vi.spyOn(vendorImagesService, 'getImage').mockResolvedValue(null)
    vi.spyOn(vendorImagesService, 'getUpiQr').mockResolvedValue(null)
    vi.spyOn(vendorOnboardingService, 'getStorefrontSettings').mockResolvedValue(savedSettings())
    vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockResolvedValue({
      businessName: 'Test Store', businessType: 'Beverages', businessTypeId: 7, contactNumber: '',
    })
    vi.spyOn(vendorOnboardingService, 'getBusinessTypes').mockResolvedValue({
      items: [{ id: 7, name: 'Beverages', icon: null, displayOrder: 1 }],
      pageNumber: 0, pageSize: 100, totalPages: 1, totalElements: 1, lastPage: true,
    })
    vi.spyOn(vendorOnboardingService, 'getVendorCategories').mockImplementation(async () => accountPosition > 4 ? SAVED_CATEGORIES : [])
    vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockImplementation(async () => accountPosition > 5 ? SAVED_PRODUCTS : [])
    vi.spyOn(vendorOnboardingService, 'getVendorSkus').mockImplementation(async () => accountPosition > 6 ? [savedSize] : [])
    vi.spyOn(vendorOnboardingService, 'getMeasurements').mockResolvedValue(SAMPLE_MEASUREMENT_CATALOG)
    vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockResolvedValue(null)
    vi.spyOn(vendorOnboardingService, 'createSkus').mockResolvedValue(undefined)
    vi.spyOn(vendorOnboardingService, 'updateSku').mockResolvedValue(undefined)
    vi.spyOn(vendorOnboardingService, 'updateSkuStatus').mockResolvedValue(undefined)
    vi.spyOn(vendorOnboardingService, 'getVendorSku').mockResolvedValue(null)
    vi.spyOn(vendorOnboardingService, 'updateSkuPrice').mockResolvedValue(undefined)
    vi.spyOn(vendorOnboardingService, 'deleteSku').mockResolvedValue(undefined)
    // Every other network seam a step can reach, so nothing escapes to a real API.
    vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue(EMPTY_PAGE)
    vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue(EMPTY_PAGE)
    vi.spyOn(vendorOnboardingService, 'saveBusinessType').mockResolvedValue(undefined)
  })

  afterEach(() => {
    configureApiClient({ useApi: undefined })
    cleanup()
    invalidateAll()
    useOnboardingStore.getState().abandonDraft()
    useAuthStore.getState().clearSession()
    localStorage.clear()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    if (scrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scrollIntoView)
    else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
    if (scrollTo) Object.defineProperty(HTMLElement.prototype, 'scrollTo', scrollTo)
    else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo
  })
}

export function renderAccount(approvalStatus: string, nextStep = 11, maxSkus = 2, skuUsage = 1, strict = false, catalogPreview?: unknown, vendorStatus = 'ACTIVE') {
  accountPosition = nextStep
  vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(mapVendorContext({
    data: {
      vendor_id: 91, vendor_status: vendorStatus, approval_status: approvalStatus,
      store_identifier: 'test-store',
      business_name: 'Test Store',
      onboarding: { status: nextStep === 11 ? 'COMPLETED' : 'IN_PROGRESS', next_step: nextStep },
      subscription: { limits: { max_categories: 3, max_products: 10, max_skus: maxSkus }, usage: { skus: skuUsage } },
      catalog_preview: catalogPreview,
    },
  }))
  const wizard = <MemoryRouter><OnboardingWizard /></MemoryRouter>
  render(strict ? <StrictMode>{wizard}</StrictMode> : wizard)
}

/** The tab is hidden for `awayMs`, then shown again; by default long enough to count as away. */
export function hideAndShowTab(awayMs = AWAY_AFTER_MS) {
  const start = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  document.dispatchEvent(new Event('visibilitychange'))
  clock.mockReturnValue(start + awayMs)
  visibility.mockReturnValue('visible')
  document.dispatchEvent(new Event('visibilitychange'))
  clock.mockRestore()
}

export const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

// The toast supplies the action announcement; persistent inline errors remain separate.
export function liveRegion() {
  return document.querySelector('[data-slot="toast"]:not([data-ending-style]) [data-slot="toast-title"]') ?? document.createElement('div')
}

export function shownCopies(text: string) {
  return screen.getAllByText(text).filter((element) => !element.closest('[data-slot="toast"]'))
}

/** Open a step from the stepper. */
export async function goToStep(step: OnboardingStep) {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^Step ${step},`) }))
  await screen.findByRole('button', { name: new RegExp(`^Step ${step},.*You are here`) })
}

export async function openSizes() {
  fireEvent.click(await screen.findByRole('button', { name: /^Step 6,/ }))
  return screen.findByRole('button', { name: 'Add another size to Test Juice' })
}

// An approved store's Step 6 save confirms in place and keeps the vendor on the step.
export async function expectSavedInPlace() {
  expect((await screen.findByText('Changes saved.')).closest('[data-slot="toast"]')).toBeTruthy()
  expect(useOnboardingStore.getState().draft.currentStep).toBe(6)
}

export function fillNewSize() {
  fireEvent.change(screen.getAllByLabelText('Quantity').at(-1)!, { target: { value: '2' } })
  fireEvent.change(screen.getAllByLabelText('MRP (₹)').at(-1)!, { target: { value: '180' } })
  fireEvent.change(screen.getAllByLabelText('Discounted price (₹)').at(-1)!, { target: { value: '160' } })
}

export const EMPTY_PAGE = { items: [], pageNumber: 0, pageSize: 12, totalPages: 0, totalElements: 0, lastPage: true }

// The reference lists Steps 4-5 show; they are not account reads.
export function stubReferencePages() {
  vi.spyOn(vendorOnboardingService, 'getCategories').mockResolvedValue(EMPTY_PAGE)
  vi.spyOn(vendorOnboardingService, 'getProductsByCategory').mockResolvedValue(EMPTY_PAGE)
}

export const ACCOUNT_READS = [
  'getVendorContext', 'getVendorProfile', 'getVendorCategories',
  'getVendorProducts', 'getVendorSkus', 'getCheckoutOptions', 'getMeasurements',
] as const

/** How many times each account read (and the units) has been requested, omitting zeros. */
export function accountReadCounts() {
  return Object.fromEntries(ACCOUNT_READS
    .map((name) => [name, vi.mocked(vendorOnboardingService[name]).mock.calls.length] as const)
    .filter(([, count]) => count > 0))
}

export const READY_CHECKOUT = {
  fulfillmentType: 'HOME_DELIVERY' as const,
  schedulingStrategy: 'FIXED_WINDOW' as const,
  schedulingConfig: { min_delivery_days: 1, max_delivery_days: 3 },
  shippingStrategyType: 'ORDER_AMOUNT_THRESHOLD',
  shippingConfig: { deliveryCharge: 30, freeDeliveryThreshold: 0 },
  slots: [],
  consentTitle: '',
  consentText: '',
  payments: [{ type: 'CASH_ON_DELIVERY' as const, isDefault: true, details: {} }],
}

/**
 * An account whose saved setup passes Step 10's readiness: payments and the order number from
 * the account, and a location in the store details saved earlier (unreadable before approval,
 * so this browser's copy holds it). Edits made on Step 10 itself would be unsaved changes.
 */
export function seedReadyAccount(businessLocation: string) {
  vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockResolvedValue(READY_CHECKOUT)
  vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockResolvedValue({
    businessName: 'Test Store', businessType: 'Beverages', businessTypeId: 7, contactNumber: '+919876543210',
  })
  const draft = createEmptyOnboardingDraft()
  useOnboardingStore.setState({
    draft: { ...draft, mobileVerified: true, storefront: { ...draft.storefront, businessLocation } },
    draftOwnerId: '91',
  })
}

export const stepSpinner = () => screen.queryByRole('status', { name: 'Loading this step' })

export const continueDisabled = (name = 'Continue') => screen.getByRole('button', { name }).matches(':disabled')
