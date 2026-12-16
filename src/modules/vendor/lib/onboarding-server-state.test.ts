import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mapVendorContext, vendorImagesService, vendorOnboardingService, type VendorContext } from '@/shared/api'
import { clearVendorHeaderHint, readVendorHeaderHint } from '../store/vendor-header-hint-store'
import { SAMPLE_MEASUREMENT_CATALOG } from '../data/onboarding-measurement-sample'
import { loadStepResources, loadVendorAccountContext, prefetchOnboardingLanding } from './onboarding-server-state'
import { invalidateMeasurementCatalog } from './measurement-catalog-cache'
import { invalidateOnboardingResources, loadOnboardingResource, peekOnboardingResource } from './onboarding-resource-cache'
import { invalidateVendorContext, peekVendorContext } from './vendor-context-cache'

beforeEach(() => {
  vi.spyOn(vendorImagesService, 'getImage').mockResolvedValue(null)
})

const VENDOR_ID = '96'

function invalidateAll() {
  invalidateOnboardingResources()
  invalidateVendorContext()
  invalidateMeasurementCatalog()
}

afterEach(() => {
  invalidateAll()
  clearVendorHeaderHint()
  vi.restoreAllMocks()
})

function contextFor(vendorId: string): VendorContext {
  return mapVendorContext({
    data: {
      vendor_id: vendorId,
      vendor_status: 'ACTIVE',
      approval_status: 'APPROVED',
      store_identifier: 'sk-organic-store',
      onboarding: { status: 'COMPLETED', next_step: 11 },
    },
  })
}

/** Every other read the wizard's resume makes. A call to any of them fails the test loudly. */
function forbidSetupReads() {
  const names = [
    'getVendorProfile',
    'getBusinessTypes',
    'getVendorCategories',
    'getVendorProducts',
    'getVendorSkus',
    'getCheckoutOptions',
    'getMeasurements',
  ] as const
  return names.map((name) => vi.spyOn(vendorOnboardingService, name).mockRejectedValue(new Error(`unexpected ${name}`)))
}

describe('loadVendorAccountContext', () => {
  it('asks for the vendor context and nothing else', async () => {
    const context = contextFor(VENDOR_ID)
    const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(context)
    const setupReads = forbidSetupReads()

    await expect(loadVendorAccountContext(VENDOR_ID)).resolves.toEqual({ context })

    expect(getContext).toHaveBeenCalledTimes(1)
    for (const read of setupReads) expect(read).not.toHaveBeenCalled()
  })

  it('files the context where the dashboard looks, so opening it next costs no read', async () => {
    const context = contextFor(VENDOR_ID)
    const getContext = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(context)

    await loadVendorAccountContext(VENDOR_ID)

    expect(peekVendorContext(VENDOR_ID)).toBe(context)
    await loadVendorAccountContext(VENDOR_ID)
    expect(getContext).toHaveBeenCalledTimes(1)
  })

  it('shares one request between callers that ask at the same time', async () => {
    const getContext = vi
      .spyOn(vendorOnboardingService, 'getVendorContext')
      .mockResolvedValue(contextFor(VENDOR_ID))

    await Promise.all([loadVendorAccountContext(VENDOR_ID), loadVendorAccountContext(VENDOR_ID)])

    expect(getContext).toHaveBeenCalledTimes(1)
  })

  it('does not keep a failed read, so the next caller asks again', async () => {
    const context = contextFor(VENDOR_ID)
    const getContext = vi
      .spyOn(vendorOnboardingService, 'getVendorContext')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(context)

    await expect(loadVendorAccountContext(VENDOR_ID)).rejects.toThrow('offline')
    await expect(loadVendorAccountContext(VENDOR_ID)).resolves.toEqual({ context })

    expect(getContext).toHaveBeenCalledTimes(2)
  })
})

