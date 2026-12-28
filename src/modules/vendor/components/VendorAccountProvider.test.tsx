// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { resolveLandingPath } from '@/app/router/vendor-landing'
import { useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { invalidateVendorContext, loadVendorContext } from '@/modules/vendor/lib/vendor-context-cache'
import { invalidateMeasurementCatalog } from '@/modules/vendor/lib/measurement-catalog-cache'
import { invalidateOnboardingResources } from '@/modules/vendor/lib/onboarding-resource-cache'
import { resetLiveBilling, resetLiveBillingPlansForTests } from '@/modules/vendor/store/live-billing'
import { clearVendorHeaderHint, readVendorHeaderHint } from '@/modules/vendor/store/vendor-header-hint-store'
import { VendorOverviewPage } from '@/modules/vendor/pages/VendorOverviewPage'
import {
  ApiError,
  configureApiClient,
  liveBillingService,
  mapVendorContext,
  vendorOnboardingService,
  vendorOrdersService,
  vendorService,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { liveTrialSubscription, livePlans } from '@/shared/api/fixtures/live-billing-wire'
import { LiveHeaderButton } from './LiveBillingChrome'
import { VendorAccountProvider } from './VendorAccountProvider'
import fixtures from '../../../../docs/examples/vendor-billing/mock-responses.json'
import type { VendorContext } from '@/shared/api'

const ORDERS_PANEL_HEADING = 'Latest orders'

vi.mock('@/app/router/vendor-dashboard-chunks', () => ({ preloadVendorDashboard: vi.fn() }))

beforeEach(() => {
  invalidateVendorContext()
  vi.stubEnv('DEV', false)
  vi.stubEnv('VITE_USE_API', 'true')
  configureApiClient({ useApi: true })
  vi.spyOn(vendorOrdersService, 'list').mockResolvedValue({
    orders: [], page: 0, totalPages: 0, totalElements: 0, lastPage: true,
  })
  vi.spyOn(vendorService, 'getInsights').mockResolvedValue({
    totalCustomers: null, ordersByStatus: {},
  })
  useAuthStore.getState().applySession({
    token: 'test-token',
    refreshToken: null,
    user: {
      id: 'test-user', name: 'Test Vendor', email: 'vendor@example.test',
      role: 'vendor', roles: ['vendor'],
      vendors: [{ vendorId: 'test-vendor' }], vendorId: 'test-vendor',
    },
  })
})

afterEach(() => {
  configureApiClient({ useApi: undefined })
  cleanup()
  invalidateVendorContext()
  clearVendorHeaderHint()
  useAuthStore.getState().clearSession()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function AccountReading() {
  const { context } = useVendorAccount()
  return <output aria-label="Account approval">{context.approvalStatus}</output>
}

function BillingAccountReading() {
  const { vendorId, context, plan, contextStale, refreshContext } = useVendorAccount()
  return <>
    <output aria-label="Selected vendor">{vendorId}</output>
    <output aria-label="Current plan">{plan.name}</output>
    <output aria-label="Current features">{context.eligibleFeatures.join(',')}</output>
    <output aria-label="Current usage">{plan.usage.products}</output>
    <output aria-label="Context stale">{contextStale ? 'yes' : 'no'}</output>
    <button onClick={() => { void refreshContext?.().catch(() => {}) }}>Refresh account</button>
  </>
}

function billingContext(vendorId: string, revision: number, name: string, products: number): VendorContext {
  const base = mapVendorContext(fixtures.contexts.trial_active)
  return { ...base, vendorId, billing: { revision },
    subscription: { ...base.subscription, planName: name, usage: { ...base.subscription.usage, products } },
    eligibleFeatures: [name],
  }
}

function renderContext(vendorStatus: string, approvalStatus: string, nextStep: number) {
  // Exercise the real mapper too: coercion must never erase the backend's approval value.
  vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(mapVendorContext({
    data: {
      vendor_id: 'test-vendor', vendor_status: vendorStatus, approval_status: approvalStatus,
      onboarding: { status: nextStep === 11 ? 'COMPLETED' : 'IN_PROGRESS', next_step: nextStep },
    },
  }))
  return render(
    <MemoryRouter>
      <VendorAccountProvider>
        <AccountReading />
        <VendorOverviewPage />
      </VendorAccountProvider>
    </MemoryRouter>,
  )
}

describe('VendorAccountProvider store state', () => {
  it('reads the submitted store when returning from setup after an account write', async () => {
    const firstVisit = renderContext('INACTIVE', 'PENDING', 4)
    expect(await screen.findByRole('heading', { name: 'Setup incomplete' })).toBeTruthy()
    firstVisit.unmount()

    // This is the invalidation used by the wizard after persistStep and goLive.
    invalidateOnboardingResources('test-vendor')
    invalidateVendorContext('test-vendor')
    renderContext('ACTIVE', 'PENDING', 11)

    expect(await screen.findByRole('heading', { name: ORDERS_PANEL_HEADING })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Setup incomplete' })).toBeNull()
  })

  it('opens the work queue for a submitted live PENDING store with completed onboarding', async () => {
    renderContext('ACTIVE', 'PENDING', 11)

    expect(await screen.findByRole('heading', { name: ORDERS_PANEL_HEADING })).toBeTruthy()
    expect(screen.getByLabelText('Account approval').textContent).toBe('PENDING')
    expect(screen.queryByRole('link', { name: 'Continue setup' })).toBeNull()
  })

  it('opens the seeded demo store as approved and active, with no store-state switch', async () => {
    vi.stubEnv('VITE_USE_API', 'false')
    configureApiClient({ useApi: false })
    // Overview's DEV plan card reads the local helper; keep it off the network, as if the helper were down.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    render(
      <MemoryRouter>
        <VendorAccountProvider>
          <AccountReading />
          <VendorOverviewPage />
        </VendorAccountProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: ORDERS_PANEL_HEADING })).toBeTruthy()
    expect(screen.getByLabelText('Account approval').textContent).toBe('APPROVED')
  })

  it.each([1, 5, 7, 10])('offers setup for an active approved store still at step %i', async (nextStep) => {
    renderContext('ACTIVE', 'APPROVED', nextStep)

    expect(await screen.findByRole('heading', { name: 'Setup incomplete' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Continue setup' }).getAttribute('href')).toBe('/onboarding')
    expect(vendorOrdersService.list).not.toHaveBeenCalled()
    expect(vendorService.getInsights).not.toHaveBeenCalled()
  })

  it('still labels the resume step for an unsubmitted store', async () => {
    renderContext('INACTIVE', 'APPROVED', 4)

    expect(await screen.findByRole('heading', { name: 'Setup incomplete' })).toBeTruthy()
    expect(screen.getByText('Step 4 of 10')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Continue setup' }).getAttribute('href')).toBe('/onboarding')
    expect(vendorOrdersService.list).not.toHaveBeenCalled()
    expect(vendorService.getInsights).not.toHaveBeenCalled()
  })
})

describe('VendorAccountProvider billing refresh', () => {
  it('bypasses a retained read and updates plan, usage and features from one accepted context', async () => {
    const first = billingContext('test-vendor', 1, 'First', 2)
    const second = billingContext('test-vendor', 2, 'Second', 7)
    let resolveSecond!: (context: VendorContext) => void
    const read = vi.spyOn(vendorOnboardingService, 'getVendorContext')
      .mockResolvedValueOnce(first)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve }))
    render(<MemoryRouter><VendorAccountProvider><BillingAccountReading /></VendorAccountProvider></MemoryRouter>)
    await waitFor(() => expect(screen.getByLabelText('Current plan').textContent).toBe('First'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh account' }))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    expect(screen.getByLabelText('Current plan').textContent).toBe('First')
    resolveSecond(second)
    await waitFor(() => expect(screen.getByLabelText('Current plan').textContent).toBe('Second'))
    expect(screen.getByLabelText('Current usage').textContent).toBe('7')
    expect(screen.getByLabelText('Current features').textContent).toBe('Second')
    expect(screen.getByLabelText('Context stale').textContent).toBe('no')
  })

  it('rejects a lower revision without replacing its plan and features', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext')
      .mockResolvedValueOnce(billingContext('test-vendor', 3, 'Newer', 7))
      .mockResolvedValueOnce(billingContext('test-vendor', 2, 'Older', 1))
    render(<MemoryRouter><VendorAccountProvider><BillingAccountReading /></VendorAccountProvider></MemoryRouter>)
    await waitFor(() => expect(screen.getByLabelText('Current plan').textContent).toBe('Newer'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh account' }))
    await waitFor(() => expect(screen.getByLabelText('Context stale').textContent).toBe('yes'))
    expect(screen.getByLabelText('Current plan').textContent).toBe('Newer')
    expect(screen.getByLabelText('Current usage').textContent).toBe('7')
    expect(screen.getByLabelText('Current features').textContent).toBe('Newer')
  })

  it('ignores the first vendor’s late context after selecting a second vendor', async () => {
    useAuthStore.getState().applySession({ token: 'test-token', refreshToken: null,
      user: { id: 'test-user', name: 'Test Vendor', email: 'vendor@example.test', role: 'vendor', roles: ['vendor'],
        vendors: [{ vendorId: 'test-vendor' }, { vendorId: 'second_vendor' }], vendorId: 'test-vendor' } })
    let resolveFirst!: (context: VendorContext) => void
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockImplementation((id) =>
      id === 'test-vendor' ? new Promise((resolve) => { resolveFirst = resolve })
        : Promise.resolve(billingContext('second_vendor', 1, 'Second vendor', 4)))
    render(<MemoryRouter><VendorAccountProvider><BillingAccountReading /></VendorAccountProvider></MemoryRouter>)
    await waitFor(() => expect(resolveFirst).toBeTypeOf('function'))
    useAuthStore.getState().selectVendor('second_vendor')
    await waitFor(() => expect(screen.getByLabelText('Current plan').textContent).toBe('Second vendor'))
    resolveFirst(billingContext('test-vendor', 9, 'Wrong vendor', 99))
    await waitFor(() => expect(screen.getByLabelText('Selected vendor').textContent).toBe('second_vendor'))
    expect(screen.queryByText('Wrong vendor')).toBeNull()
  })
})

describe('the dashboard joins the reads sign-in started', () => {
  it('makes no second context or billing request while the sign-in ones are in flight', async () => {
    vi.stubEnv('VITE_USE_API', 'true')
    configureApiClient({ useApi: true })
    resetLiveBilling()
    resetLiveBillingPlansForTests()
    let answerContext!: (context: VendorContext) => void
    let answerBilling!: (read: Awaited<ReturnType<typeof liveBillingService.readSubscription>>) => void
    const readContext = vi.spyOn(vendorOnboardingService, 'getVendorContext')
      .mockReturnValue(new Promise((resolve) => { answerContext = resolve }))
    const readSubscription = vi.spyOn(liveBillingService, 'readSubscription')
      .mockReturnValue(new Promise((resolve) => { answerBilling = resolve }))
    vi.spyOn(liveBillingService, 'listPaidPlans').mockResolvedValue(livePlans)

    try {
      // Sign-in: a submitted store per the snapshot starts both reads and moves on.
      const user = useAuthStore.getState().user!
      await expect(resolveLandingPath(user, null, [{
        vendorId: 'test-vendor', name: undefined, status: 'ACTIVE',
        onboarding: { status: 'COMPLETED', description: null, nextStep: 11 },
      }])).resolves.toBe('/vendor')
      await import('@/modules/vendor/lib/onboarding-server-state')
      await import('@/modules/vendor/store/live-billing')
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      expect(readContext).toHaveBeenCalledTimes(1)
      expect(readSubscription).toHaveBeenCalledTimes(1)

      // The dashboard mounts while both are still in flight, and must join them.
      render(
        <MemoryRouter>
          <VendorAccountProvider>
            <LiveHeaderButton />
          </VendorAccountProvider>
        </MemoryRouter>,
      )
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      expect(readContext).toHaveBeenCalledTimes(1)

      await act(async () => { answerContext(billingContext('test-vendor', 1, 'Plan', 1)) })
      await waitFor(() => expect(screen.getByRole('link', { name: 'Shop plan' })).toBeTruthy())
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      expect(readContext).toHaveBeenCalledTimes(1)
      expect(readSubscription).toHaveBeenCalledTimes(1)

      await act(async () => { answerBilling({ kind: 'subscription', subscription: liveTrialSubscription() }) })
    } finally {
      resetLiveBilling()
      resetLiveBillingPlansForTests()
    }
  })
})

describe('VendorAccountProvider first render', () => {
  const resolved = mapVendorContext({
    data: {
      vendor_id: 'test-vendor', vendor_status: 'ACTIVE', approval_status: 'APPROVED',
      onboarding: { status: 'COMPLETED', next_step: 11 },
    },
  })

  beforeEach(() => {
    vi.stubEnv('VITE_USE_API', 'true')
    configureApiClient({ useApi: true })
  })

  afterEach(() => {
    // Drops the context, the per-resource entries and the units a test left behind.
    invalidateOnboardingResources()
    invalidateVendorContext()
    invalidateMeasurementCatalog()
  })

  function renderProvider() {
    return render(
      <MemoryRouter>
        <VendorAccountProvider>
          <AccountReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )
  }

  it('seeds from a context already in the context cache, with no request', async () => {
    const readContext = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(resolved)
    await loadVendorContext('test-vendor', (id) => vendorOnboardingService.getVendorContext(id))
    readContext.mockClear()

    renderProvider()

    expect(screen.getByLabelText('Account approval').textContent).toBe('APPROVED')
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(readContext).not.toHaveBeenCalled()
  })
})

describe('VendorAccountProvider while loading and after a failure', () => {
  it('shows the page loader while the context is read', () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockReturnValue(new Promise<never>(() => {}))
    render(<MemoryRouter><VendorAccountProvider><AccountReading /></VendorAccountProvider></MemoryRouter>)

    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy()
    expect(screen.queryByText('Loading your store…')).toBeNull()
    expect(screen.queryByLabelText('Account approval')).toBeNull()
  })

  it('shows the load error for a failed read, and Try again reads the context again', async () => {
    const readContext = vi.spyOn(vendorOnboardingService, 'getVendorContext')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValue(mapVendorContext({
        data: { vendor_id: 'test-vendor', vendor_status: 'ACTIVE', approval_status: 'APPROVED',
          onboarding: { status: 'COMPLETED', next_step: 11 } },
      }))
    render(<MemoryRouter><VendorAccountProvider><AccountReading /></VendorAccountProvider></MemoryRouter>)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Something went wrong')
    expect(screen.queryByText('Could not load your store')).toBeNull()
    expect(screen.queryByText('Network down')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect((await screen.findByLabelText('Account approval')).textContent).toBe('APPROVED')
    expect(readContext).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

function WorkspaceReading() {
  const { vendorId, mode, basePath, context, contextStale, refreshContext } = useVendorAccount()
  return (
    <>
      <output aria-label="Workspace vendor">{vendorId}</output>
      <output aria-label="Workspace mode">{mode}</output>
      <output aria-label="Workspace base path">{basePath}</output>
      <output aria-label="Workspace store name">{context.businessName}</output>
      <output aria-label="Workspace context stale">{contextStale ? 'yes' : 'no'}</output>
      <button onClick={() => { void refreshContext().catch(() => {}) }}>Refresh workspace</button>
    </>
  )
}

function storeContext(vendorId: string, businessName: string, revision = 1): VendorContext {
  const base = billingContext(vendorId, revision, 'Plan', 2)
  return { ...base, vendorId, businessName }
}

describe('VendorAccountProvider managed mode and workspace scope', () => {
  it('defaults to vendor mode and /vendor basePath for the signed-in vendor', async () => {
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(
      storeContext('test-vendor', 'Own Store'),
    )

    render(
      <MemoryRouter>
        <VendorAccountProvider>
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )

    expect((await screen.findByLabelText('Workspace vendor')).textContent).toBe('test-vendor')
    expect(screen.getByLabelText('Workspace mode').textContent).toBe('vendor')
    expect(screen.getByLabelText('Workspace base path').textContent).toBe('/vendor')
  })

  it('loads an explicit vendorId in managed mode for an admin-only session without mutating auth-store', async () => {
    useAuthStore.getState().applySession({
      token: 'admin-token',
      refreshToken: null,
      user: {
        id: 'admin-1',
        name: 'Platform Admin',
        email: 'admin@example.test',
        role: 'admin',
        roles: ['admin'],
        vendors: [],
      },
    })
    const read = vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(
      storeContext('42', 'Managed Market'),
    )

    render(
      <MemoryRouter>
        <VendorAccountProvider vendorId="42" mode="managed" basePath="/admin/stores/42">
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )

    expect((await screen.findByLabelText('Workspace store name')).textContent).toBe('Managed Market')
    expect(screen.getByLabelText('Workspace vendor').textContent).toBe('42')
    expect(screen.getByLabelText('Workspace mode').textContent).toBe('managed')
    expect(screen.getByLabelText('Workspace base path').textContent).toBe('/admin/stores/42')
    expect(read).toHaveBeenCalledWith('42')
    expect(useAuthStore.getState().user?.role).toBe('admin')
    expect(useAuthStore.getState().user?.vendorId).toBeUndefined()
  })

  it('isolates a dual-role admin+vendor session and preserves their vendor header hint in managed mode', async () => {
    useAuthStore.getState().applySession({
      token: 'dual-token',
      refreshToken: null,
      user: {
        id: 'dual-1',
        name: 'Dual Admin',
        email: 'dual@example.test',
        role: 'admin',
        roles: ['admin', 'vendor'],
        vendors: [{ vendorId: 'own-store' }],
        vendorId: 'own-store',
      },
    })
    // Seed the dual-role user's own vendor header hint before entering a managed store.
    await loadVendorContext('own-store', async () => storeContext('own-store', 'My Own Shop'))
    expect(readVendorHeaderHint('own-store')).not.toBeNull()

    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockResolvedValue(
      storeContext('42', 'Another Vendor Shop'),
    )

    render(
      <MemoryRouter>
        <VendorAccountProvider vendorId="42" mode="managed" basePath="/admin/stores/42">
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )

    expect((await screen.findByLabelText('Workspace store name')).textContent).toBe('Another Vendor Shop')
    expect(useAuthStore.getState().user?.role).toBe('admin')
    expect(useAuthStore.getState().user?.vendorId).toBe('own-store')
    expect(readVendorHeaderHint('own-store')).toMatchObject({ vendorId: 'own-store' })
    expect(readVendorHeaderHint('42')).toBeNull()
  })

  it('ignores a stale managed-store response when explicit vendorId changes mid-flight', async () => {
    useAuthStore.getState().applySession({
      token: 'admin-token',
      refreshToken: null,
      user: {
        id: 'admin-1',
        name: 'Platform Admin',
        email: 'admin@example.test',
        role: 'admin',
        roles: ['admin', 'vendor'],
        vendors: [{ vendorId: 'own-store' }],
        vendorId: 'own-store',
      },
    })
    let resolveFirst!: (context: VendorContext) => void
    let resolveSecond!: (context: VendorContext) => void
    vi.spyOn(vendorOnboardingService, 'getVendorContext').mockImplementation((id) =>
      id === '42'
        ? new Promise((resolve) => { resolveFirst = resolve })
        : new Promise((resolve) => { resolveSecond = resolve }),
    )

    const view = render(
      <MemoryRouter>
        <VendorAccountProvider vendorId="42" mode="managed" basePath="/admin/stores/42">
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )
    await waitFor(() => expect(resolveFirst).toBeTypeOf('function'))

    view.rerender(
      <MemoryRouter>
        <VendorAccountProvider vendorId="55" mode="managed" basePath="/admin/stores/55">
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )
    await waitFor(() => expect(resolveSecond).toBeTypeOf('function'))

    await act(async () => {
      resolveSecond(storeContext('55', 'Fresh Store'))
      resolveFirst(storeContext('42', 'Stale Store'))
    })

    expect((await screen.findByLabelText('Workspace store name')).textContent).toBe('Fresh Store')
    expect(screen.getByLabelText('Workspace vendor').textContent).toBe('55')
    expect(screen.getByLabelText('Workspace base path').textContent).toBe('/admin/stores/55')
    expect(screen.queryByText('Stale Store')).toBeNull()
  })

  it('refreshes the explicit managed store without checking auth-store.vendorId, and ignores stale refresh on vendor change', async () => {
    useAuthStore.getState().applySession({
      token: 'dual-token',
      refreshToken: null,
      user: {
        id: 'dual-1',
        name: 'Dual Admin',
        email: 'dual@example.test',
        role: 'admin',
        roles: ['admin', 'vendor'],
        vendors: [{ vendorId: 'own-store' }],
        vendorId: 'own-store',
      },
    })
    let resolveRefresh!: (context: VendorContext) => void
    vi.spyOn(vendorOnboardingService, 'getVendorContext')
      .mockResolvedValueOnce(storeContext('42', 'Before Refresh', 1))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRefresh = resolve }))
      .mockResolvedValueOnce(storeContext('55', 'Next Store', 1))

    const view = render(
      <MemoryRouter>
        <VendorAccountProvider vendorId="42" mode="managed" basePath="/admin/stores/42">
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )

    expect((await screen.findByLabelText('Workspace store name')).textContent).toBe('Before Refresh')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh workspace' }))
    await waitFor(() => expect(resolveRefresh).toBeTypeOf('function'))

    // Switch to another managed store while the first store's refresh is still in flight.
    view.rerender(
      <MemoryRouter>
        <VendorAccountProvider vendorId="55" mode="managed" basePath="/admin/stores/55">
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )
    expect((await screen.findByLabelText('Workspace store name')).textContent).toBe('Next Store')

    await act(async () => {
      resolveRefresh(storeContext('42', 'Stale Refreshed', 2))
    })

    expect(screen.getByLabelText('Workspace store name').textContent).toBe('Next Store')
    expect(screen.getByLabelText('Workspace context stale').textContent).toBe('no')
  })

  it('delegates managed-store errors (including status) to renderError without clearing admin session, and recovers on reload or store switch', async () => {
    useAuthStore.getState().applySession({
      token: 'admin-token',
      refreshToken: null,
      user: {
        id: 'admin-1',
        name: 'Platform Admin',
        email: 'admin@example.test',
        role: 'admin',
        roles: ['admin'],
        vendors: [],
      },
    })
    vi.spyOn(vendorOnboardingService, 'getVendorContext')
      .mockRejectedValueOnce(new ApiError('Forbidden', 403, null, '/v1/vendors/42/context', 'forbidden'))
      .mockResolvedValueOnce(storeContext('42', 'Recovered Store'))
      .mockResolvedValueOnce(storeContext('55', 'Second Store'))

    const renderError = ({ error, status, reload }: { error: string; status?: number; reload: () => void }) => (
      <div role="alert">
        <span>Status {status}: {error}</span>
        <button onClick={reload}>Retry store</button>
      </div>
    )

    const view = render(
      <MemoryRouter>
        <VendorAccountProvider vendorId="42" mode="managed" basePath="/admin/stores/42" renderError={renderError}>
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Status 403')
    expect(useAuthStore.getState().user?.role).toBe('admin')
    expect(useAuthStore.getState().token).toBe('admin-token')

    fireEvent.click(screen.getByRole('button', { name: 'Retry store' }))
    expect((await screen.findByLabelText('Workspace store name')).textContent).toBe('Recovered Store')

    view.rerender(
      <MemoryRouter>
        <VendorAccountProvider vendorId="55" mode="managed" basePath="/admin/stores/55" renderError={renderError}>
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )
    expect((await screen.findByLabelText('Workspace store name')).textContent).toBe('Second Store')
  })

  it('never falls back to the signed-in user store or onboarding when vendorId is missing in managed mode', () => {
    const read = vi.spyOn(vendorOnboardingService, 'getVendorContext')
    render(
      <MemoryRouter>
        <VendorAccountProvider
          mode="managed"
          basePath="/admin/stores"
          renderError={({ status }) => <div role="alert">Missing store ({status})</div>}
        >
          <WorkspaceReading />
        </VendorAccountProvider>
      </MemoryRouter>,
    )

    expect(screen.getByRole('alert').textContent).toContain('Missing store')
    expect(screen.queryByRole('link', { name: 'Set up your store' })).toBeNull()
    expect(read).not.toHaveBeenCalled()
  })
})