describe('loadStepResources', () => {
  afterEach(() => invalidateMeasurementCatalog())

  function stubReads(profileType = 'Beverages') {
    return {
      profile: vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockResolvedValue({
        businessName: 'Store', businessType: profileType, businessTypeId: profileType === 'Others' ? 30 : 7, contactNumber: '',
      }),
      categories: vi.spyOn(vendorOnboardingService, 'getVendorCategories').mockResolvedValue([]),
      products: vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockResolvedValue([]),
      skus: vi.spyOn(vendorOnboardingService, 'getVendorSkus').mockResolvedValue([]),
      checkout: vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockResolvedValue(null),
      units: vi.spyOn(vendorOnboardingService, 'getMeasurements').mockResolvedValue(SAMPLE_MEASUREMENT_CATALOG),
    }
  }

  const settled = (reads: Partial<Record<string, Promise<unknown>>>) => Promise.allSettled(Object.values(reads))
  const called = (spies: ReturnType<typeof stubReads>) =>
    Object.entries(spies).filter(([, spy]) => spy.mock.calls.length).map(([name]) => name)

  it.each([1, 8])('starts with empty images at in-progress pointer %i without fetching or caching an assumption', async (nextStep) => {
    stubReads()
    const context = contextFor(VENDOR_ID)
    context.onboarding = { status: 'IN_PROGRESS', nextStep, description: null }
    const reads = loadStepResources(VENDOR_ID, 9, { submitted: false, withUnits: false, context })
    await expect(reads.logo).resolves.toBeNull()
    await expect(reads.banner).resolves.toBeNull()
    expect(vendorImagesService.getImage).not.toHaveBeenCalled()
    expect(peekOnboardingResource(VENDOR_ID, 'logo')).toBeNull()
    expect(peekOnboardingResource(VENDOR_ID, 'banner')).toBeNull()
    await settled(reads)
  })

  it.each([
    // Step 9 may have been saved before the pointer came back to it, or one of its images uploaded.
    { status: 'IN_PROGRESS', next_step: 9 },
    { status: 'IN_PROGRESS', next_step: 10 },
    { status: 'COMPLETED', next_step: 11 },
    { status: 'COMPLETED', next_step: 9 },
    { status: 'IN_PROGRESS' },
    { next_step: 9 },
  ])('restores images without first-time evidence: %j', async (onboarding) => {
    stubReads()
    const context = mapVendorContext({ data: { vendor_id: VENDOR_ID, onboarding } })
    const images = { logo: 'https://images.example.test/saved.png', banner: null }
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) => images[kind])
    const reads = loadStepResources(VENDOR_ID, 9, { submitted: false, withUnits: false, context })
    await expect(reads.logo).resolves.toBe(images.logo)
    await expect(reads.banner).resolves.toBeNull()
    expect(vendorImagesService.getImage).toHaveBeenCalledWith(VENDOR_ID, 'logo')
    expect(vendorImagesService.getImage).toHaveBeenCalledWith(VENDOR_ID, 'banner')
    await settled(reads)
  })

  // TEMP(onboarding-progress-reset)
  it('reads images at an in-progress pointer the caller knows moved back', async () => {
    stubReads()
    const context = contextFor(VENDOR_ID)
    context.onboarding = { status: 'IN_PROGRESS', nextStep: 4, description: null }
    const logo = 'https://images.example.test/saved.png'
    vi.mocked(vendorImagesService.getImage).mockImplementation(async (_vendorId, kind) => kind === 'logo' ? logo : null)
    const reads = loadStepResources(VENDOR_ID, 9, { submitted: false, withUnits: false, context, imagesMayBeSaved: true })
    await expect(reads.logo).resolves.toBe(logo)
    expect(vendorImagesService.getImage).toHaveBeenCalledTimes(2)
    await settled(reads)
  })

  it('keeps an already-loaded saved image and reads only the other', async () => {
    stubReads()
    const context = contextFor(VENDOR_ID)
    context.onboarding = { status: 'IN_PROGRESS', nextStep: 9, description: null }
    const logo = 'https://images.example.test/saved.png'
    await loadOnboardingResource(VENDOR_ID, 'logo', async () => logo)
    const reads = loadStepResources(VENDOR_ID, 9, { submitted: false, withUnits: false, context })
    expect(reads.logo).toBeUndefined()
    expect(peekOnboardingResource(VENDOR_ID, 'logo')?.value).toBe(logo)
    expect(vi.mocked(vendorImagesService.getImage).mock.calls).toEqual([[VENDOR_ID, 'banner']])
    await settled(reads)
  })

  it('starts only what each step lists', async () => {
    const spies = stubReads()
    await settled(loadStepResources(VENDOR_ID, 7, { submitted: false, withUnits: true }))
    expect(called(spies)).toEqual(['checkout'])

    invalidateAll()
    vi.clearAllMocks()
    await settled(loadStepResources(VENDOR_ID, 10, { submitted: true, withUnits: true }))
    expect(called(spies)).toEqual(['profile'])

    invalidateAll()
    vi.clearAllMocks()
    await settled(loadStepResources(VENDOR_ID, 10, { submitted: false, withUnits: true }))
    expect(called(spies)).toEqual(['profile', 'categories', 'products', 'skus', 'checkout', 'units'])
  })

  it('leaves the units out without withUnits', async () => {
    const spies = stubReads()
    const reads = loadStepResources(VENDOR_ID, 6, { submitted: false, withUnits: false })
    await settled(reads)
    expect(reads.units).toBeUndefined()
    expect(spies.units).not.toHaveBeenCalled()
  })

  it('never reads the business-type catalog', async () => {
    stubReads()
    const getBusinessTypes = vi.spyOn(vendorOnboardingService, 'getBusinessTypes')
    for (const step of [3, 4, 5, 6, 7, 8, 9, 10] as const) {
      invalidateAll()
      const reads = loadStepResources(VENDOR_ID, step, { submitted: false, withUnits: true })
      expect(Object.keys(reads)).not.toContain('businessTypes')
      await settled(reads)
    }
    invalidateAll()
    prefetchOnboardingLanding(VENDOR_ID, { nextStep: 6, context: contextFor(VENDOR_ID) })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(getBusinessTypes).not.toHaveBeenCalled()
  })

  it('joins a read in flight, omits a resolved one and honours skip', async () => {
    const spies = stubReads()
    const inFlight = loadOnboardingResource(VENDOR_ID, 'checkout', () => vendorOnboardingService.getCheckoutOptions(VENDOR_ID))
    const reads = loadStepResources(VENDOR_ID, 7, { submitted: false, withUnits: true })
    await settled(reads)
    await inFlight
    expect(spies.checkout).toHaveBeenCalledTimes(1)

    expect(loadStepResources(VENDOR_ID, 7, { submitted: false, withUnits: true })).toEqual({})
    const skipped = loadStepResources(VENDOR_ID, 5, { submitted: false, withUnits: true, skip: ['categories', 'units'] })
    expect(Object.keys(skipped).sort()).toEqual(['products', 'profile'])
    await settled(skipped)
  })

  it('settles each resource on its own', async () => {
    const spies = stubReads()
    spies.categories.mockRejectedValue(new Error('down'))
    const reads = loadStepResources(VENDOR_ID, 4, { submitted: false, withUnits: true })
    await expect(reads.categories).rejects.toThrow('down')
    await expect(reads.profile).resolves.toMatchObject({ businessName: 'Store' })
  })
})

describe('prefetchOnboardingLanding', () => {
  function contextAtStep(nextStep: number | null): VendorContext {
    return mapVendorContext({
      data: {
        vendor_id: VENDOR_ID,
        vendor_status: 'SETTING_UP',
        approval_status: 'PENDING',
        onboarding: { status: 'IN_PROGRESS', next_step: nextStep },
      },
    })
  }

  function stubReads(context: VendorContext, businessType: string | null = 'Beverages') {
    return {
      context: vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(context),
      profile: vi.spyOn(vendorOnboardingService, 'getVendorProfile').mockResolvedValue({
        businessName: 'Store', businessType, businessTypeId: businessType ? 7 : null, contactNumber: '',
      }),
      categories: vi.spyOn(vendorOnboardingService, 'getVendorCategories').mockResolvedValue([]),
      products: vi.spyOn(vendorOnboardingService, 'getVendorProducts').mockResolvedValue([]),
      skus: vi.spyOn(vendorOnboardingService, 'getVendorSkus').mockResolvedValue([]),
      checkout: vi.spyOn(vendorOnboardingService, 'getCheckoutOptions').mockResolvedValue(null),
      units: vi.spyOn(vendorOnboardingService, 'getMeasurements').mockResolvedValue(SAMPLE_MEASUREMENT_CATALOG),
    }
  }

  /** The prefetch is never awaited by its callers, so the test lets its chain run out. */
  const drain = () => new Promise((resolve) => setTimeout(resolve, 0))
  const called = (spies: ReturnType<typeof stubReads>) =>
    Object.entries(spies).filter(([, spy]) => spy.mock.calls.length).map(([name]) => name)

  it('waits for context before Step 9 prefetch, then reads its images', async () => {
    let answer!: (context: VendorContext) => void
    const spies = stubReads(contextAtStep(9))
    spies.context.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    prefetchOnboardingLanding(VENDOR_ID, { nextStep: 9 })
    await drain()
    expect(vendorImagesService.getImage).not.toHaveBeenCalled()
    answer(contextAtStep(9))
    await drain()
    expect(called(spies)).toEqual(['context', 'profile'])
    expect(vi.mocked(vendorImagesService.getImage).mock.calls).toEqual([[VENDOR_ID, 'logo'], [VENDOR_ID, 'banner']])
  })

  it.each([
    [7, ['context', 'profile', 'checkout']],
    [4, ['context', 'profile', 'categories']],
    [12, ['context', 'profile', 'categories', 'products', 'skus', 'checkout']],
    [1, ['context', 'profile']],
  ])('lands on sign-in’s next_step %i, clamped like the wizard, without units', async (nextStep, expected) => {
    const spies = stubReads(contextAtStep(null))

    expect(prefetchOnboardingLanding(VENDOR_ID, { nextStep })).toBeUndefined()
    await drain()

    expect(called(spies)).toEqual(expected)
    for (const spy of Object.values(spies)) expect(spy.mock.calls.length).toBeLessThanOrEqual(1)
  })

  it('takes the landing step from the context once it resolves when sign-in has no usable pointer', async () => {
    let answer!: (context: VendorContext) => void
    const spies = stubReads(contextAtStep(7))
    spies.context.mockReturnValue(new Promise((resolve) => { answer = resolve }))

    prefetchOnboardingLanding(VENDOR_ID, { nextStep: null })
    await drain()
    expect(called(spies)).toEqual(['context', 'profile'])

    answer(contextAtStep(7))
    await drain()
    expect(called(spies)).toEqual(['context', 'profile', 'checkout'])
  })

  it('starts only the context and profile with no usable pointer anywhere', async () => {
    const spies = stubReads(contextAtStep(null))

    prefetchOnboardingLanding(VENDOR_ID, {})
    await drain()

    expect(called(spies)).toEqual(['context', 'profile'])
  })

  it('uses a context the caller already read, without a request', async () => {
    const spies = stubReads(contextAtStep(null))

    prefetchOnboardingLanding(VENDOR_ID, { context: contextAtStep(5) })
    await drain()

    expect(called(spies)).toEqual(['profile', 'categories', 'products'])
  })

  it('writes the header hint once the context resolves', async () => {
    stubReads(contextAtStep(null))

    prefetchOnboardingLanding(VENDOR_ID, { nextStep: 3 })
    expect(readVendorHeaderHint(VENDOR_ID)).toBeNull()
    await drain()

    expect(readVendorHeaderHint(VENDOR_ID)).toMatchObject({ vendorId: VENDOR_ID, vendorStatus: 'SETTING_UP' })
  })

  it('ends silently when its reads fail', async () => {
    const spies = stubReads(contextAtStep(null))
    for (const spy of Object.values(spies)) spy.mockRejectedValue(new Error('offline'))
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)

    prefetchOnboardingLanding(VENDOR_ID, { nextStep: 10 })
    prefetchOnboardingLanding('97', {})
    await drain()
    await drain()
    process.off('unhandledRejection', unhandled)

    expect(unhandled).not.toHaveBeenCalled()
  })
})
