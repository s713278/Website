// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import fixtures from '../../../../docs/examples/vendor-billing/mock-responses.json'
import { VendorAccountContext, type VendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { resetLiveBilling, resetLiveBillingPlansForTests } from '@/modules/vendor/store/live-billing'
import {
  ApiError, configureApiClient, liveBillingService, mapVendorContext, mapVendorPlan, type LiveSubscriptionRead, type VendorContext,
} from '@/shared/api'
import {
  liveActivatedSubscription, liveCancelledPaidSubscription, liveEarlyFeePaidSubscription, liveHaltedSubscription, liveHistoryEvent, livePaidSubscription, livePlans, liveStoppedHistory, liveStoppedSubscription,
  liveSubscribeResponse, liveTrialAutoPaySubscription, liveTrialSubscription,
} from '@/shared/api/fixtures/live-billing-wire'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { resetDemoState } from '@/shared/api/fixtures/demo-state'
import * as checkout from '@/shared/payments/razorpay-checkout'
import { CheckoutBeforeOpenError, type SubscriptionCheckoutResult } from '@/shared/payments/razorpay-checkout'
import { VendorPlanPage } from './VendorPlanPage'

beforeEach(() => { vi.stubEnv('VITE_USE_API', 'false'); configureApiClient({ useApi: false }) })
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers()
  resetDemoState(); useAuthStore.getState().clearSession(); resetLiveBilling(); resetLiveBillingPlansForTests()
})

function context(scenario: 'trial_active' | 'current_context', vendorId = 'vendor-1') {
  const fixture = fixtures.contexts[scenario]
  return mapVendorContext({ ...fixture, data: { ...fixture.data, vendor_id: vendorId } })
}

function accountFor(value: VendorContext, refreshContext: () => Promise<VendorContext> = vi.fn(async () => value)): VendorAccount {
  return {
    vendorId: value.vendorId, mode: 'vendor', basePath: '/vendor', context: value, storeState: 'OPEN', plan: mapVendorPlan(value),
    refreshContext, contextStale: false, reload: () => {},
  }
}

function show(account: VendorAccount) {
  return render(<VendorAccountContext.Provider value={account}><VendorPlanPage /></VendorAccountContext.Provider>, { wrapper: MemoryRouter })
}

/**
 * Plan as a production build loads it. `import.meta.env.DEV` is read when the module loads, so the
 * page, its account context and the demo billing state all come from freshly loaded modules.
 */
async function productionBuild() {
  vi.stubEnv('DEV', false)
  vi.resetModules()
  const [{ VendorPlanPage: Page }, { VendorAccountContext: Context }, api, dashboard] = await Promise.all([
    import('./VendorPlanPage'), import('@/modules/vendor/hooks/use-vendor-account'), import('@/shared/api'), import('@/shared/api/fixtures/vendor-dashboard'),
  ])
  return {
    demoContext: () => api.mapVendorContext(dashboard.demoVendorContext('vendor-1')),
    show: (account: VendorAccount) => render(<Context.Provider value={account}><Page /></Context.Provider>),
  }
}

const removedControls = ['Use local Razorpay Test Mode', 'Show a sample billing status']

describe('VendorPlanPage', () => {
  it('shows the Live Plan from the local Razorpay Test helper in development, with its scenario chips', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-29T22:04:16.169Z'))
    useAuthStore.getState().applySession({ token: 'test-token', refreshToken: null, user: {
      id: 'user-vendor-1', name: 'Test Vendor', email: 'vendor@example.test', role: 'vendor', roles: ['vendor'], vendors: [{ vendorId: 'vendor-1' }], vendorId: 'vendor-1',
    } })
    let subscription = liveTrialSubscription()
    const requests: Array<{ url: string; body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null })
      if (url.endsWith('/scenario')) subscription = liveStoppedSubscription()
      const data = url.endsWith('/subscription-plans') ? livePlans : url.endsWith('/history') ? [] : url.endsWith('/scenario') ? {}
        : url.endsWith('/simulation') ? { outcome: 'real', delay_ms: 5000 } : subscription
      return { ok: true, status: 200, json: async () => ({ success: true, status: 200, data }) }
    }))
    show(accountFor(context('trial_active')))
    expect(await screen.findByText('13')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pay ₹399 with Razorpay' })).toBeTruthy()
    const chips = within((await screen.findByText('Local Razorpay Test: choose a billing scenario')).parentElement!)
    await chips.findByRole('button', { name: 'Real Test Checkout' })
    expect(chips.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Free days', '3 days left', 'Free days end in 5 min', 'Free days over', 'Paid', 'Stopped', 'AutoPay off', 'Paid days over', 'Renewal retrying', 'Payment failed',
      'Real Test Checkout', 'Stay pending', 'Succeed in 5 s', 'Fail in 5 s', 'Deliver now: success', 'Deliver now: failure',
    ])
    for (const name of removedControls) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByText('Simulated billing')).toBeNull()

    fireEvent.click(chips.getByRole('button', { name: 'Stopped' }))
    expect(await screen.findByText('Plan stopped')).toBeTruthy()
    expect(requests).toContainEqual({ url: '/__local_vendor_billing_test/dev/vendors/vendor-1/scenario', body: { scenario: 'stopped' } })
    expect(chips.getByRole('button', { name: 'Stopped', pressed: true })).toBeTruthy()
  })

  it('keeps the demo billing panel in a production build, with no scenario chips', async () => {
    (await productionBuild()).show(accountFor(context('trial_active')))
    expect(await screen.findByText('Simulated billing')).toBeTruthy()
    expect(screen.queryByText('Local Razorpay Test: choose a billing scenario')).toBeNull()
    for (const name of removedControls) expect(screen.queryByRole('button', { name })).toBeNull()
  })

  describe('production demo build', () => {
    it('shows one billing membership with no usage against limits or competing Free/ACTIVE summary', async () => {
      (await productionBuild()).show(accountFor(context('trial_active')))
      expect(await screen.findByText('TRIAL')).toBeTruthy()
      expect(screen.queryByText('Usage against limits')).toBeNull()
      expect(screen.queryByText(/ of \d+ used/)).toBeNull()
      expect(screen.queryByText('Plan name')).toBeNull()
      expect(screen.queryByText('Free')).toBeNull()
    })

    it('cancels demo AutoPay on Plan through a confirmed simulated journey that keeps the trial expiry', async () => {
      const build = await productionBuild()
      const refreshContext = vi.fn(async () => build.demoContext())
      const initial = await refreshContext()
      build.show(accountFor(initial, refreshContext))
      fireEvent.click(await screen.findByRole('button', { name: 'Pay Now' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Simulate confirmation' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel AutoPay' }))
      const trialEnd = screen.getByText(/Trial access until/).textContent
      expect(screen.getByRole('group', { name: 'Confirm cancellation' }).textContent).toContain(trialEnd?.match(/until (.+ IST)/)?.[1])
      const reads = refreshContext.mock.calls.length
      fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' }))
      expect(await screen.findByText('Cancellation requested')).toBeTruthy()
      expect(refreshContext.mock.calls.length).toBeGreaterThan(reads)
      expect(screen.getByText('Simulated billing')).toBeTruthy()
      expect(screen.getByText('Simulated · cancellation progress')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Simulate cancellation confirmed' }))
      expect(await screen.findByText('Cancellation confirmed')).toBeTruthy()
      expect(screen.getByText(/Trial access until/).textContent).toBe(trialEnd)
      expect(screen.getByText('TRIAL')).toBeTruthy()
    })

    it('rejoins the demo trial on Plan after confirmed cancellation without a new trial', async () => {
      const build = await productionBuild()
      const refreshContext = vi.fn(async () => build.demoContext())
      build.show(accountFor(await refreshContext(), refreshContext))
      fireEvent.click(await screen.findByRole('button', { name: 'Pay Now' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Simulate confirmation' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel AutoPay' }))
      fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Simulate cancellation confirmed' }))
      await screen.findByText('Cancellation confirmed')
      const trialEnd = screen.getByText(/Trial access until/).textContent
      expect(screen.getByText(/sets up AutoPay again during your existing trial; it does not start a new trial/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Pay Now' }))
      await screen.findByText(/Simulated billing acknowledgement received/)
      expect(screen.queryByText('Cancellation confirmed')).toBeNull()
      expect(screen.getByText(/Trial access until/).textContent).toBe(trialEnd)
    })

  })

  describe('Live API', () => {
    /** 3:34 pm IST on 12 Oct. */
    const trialEnd = '2026-10-12T10:04:16.169Z'
    const daysBeforeEnd = (days: number) => new Date(Date.parse(trialEnd) - days * 24 * 60 * 60 * 1000)
    const trial = (): LiveSubscriptionRead => ({ kind: 'subscription', subscription: liveTrialSubscription() })

    function signIn(vendorId: string) {
      useAuthStore.getState().applySession({
        token: 'test-token', refreshToken: null,
        user: { id: `user-${vendorId}`, name: 'Test Vendor', email: 'vendor@example.test', role: 'vendor', roles: ['vendor'], vendors: [{ vendorId }], vendorId },
      })
    }

    /** Stubs both reads of the shared billing read, and Plan's history read; nothing reaches the dev backend. */
    function stubReads(
      subscription: (vendorId: string) => Promise<LiveSubscriptionRead>, plans: () => Promise<unknown> = async () => livePlans,
      history: () => Promise<unknown> = async () => [],
    ) {
      return {
        readSubscription: vi.spyOn(liveBillingService, 'readSubscription').mockImplementation((vendorId) => subscription(String(vendorId))),
        listPaidPlans: vi.spyOn(liveBillingService, 'listPaidPlans').mockImplementation(plans),
        readHistory: vi.spyOn(liveBillingService, 'readHistory').mockImplementation(history),
      }
    }

    function deferred<T>() {
      let resolve!: (value: T) => void
      const promise = new Promise<T>((res) => { resolve = res })
      return { promise, resolve }
    }

    const page = (vendorId: string) =>
      <VendorAccountContext.Provider value={accountFor(context('trial_active', vendorId))}><VendorPlanPage /></VendorAccountContext.Provider>

    beforeEach(() => {
      configureApiClient({ useApi: true })
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(daysBeforeEnd(12.5))
      signIn('vendor-1')
    })

    it('shows free days with the rounded-up count, the free days’ length and the sections, and Pay ₹399 with Razorpay as its only action', async () => {
      const reads = stubReads(async () => trial())
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('13')).toBeTruthy()
      expect(screen.getByText('Free days')).toBeTruthy()
      expect(screen.getByText('Your shop is live for 14 free days. After that, subscribe with Razorpay — ₹399 each month — to keep it open.')).toBeTruthy()
      expect(screen.getByText('Mithra Social Starter · ₹399 / month')).toBeTruthy()
      expect(screen.getByRole('region', { name: 'What you get' })).toBeTruthy()
      expect(screen.getByRole('region', { name: 'If you do not pay' })).toBeTruthy()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Pay ₹399 with Razorpay'])
      expect(screen.queryByText(/Opens Razorpay Checkout/)).toBeNull()
      expect(screen.queryByText('Local Razorpay Test: choose a billing scenario')).toBeNull()
      for (const name of removedControls) expect(screen.queryByRole('button', { name })).toBeNull()
      expect(reads.readSubscription).toHaveBeenCalledWith('vendor-1', expect.anything())
    })

    it('warns with 3 days left', async () => {
      vi.setSystemTime(daysBeforeEnd(2.5))
      stubReads(async () => trial())
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('3')).toBeTruthy()
      expect(screen.getByText('Pay ₹399 with Razorpay now so customers can still open your shop when free days end.')).toBeTruthy()
      expect(screen.getByText('days left')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Pay ₹399 with Razorpay' })).toBeTruthy()
    })

    it('says "day left" next to a count of 1', async () => {
      vi.setSystemTime(daysBeforeEnd(0.5))
      stubReads(async () => trial())
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('1')).toBeTruthy()
      expect(screen.getByText('day left')).toBeTruthy()
      expect(screen.queryByText('days left')).toBeNull()
    })

    it('shows free days while the payment is confirmed (row 7) with no action and no "If you do not pay"; Check again rereads, gaps K and C', async () => {
      const reads = stubReads(async () => ({ kind: 'subscription', subscription: liveTrialAutoPaySubscription() }))
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.')).toBeTruthy()
      expect(screen.getByText('Free days')).toBeTruthy()
      expect(screen.getByText('13')).toBeTruthy()
      expect(screen.getByText('Confirming your payment…')).toBeTruthy()
      expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Check again'])

      reads.readSubscription.mockImplementation(async () => ({ kind: 'subscription', subscription: livePaidSubscription() }))
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
      expect(await screen.findByText('Paid')).toBeTruthy()
      expect(screen.queryByText(/^Confirming your payment/)).toBeNull()
      expect(reads.readSubscription).toHaveBeenCalledTimes(2)
    })

    it('keeps row 7 neutral with 3 days or fewer left', async () => {
      vi.setSystemTime(daysBeforeEnd(0.5))
      stubReads(async () => ({ kind: 'subscription', subscription: liveTrialAutoPaySubscription() }))
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.')).toBeTruthy()
      expect(screen.getByText('1')).toBeTruthy()
      expect(screen.queryByText(/^Pay ₹399 with Razorpay now/)).toBeNull()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Check again'])
    })

    it('shows neither Set up AutoPay nor Turn off AutoPay in any Live state', async () => {
      const reads = [trial, (): LiveSubscriptionRead => ({ kind: 'subscription', subscription: liveTrialAutoPaySubscription() })]
      for (const [days, read] of [12.5, 2.5, -0.5].flatMap((days) => reads.map((read) => [days, read] as const))) {
        vi.setSystemTime(daysBeforeEnd(days))
        resetLiveBilling()
        stubReads(async () => read())
        const { container, unmount } = show(accountFor(context('trial_active', 'vendor-1')))
        expect(await screen.findAllByText(/^(Free days|Shop closed)$/)).toHaveLength(1)
        expect(container.textContent).not.toMatch(/Set up AutoPay|Turn off AutoPay|AutoPay on —/)
        unmount()
      }
    })

    it('shows Collecting with no action, no dates and no "If you do not pay"', async () => {
      vi.setSystemTime(daysBeforeEnd(-1))
      stubReads(async () => ({ kind: 'subscription', subscription: liveActivatedSubscription() }))
      const { container } = show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('Shop is open')).toBeTruthy()
      expect(screen.getByText('AutoPay on.')).toBeTruthy()
      expect(screen.getByRole('region', { name: 'What you get' })).toBeTruthy()
      expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
      expect(container.textContent).not.toMatch(/Oct/)
      expect(screen.queryAllByRole('button')).toEqual([])
    })

    it('shows Paid with the payment, the last paid day and next month’s charge, the "Stop the plan" section, and no "If you do not pay"', async () => {
      vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
      stubReads(async () => ({ kind: 'subscription', subscription: livePaidSubscription() }))
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('Shop is open')).toBeTruthy()
      expect(screen.getByText('Paid')).toBeTruthy()
      expect(screen.getByText('You paid ₹399 via Razorpay. Shop stays open until 12 Nov. Next month is another ₹399.')).toBeTruthy()
      expect(screen.getByRole('region', { name: 'What you get' })).toBeTruthy()
      expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
      expect(screen.getByRole('region', { name: 'Stop the plan' })).toBeTruthy()
      expect(screen.getByText('Stop any time. Your shop stays open until 12 Nov.')).toBeTruthy()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Stop the plan'])
    })

    it('shows Stopped with its days until P and no next-charge date, gap F', async () => {
      // 21 days before P; the stopped response still carries next_billing_at (13 Nov).
      vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
      stubReads(async () => ({ kind: 'subscription', subscription: liveStoppedSubscription() }))
      const { container } = show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('21')).toBeTruthy()
      expect(screen.getByText('Plan stopped')).toBeTruthy()
      expect(screen.getByText('You stopped the plan. Shop stays open until 12 Nov. Pay ₹399 with Razorpay if you want to keep it after that.')).toBeTruthy()
      expect(screen.getByRole('region', { name: 'If you do not pay' })).toBeTruthy()
      expect(container.textContent).not.toMatch(/Next ₹399/)
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Keep shop open · ₹399'])
      expect(screen.queryByRole('region', { name: 'Stop the plan' })).toBeNull()
    })

    it('shows Payment failed with its hidden shop, "If you do not pay" and Pay ₹399', async () => {
      vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
      stubReads(async () => ({ kind: 'subscription', subscription: liveHaltedSubscription() }))
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('Payment failed')).toBeTruthy()
      expect(screen.getByText('Shop is hidden')).toBeTruthy()
      expect(screen.getByText('Customers cannot see your shop. Pay ₹399 with Razorpay to open it again. Old orders are still here.')).toBeTruthy()
      expect(screen.getByRole('region', { name: 'If you do not pay' })).toBeTruthy()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Pay ₹399 with Razorpay'])
    })

    it('shows Shop closed once free days end without AutoPay, even while the status is still TRIAL_ACTIVE, gap J', async () => {
      vi.setSystemTime(daysBeforeEnd(-0.5))
      stubReads(async () => trial())
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('Shop closed')).toBeTruthy()
      expect(screen.getByText('Free days are over. Customers cannot see your shop. Pay ₹399 with Razorpay to open it again.')).toBeTruthy()
      expect(screen.getByRole('region', { name: 'If you do not pay' })).toBeTruthy()
      expect(screen.queryByText(/^Confirming your payment/)).toBeNull()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Pay ₹399 with Razorpay'])
    })

    it('shows Confirming once free days end before the payment is confirmed (row 8), with no Pay button, no Pay sentence and no "If you do not pay" but Check again, which rereads, gaps C and K', async () => {
      vi.setSystemTime(daysBeforeEnd(-0.5))
      const reads = stubReads(async () => ({ kind: 'subscription', subscription: liveTrialAutoPaySubscription() }))
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('Shop closed')).toBeTruthy()
      expect(screen.getByText('Free days are over. Customers cannot see your shop.')).toBeTruthy()
      expect(screen.getByText('Confirming your payment…')).toBeTruthy()
      expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Check again'])
      expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull()

      vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
      reads.readSubscription.mockImplementation(async () => ({ kind: 'subscription', subscription: livePaidSubscription() }))
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
      expect(await screen.findByText('Paid')).toBeTruthy()
      expect(screen.queryByText(/^Confirming your payment/)).toBeNull()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Stop the plan'])
      expect(reads.readSubscription).toHaveBeenCalledTimes(2)
      // The plans list is read once per page load; Check again rereads only the subscription.
      expect(reads.listPaidPlans).toHaveBeenCalledOnce()
    })

    describe('a payment the read reports authorized (requested latest_payment_status), with no hold, such as after a reload', () => {
      const waiting = 'Confirming your payment…'
      const authorized = { latest_payment_id: 'pay_FakePayment0001', latest_payment_status: 'authorized' }
      const inPaidDays = new Date('2026-10-22T18:30:00Z')
      const lapsed = new Date('2026-11-20T10:00:00Z')

      it.each([
        ['Free days as row 7', 'Free days', daysBeforeEnd(12.5), () => liveTrialSubscription(authorized), 'Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.'],
        ['3 days left as row 7', 'Free days', daysBeforeEnd(2.5), () => liveTrialSubscription(authorized), 'Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.'],
        ['Shop closed after free days as row 8', 'Shop closed', daysBeforeEnd(-0.5), () => liveTrialSubscription(authorized), 'Free days are over. Customers cannot see your shop.'],
        ['Shop closed after paid days as row 8b', 'Shop closed', lapsed, () => liveStoppedSubscription(authorized), 'Paid days are over. Customers cannot see your shop.'],
        ['Payment failed as row 8b', 'Shop closed', lapsed, () => liveHaltedSubscription(authorized), 'Paid days are over. Customers cannot see your shop.'],
        ['Stopped with no Keep shop open', 'Plan stopped', inPaidDays, () => liveStoppedSubscription(authorized), 'You stopped the plan. Shop stays open until 12 Nov.'],
        ['AutoPay off with no Keep shop open', 'AutoPay off', inPaidDays, () => liveCancelledPaidSubscription(authorized), 'AutoPay is off, so no more ₹399 is charged. Shop stays open until 12 Nov.'],
      ])('shows %s, with no action, no "If you do not pay" and Check again', async (_, eyebrow, now, subscription, body) => {
        vi.setSystemTime(now)
        stubReads(async () => ({ kind: 'subscription', subscription: subscription() }))
        show(accountFor(context('trial_active', 'vendor-1')))
        expect(await screen.findByText(body)).toBeTruthy()
        expect(screen.getByText(eyebrow)).toBeTruthy()
        expect(screen.getAllByText(waiting)).toHaveLength(1)
        expect(screen.queryByText(/Pay ₹399/)).toBeNull()
        expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Check again'])
      })

      it('shows Paid once Check again reads the payment captured', async () => {
        vi.setSystemTime(inPaidDays)
        const reads = stubReads(async () => ({ kind: 'subscription', subscription: liveStoppedSubscription(authorized) }))
        show(accountFor(context('trial_active', 'vendor-1')))
        expect(await screen.findByText(waiting)).toBeTruthy()
        reads.readSubscription.mockImplementation(async () => ({ kind: 'subscription', subscription: livePaidSubscription({ ...authorized, latest_payment_status: 'captured' }) }))
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
        expect(await screen.findByText('Paid')).toBeTruthy()
        expect(screen.queryByText(waiting)).toBeNull()
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Stop the plan'])
      })

      it.each([
        ['failed', { ...authorized, latest_payment_status: 'failed' }],
        ['captured', { ...authorized, latest_payment_status: 'captured' }],
        ['absent (today’s backend)', {}],
      ])('offers Pay as usual when the latest payment is %s, with no failure shown', async (_, latest) => {
        stubReads(async () => ({ kind: 'subscription', subscription: liveTrialSubscription(latest) }))
        show(accountFor(context('trial_active', 'vendor-1')))
        expect(await screen.findByText('13')).toBeTruthy()
        expect(screen.queryByText(waiting)).toBeNull()
        expect(screen.queryByRole('alert')).toBeNull()
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Pay ₹399 with Razorpay'])
      })
    })

    describe('Stop the plan', () => {
      const paid = (): LiveSubscriptionRead => ({ kind: 'subscription', subscription: livePaidSubscription() })
      const gapA = () => new ApiError('Internal server error', 500, null, '/v1/vendors/vendor-1/subscription/cancel', 'server')
      const gapAStopMessage = 'Couldn’t stop the plan right now. Try again later or contact support.'

      /** Opens the confirm step of Stop the plan and confirms it. */
      function stopThePlan() {
        fireEvent.click(screen.getByRole('button', { name: 'Stop the plan' }))
        fireEvent.click(screen.getByRole('button', { name: 'Yes, stop the plan' }))
      }

      it('stops the plan after its confirm step with one cancel call, showing Stopped with no reread', async () => {
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        const reads = stubReads(async () => paid())
        const cancel = vi.spyOn(liveBillingService, 'cancel').mockResolvedValue(liveStoppedSubscription())
        show(accountFor(context('trial_active', 'vendor-1')))
        fireEvent.click(await screen.findByRole('button', { name: 'Stop the plan' }))
        expect(screen.getByText('Stop the plan? No more ₹399 is charged. Your shop stays open until 12 Nov, then customers cannot see it.')).toBeTruthy()
        expect(cancel).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: 'Yes, stop the plan' }))
        expect(await screen.findByText('Plan stopped')).toBeTruthy()
        expect(screen.getByText('You stopped the plan. Shop stays open until 12 Nov. Pay ₹399 with Razorpay if you want to keep it after that.')).toBeTruthy()
        expect(screen.queryByRole('region', { name: 'Stop the plan' })).toBeNull()
        expect(cancel).toHaveBeenCalledOnce()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('makes no call when the vendor backs out of the confirm step', async () => {
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        stubReads(async () => paid())
        const cancel = vi.spyOn(liveBillingService, 'cancel')
        show(accountFor(context('trial_active', 'vendor-1')))
        fireEvent.click(await screen.findByRole('button', { name: 'Stop the plan' }))
        fireEvent.click(screen.getByRole('button', { name: 'Keep the plan' }))
        expect(screen.queryByText(/^Stop the plan\?/)).toBeNull()
        expect(screen.getByRole('button', { name: 'Stop the plan' })).toBeTruthy()
        expect(screen.getByText('Paid')).toBeTruthy()
        expect(cancel).not.toHaveBeenCalled()
      })

      it('shows gap A’s message for a 500 from Stop the plan, after one call, and keeps Paid', async () => {
        // The suite fakes only Date, and useFakeTimers() does not reinstall over it.
        vi.useRealTimers()
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        const reads = stubReads(async () => paid())
        const cancel = vi.spyOn(liveBillingService, 'cancel').mockRejectedValue(gapA())
        show(accountFor(context('trial_active', 'vendor-1')))
        await act(async () => { await vi.advanceTimersByTimeAsync(0) })
        stopThePlan()
        await act(async () => { await vi.advanceTimersByTimeAsync(0) })
        expect(screen.getByRole('alert').textContent).toBe(gapAStopMessage)
        expect(screen.getByText('Paid')).toBeTruthy()
        expect(screen.queryByText('Plan stopped')).toBeNull()
        await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
        expect(cancel).toHaveBeenCalledOnce()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('shows getErrorMessage for any other failure, after one call', async () => {
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        stubReads(async () => paid())
        const cancel = vi.spyOn(liveBillingService, 'cancel').mockRejectedValue(
          new ApiError('Subscription is not active.', 409, null, '/v1/vendors/vendor-1/subscription/cancel', 'client'))
        show(accountFor(context('trial_active', 'vendor-1')))
        await screen.findByRole('button', { name: 'Stop the plan' })
        stopThePlan()
        expect((await screen.findByRole('alert')).textContent).toBe('Subscription is not active.')
        expect(screen.getByText('Paid')).toBeTruthy()
        expect(cancel).toHaveBeenCalledOnce()
      })

      it('marks only Yes, stop the plan busy while the cancel call runs', async () => {
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        stubReads(async () => paid())
        let fail!: (error: unknown) => void
        vi.spyOn(liveBillingService, 'cancel').mockReturnValue(new Promise((_, reject) => { fail = reject }))
        show(accountFor(context('trial_active', 'vendor-1')))
        fireEvent.click(await screen.findByRole('button', { name: 'Stop the plan' }))
        expect(screen.getByRole('button', { name: 'Yes, stop the plan' }).hasAttribute('aria-busy')).toBe(false)
        fireEvent.click(screen.getByRole('button', { name: 'Yes, stop the plan' }))
        expect(screen.getByRole('button', { name: 'Yes, stop the plan' }).getAttribute('aria-busy')).toBe('true')
        expect(screen.getByRole('button', { name: 'Keep the plan' }).hasAttribute('aria-busy')).toBe(false)
        await act(async () => { fail(new ApiError('Subscription is not active.', 409, null, '/v1/vendors/vendor-1/subscription/cancel', 'client')) })
        expect((await screen.findByRole('alert')).textContent).toBe('Subscription is not active.')
        expect(screen.getByRole('button', { name: 'Yes, stop the plan' }).hasAttribute('aria-busy')).toBe(false)
        expect(screen.getByRole('button', { name: 'Keep the plan' }).hasAttribute('aria-busy')).toBe(false)
      })

      it('makes one call for a double click on Yes, stop the plan', async () => {
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        stubReads(async () => paid())
        const response = deferred<unknown>()
        const cancel = vi.spyOn(liveBillingService, 'cancel').mockReturnValue(response.promise)
        show(accountFor(context('trial_active', 'vendor-1')))
        fireEvent.click(await screen.findByRole('button', { name: 'Stop the plan' }))
        const confirm = screen.getByRole('button', { name: 'Yes, stop the plan' })
        fireEvent.click(confirm)
        fireEvent.click(confirm)
        await act(async () => { response.resolve(liveStoppedSubscription()) })
        expect(await screen.findByText('Plan stopped')).toBeTruthy()
        expect(cancel).toHaveBeenCalledOnce()
      })

      it('still shows a cancel response that lands after Plan unmounts in the shared read, with no error', async () => {
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        const reads = stubReads(async () => paid())
        const response = deferred<unknown>()
        vi.spyOn(liveBillingService, 'cancel').mockReturnValue(response.promise)
        const errors = vi.spyOn(console, 'error')
        const view = show(accountFor(context('trial_active', 'vendor-1')))
        await screen.findByRole('button', { name: 'Stop the plan' })
        stopThePlan()
        view.unmount()
        await act(async () => { response.resolve(liveStoppedSubscription()) })
        expect(errors).not.toHaveBeenCalled()
        // The remount's reread never lands, so Plan shows whatever the shared read holds.
        reads.readSubscription.mockReturnValue(new Promise(() => {}))
        show(accountFor(context('trial_active', 'vendor-1')))
        expect(screen.getByText('Plan stopped')).toBeTruthy()
        expect(screen.queryByText('Paid')).toBeNull()
        expect(screen.queryByRole('alert')).toBeNull()
      })

      it('ignores a cancel response that lands after a vendor switch', async () => {
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        stubReads((vendorId) => Promise.resolve(vendorId === 'vendor-1' ? paid() : { kind: 'not-live' }))
        const success = deferred<unknown>()
        vi.spyOn(liveBillingService, 'cancel').mockReturnValue(success.promise)
        const view = render(page('vendor-1'))
        await screen.findByRole('button', { name: 'Stop the plan' })
        stopThePlan()
        signIn('vendor-2')
        view.rerender(page('vendor-2'))
        expect(await screen.findByText('Free days start when your shop goes live.')).toBeTruthy()
        await act(async () => { success.resolve(liveStoppedSubscription()) })
        expect(screen.getByText('Free days start when your shop goes live.')).toBeTruthy()
        expect(screen.queryByText('Plan stopped')).toBeNull()
        expect(screen.queryByRole('alert')).toBeNull()
      })

      it('ignores a cancel failure that lands after a vendor switch', async () => {
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        stubReads((vendorId) => Promise.resolve(vendorId === 'vendor-1' ? paid() : { kind: 'not-live' }))
        let fail!: (error: unknown) => void
        vi.spyOn(liveBillingService, 'cancel').mockReturnValue(new Promise((_, reject) => { fail = reject }))
        const view = render(page('vendor-1'))
        await screen.findByRole('button', { name: 'Stop the plan' })
        stopThePlan()
        signIn('vendor-2')
        view.rerender(page('vendor-2'))
        expect(await screen.findByText('Free days start when your shop goes live.')).toBeTruthy()
        await act(async () => { fail(gapA()) })
        expect(screen.queryByRole('alert')).toBeNull()
      })
    })

    describe('Paid with the free days kept', () => {
      /** Gap K's requested read once the early first fee is captured: the paid month runs from T to 12 Nov. */
      const earlyPaid = (overrides: Record<string, unknown> = {}): LiveSubscriptionRead =>
        ({ kind: 'subscription', subscription: liveEarlyFeePaidSubscription(overrides) })
      const keptBody = 'You paid ₹399 via Razorpay. Shop stays open until 12 Nov. Next month is another ₹399.'
      const usualBody = 'You paid ₹399 via Razorpay. Shop stays open until 12 Nov. Next month is another ₹399.'
      /** Lets pending promises and timers due within `ms` run. */
      const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

      beforeEach(() => {
        // The suite fakes only Date, and useFakeTimers() does not reinstall over it.
        vi.useRealTimers()
        vi.useFakeTimers()
        vi.setSystemTime(daysBeforeEnd(10))
      })

      it('shows Paid with the free days kept, next month’s ₹399, the "Stop the plan" section and no "If you do not pay"', async () => {
        // Gap D: a later next_billing_at changes nothing shown.
        stubReads(async () => earlyPaid({ next_billing_at: '2026-11-13T10:04:16Z' }))
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText('Paid')).toBeTruthy()
        expect(screen.getByText('Shop is open')).toBeTruthy()
        expect(screen.getByText(keptBody)).toBeTruthy()
        expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
        expect(screen.getByRole('region', { name: 'Stop the plan' })).toBeTruthy()
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Stop the plan'])
        fireEvent.click(screen.getByRole('button', { name: 'Stop the plan' }))
        expect(screen.getByText('Stop the plan? No more ₹399 is charged. Your shop stays open until 12 Nov, then customers cannot see it.')).toBeTruthy()
      })

      it('rereads at T, so the card turns into the usual Paid wording at that moment, without a reload', async () => {
        vi.setSystemTime(daysBeforeEnd(2.5))
        const reads = stubReads(async () => earlyPaid())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText(keptBody)).toBeTruthy()
        await wait(Date.parse(trialEnd) - Date.now() - 1)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        expect(screen.getByText(keptBody)).toBeTruthy()
        await wait(1)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(screen.getByText(usualBody)).toBeTruthy()
        expect(screen.getByRole('region', { name: 'Stop the plan' })).toBeTruthy()
      })

      it.each([
        ['Stopped, gap A’s fixed shape', { cancel_at_period_end: true, next_billing_at: null }, 'Plan stopped', 'You stopped the plan. Shop stays open until 12 Nov. Pay ₹399 with Razorpay if you want to keep it after that.'],
        ['AutoPay off, from a backend that cancels at once', { status: 'CANCELLED', razorpay_status: 'cancelled', cancelled_at: '2026-10-02T10:05:00.20417Z' }, 'AutoPay off', 'AutoPay is off, so no more ₹399 is charged. Shop stays open until 12 Nov. Pay ₹399 with Razorpay if you want to keep it after that.'],
      ])('stops the plan from the variant to %s, keeping the free days and the paid month, with one cancel call and no reread', async (_, response, eyebrow, body) => {
        const reads = stubReads(async () => earlyPaid())
        const cancel = vi.spyOn(liveBillingService, 'cancel').mockResolvedValue(liveEarlyFeePaidSubscription(response))
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        fireEvent.click(screen.getByRole('button', { name: 'Stop the plan' }))
        fireEvent.click(screen.getByRole('button', { name: 'Yes, stop the plan' }))
        await wait()
        expect(screen.getByText(eyebrow)).toBeTruthy()
        expect(screen.getByText('41')).toBeTruthy()
        expect(screen.getByText(body)).toBeTruthy()
        expect(screen.queryByRole('region', { name: 'Stop the plan' })).toBeNull()
        await wait(60_000)
        expect(cancel).toHaveBeenCalledOnce()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('shows gap A’s message for a 500 from Stop the plan, after one call, and keeps the variant', async () => {
        const reads = stubReads(async () => earlyPaid())
        const cancel = vi.spyOn(liveBillingService, 'cancel')
          .mockRejectedValue(new ApiError('Internal server error', 500, null, '/v1/vendors/vendor-1/subscription/cancel', 'server'))
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        fireEvent.click(screen.getByRole('button', { name: 'Stop the plan' }))
        fireEvent.click(screen.getByRole('button', { name: 'Yes, stop the plan' }))
        await wait()
        expect(screen.getByRole('alert').textContent).toBe('Couldn’t stop the plan right now. Try again later or contact support.')
        expect(screen.getByText(keptBody)).toBeTruthy()
        expect(screen.queryByText('Plan stopped')).toBeNull()
        await wait(60_000)
        expect(cancel).toHaveBeenCalledOnce()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })
    })

    it('does not start Checkout when the plan details cannot be read', async () => {
      stubReads(async () => trial(), async () => [])
      const subscribed = vi.spyOn(liveBillingService, 'subscribe')
      show(accountFor(context('trial_active', 'vendor-1')))
      fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹399 with Razorpay' }))
      expect(await screen.findByText('Couldn’t read your shop plan. Try again in a moment.')).toBeTruthy()
      expect(subscribed).not.toHaveBeenCalled()
    })

    describe('Pay ₹399 with Razorpay during free days', () => {
      const payEarly = 'Pay ₹399 with Razorpay'
      const waiting = 'Confirming your payment…'
      /** Row 7: free days while Razorpay confirms the payment, in today's shape (gaps K and C). A Confirming view. */
      const confirmingFreeDays = (): LiveSubscriptionRead => ({ kind: 'subscription', subscription: liveTrialAutoPaySubscription() })
      /** Settled reads: Paid (row 3) and Collecting (row 3a). */
      const paid = (): LiveSubscriptionRead => ({ kind: 'subscription', subscription: livePaidSubscription() })
      const collecting = (): LiveSubscriptionRead => ({ kind: 'subscription', subscription: liveActivatedSubscription() })
      /** The handler's three values; every ID is a placeholder. */
      const callback = { razorpay_payment_id: 'pay_FakePayment0001', razorpay_subscription_id: 'sub_FakeAutoPay0001', razorpay_signature: 'fake_signature_0001' }
      const submitted = (): SubscriptionCheckoutResult => ({ status: 'submitted', callback: { ...callback } })
      const open = () => vi.spyOn(checkout, 'openSubscriptionCheckout')
      const subscribe = () => vi.spyOn(liveBillingService, 'subscribe').mockResolvedValue(liveSubscribeResponse())
      const confirm = () => vi.spyOn(liveBillingService, 'confirm')
      /** Lets pending promises and timers due within `ms` run. */
      const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      const button = () => screen.getByRole<HTMLButtonElement>('button', { name: payEarly })

      beforeEach(() => {
        // The suite fakes only Date, and useFakeTimers() does not reinstall over it.
        vi.useRealTimers()
        vi.useFakeTimers()
        vi.setSystemTime(daysBeforeEnd(12.5))
      })

      it.each([
        ['Free days', 12.5, 'Your shop is live for 14 free days. After that, subscribe with Razorpay — ₹399 each month — to keep it open.', paid, 'Paid'],
        ['3 days left', 2.5, 'Pay ₹399 with Razorpay now so customers can still open your shop when free days end.', collecting, 'AutoPay on.'],
      ])('from %s: subscribes, opens Checkout, confirms, shows row 7 at once, then polls every 5 s until a settled read', async (_, days, body, settled, settledText) => {
        vi.setSystemTime(daysBeforeEnd(days))
        const reads = stubReads(async () => trial())
        const subscribed = subscribe()
        const opened = open().mockResolvedValue(submitted())
        const confirmed = confirm().mockResolvedValue(null)
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText(body)).toBeTruthy()
        expect(screen.queryByText(/Opens Razorpay Checkout/)).toBeNull()
        fireEvent.click(button())
        await wait()
        expect(subscribed).toHaveBeenCalledExactlyOnceWith('vendor-1', 'MITHRA_SOCIAL_STARTER_MONTHLY')
        expect(opened).toHaveBeenCalledOnce()
        expect(opened.mock.calls[0][0]).toMatchObject({ keyId: 'rzp_test_FakeKey0001', subscriptionId: 'sub_FakeAutoPay0001' })
        expect(confirmed).toHaveBeenCalledExactlyOnceWith('vendor-1', callback)
        expect(subscribed.mock.invocationCallOrder[0]).toBeLessThan(opened.mock.invocationCallOrder[0])
        expect(opened.mock.invocationCallOrder[0]).toBeLessThan(confirmed.mock.invocationCallOrder[0])
        // Row 7 at once, before any read reports it: no action, no Pay sentence, no "If you do not pay".
        expect(screen.getByText('Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.')).toBeTruthy()
        expect(screen.getAllByText(waiting)).toHaveLength(1)
        expect(screen.queryByText(body)).toBeNull()
        expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
        expect(screen.getAllByRole('button').map((item) => item.textContent)).toEqual(['Check again'])
        expect(reads.readSubscription).toHaveBeenCalledOnce()

        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(screen.getAllByText(waiting)).toHaveLength(1)
        expect(screen.queryByRole('button', { name: payEarly })).toBeNull()

        // Row 7 is a Confirming view: its own status line is the waiting line, and the poll goes on.
        reads.readSubscription.mockResolvedValue(confirmingFreeDays())
        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        expect(screen.getByText('Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.')).toBeTruthy()
        expect(screen.getAllByText(waiting)).toHaveLength(1)
        expect(screen.getAllByRole('button').map((item) => item.textContent)).toEqual(['Check again'])
        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(4)

        reads.readSubscription.mockResolvedValue(settled())
        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(5)
        expect(screen.getByText(settledText)).toBeTruthy()
        expect(screen.queryByText(waiting)).toBeNull()
        expect(screen.queryByRole('button', { name: payEarly })).toBeNull()
        await wait(90_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(5)
        expect(screen.queryByRole('alert')).toBeNull()
      })

      it('marks only the pressed button busy: Pay while it subscribes, Try again and Check again while their own reread runs, and neither during a poll', async () => {
        const reads = stubReads(async () => trial())
        const response = deferred<unknown>()
        vi.spyOn(liveBillingService, 'subscribe').mockReturnValue(response.promise)
        open().mockResolvedValue(submitted())
        confirm().mockResolvedValue(null)
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(button().hasAttribute('aria-busy')).toBe(false)
        fireEvent.click(button())
        await wait()
        expect(button().getAttribute('aria-busy')).toBe('true')
        await act(async () => { response.resolve(liveSubscribeResponse()) })
        await wait()
        const checkAgain = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Check again' })
        const tryAgain = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Try again' })
        expect(checkAgain().hasAttribute('aria-busy')).toBe(false)

        // A poll that fails shows Try again; the next poll in flight marks neither button busy.
        const refused = () => new ApiError('Bad request', 400, null, '/v1/vendors/vendor-1/subscription', 'client')
        reads.readSubscription.mockRejectedValueOnce(refused())
        await wait(5_000)
        expect(screen.getByRole('alert').textContent).toBe('Bad request')
        let failPoll!: (error: unknown) => void
        reads.readSubscription.mockReturnValueOnce(new Promise((_, reject) => { failPoll = reject }))
        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        expect(checkAgain().disabled).toBe(true)
        expect(tryAgain().disabled).toBe(true)
        expect(checkAgain().hasAttribute('aria-busy')).toBe(false)
        expect(tryAgain().hasAttribute('aria-busy')).toBe(false)
        await act(async () => { failPoll(refused()) })
        await wait()
        expect(screen.getByRole('alert').textContent).toBe('Bad request')

        let poll = deferred<LiveSubscriptionRead>()
        reads.readSubscription.mockReturnValueOnce(poll.promise)
        fireEvent.click(tryAgain())
        await wait()
        expect(tryAgain().getAttribute('aria-busy')).toBe('true')
        expect(checkAgain().hasAttribute('aria-busy')).toBe(false)
        await act(async () => { poll.resolve(trial()) })
        await wait()
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()

        poll = deferred<LiveSubscriptionRead>()
        reads.readSubscription.mockReturnValueOnce(poll.promise)
        fireEvent.click(checkAgain())
        await wait()
        expect(checkAgain().getAttribute('aria-busy')).toBe('true')
        await act(async () => { poll.resolve(trial()) })
        await wait()
        expect(checkAgain().hasAttribute('aria-busy')).toBe(false)
      })

      /** Shows Plan, presses Pay ₹399 with Razorpay and lets Checkout submit, leaving Plan polling. */
      async function payDuringFreeDays() {
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        fireEvent.click(button())
        await wait()
      }

      it('stops polling after 90 s but keeps the hold: row 7 stays, with no action and Check again, until a settled read', async () => {
        const reads = stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue(submitted())
        confirm().mockResolvedValue(null)
        await payDuringFreeDays()
        await wait(85_000)
        expect(screen.queryByRole('button', { name: payEarly })).toBeNull()
        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(19)
        expect(screen.getByText(waiting)).toBeTruthy()
        await wait(60_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(19)
        expect(screen.getByText('Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.')).toBeTruthy()
        expect(screen.getAllByRole('button').map((item) => item.textContent)).toEqual(['Check again'])

        // An unchanged read does not end the hold.
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
        await wait()
        expect(reads.readSubscription).toHaveBeenCalledTimes(20)
        expect(screen.getAllByText(waiting)).toHaveLength(1)
        expect(screen.queryByRole('button', { name: payEarly })).toBeNull()

        // Row 7 does not end it either; its status line and Check again stand in for the waiting line.
        reads.readSubscription.mockResolvedValue(confirmingFreeDays())
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
        await wait()
        expect(screen.getByText('Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.')).toBeTruthy()
        expect(screen.getAllByText(waiting)).toHaveLength(1)
        expect(screen.getAllByRole('button', { name: 'Check again' })).toHaveLength(1)

        reads.readSubscription.mockResolvedValue(paid())
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
        await wait()
        expect(screen.getByText('Paid')).toBeTruthy()
        expect(screen.queryByText(waiting)).toBeNull()
        expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
      })

      it('keeps polling and holding when Free days turn into 3 days left, still shown as row 7', async () => {
        const reads = stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue(submitted())
        confirm().mockResolvedValue(null)
        // 2 s before the count rounds up to 3: the first poll read lands at 3 days left.
        vi.setSystemTime(daysBeforeEnd(3).getTime() - 2_000)
        await payDuringFreeDays()
        expect(screen.getByText('Free days')).toBeTruthy()
        expect(screen.getByText('4')).toBeTruthy()
        await wait(5_000)
        expect(screen.getByText('3')).toBeTruthy()
        expect(screen.queryByText(/^Pay ₹399 with Razorpay now/)).toBeNull()
        expect(screen.getByText('Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.')).toBeTruthy()
        expect(screen.getByText(waiting)).toBeTruthy()
        expect(screen.queryByRole('button', { name: payEarly })).toBeNull()
        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        expect(screen.queryByRole('button', { name: payEarly })).toBeNull()

        reads.readSubscription.mockResolvedValue(paid())
        await wait(5_000)
        expect(screen.getByText('Paid')).toBeTruthy()
        expect(screen.queryByText(waiting)).toBeNull()
        await wait(90_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(4)
      })

      it('keeps the hold after leaving Plan: back on Plan, row 7 shows with Check again and no action, with no poll', async () => {
        const reads = stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue(submitted())
        confirm().mockResolvedValue(null)
        await payDuringFreeDays()
        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        cleanup()
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        // Plan's mount read, which is unchanged.
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        expect(screen.getAllByText(waiting)).toHaveLength(1)
        expect(screen.getAllByRole('button').map((item) => item.textContent)).toEqual(['Check again'])
        await wait(60_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        expect(screen.queryByRole('button', { name: payEarly })).toBeNull()

        reads.readSubscription.mockResolvedValue(paid())
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
        await wait()
        expect(screen.getByText('Paid')).toBeTruthy()
        expect(screen.queryByText(waiting)).toBeNull()
      })

      it('ends the hold at a settled mount read after leaving Plan', async () => {
        const reads = stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue(submitted())
        confirm().mockResolvedValue(null)
        await payDuringFreeDays()
        cleanup()
        reads.readSubscription.mockResolvedValue(paid())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText('Paid')).toBeTruthy()
        expect(screen.queryByText(waiting)).toBeNull()
        expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
      })

      it.each([
        ['a reload, which starts a fresh store', () => resetLiveBilling()],
        ['sign-out', () => { useAuthStore.getState().clearSession(); signIn('vendor-1') }],
        ['a vendor change', () => { signIn('vendor-2'); signIn('vendor-1') }],
      ])('ends the hold on %s', async (_, change) => {
        stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue(submitted())
        confirm().mockResolvedValue(null)
        await payDuringFreeDays()
        expect(screen.getByText(waiting)).toBeTruthy()
        cleanup()
        act(change)
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText('13')).toBeTruthy()
        expect(screen.queryByText(waiting)).toBeNull()
        expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
        expect(button().disabled).toBe(false)
      })

      describe('a read reporting the payment failed (requested latest_payment_id and latest_payment_status)', () => {
        const paymentFailed = 'Payment failed. Try again.'
        /** Free days, with the read's latest payment; by default this payment, failed. */
        const reporting = (id: string = callback.razorpay_payment_id, status = 'failed'): LiveSubscriptionRead =>
          ({ kind: 'subscription', subscription: liveTrialSubscription({ latest_payment_id: id, latest_payment_status: status }) })

        /** Pays during free days, then lets the next poll read report this payment failed. */
        async function failAtPoll() {
          const reads = stubReads(async () => trial())
          const subscribed = subscribe()
          const opened = open().mockResolvedValue(submitted())
          confirm().mockResolvedValue(null)
          await payDuringFreeDays()
          expect(screen.getByText(waiting)).toBeTruthy()
          reads.readSubscription.mockResolvedValue(reporting())
          await wait(5_000)
          return { reads, subscribed, opened }
        }

        it('ends the hold at a poll read: the waiting line and the poll stop, Pay is back, and the failure shows under it', async () => {
          const { reads } = await failAtPoll()
          expect(screen.queryByText(waiting)).toBeNull()
          expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
          expect(button().disabled).toBe(false)
          expect(screen.getByRole('alert').textContent).toBe(paymentFailed)
          expect(button().parentElement?.contains(screen.getByRole('alert'))).toBe(true)
          // No help line between them: the alert is the very next element.
          expect(button().nextElementSibling).toBe(screen.getByRole('alert'))
          expect(screen.getByText('13')).toBeTruthy()
          await wait(90_000)
          expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        })

        it.each([
          ['another payment failed', () => reporting('pay_FakeOther0001')],
          ['this payment still authorized', () => reporting(callback.razorpay_payment_id, 'authorized')],
          ['no latest payment (today’s backend)', trial],
        ])('keeps the hold for a read with %s', async (_, read) => {
          const reads = stubReads(async () => trial())
          subscribe()
          open().mockResolvedValue(submitted())
          confirm().mockResolvedValue(null)
          await payDuringFreeDays()
          reads.readSubscription.mockResolvedValue(read())
          await wait(5_000)
          expect(reads.readSubscription).toHaveBeenCalledTimes(2)
          expect(screen.getByText(waiting)).toBeTruthy()
          expect(screen.queryByRole('button', { name: payEarly })).toBeNull()
          expect(screen.queryByRole('alert')).toBeNull()
          await wait(5_000)
          expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        })

        it('ends the hold at Check again after the poll, and at a focus reread', async () => {
          const reads = stubReads(async () => trial())
          subscribe()
          open().mockResolvedValue(submitted())
          confirm().mockResolvedValue(null)
          await payDuringFreeDays()
          await wait(90_000)
          reads.readSubscription.mockResolvedValue(reporting())
          fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
          await wait()
          expect(screen.queryByText(waiting)).toBeNull()
          expect(button().disabled).toBe(false)
          expect(screen.getByRole('alert').textContent).toBe(paymentFailed)

          // The next payment's failure, read on returning to the window after its poll.
          const next = { ...callback, razorpay_payment_id: 'pay_FakePayment0003' }
          open().mockResolvedValue({ status: 'submitted', callback: next })
          reads.readSubscription.mockResolvedValue(trial())
          fireEvent.click(button())
          await wait()
          expect(screen.getByText(waiting)).toBeTruthy()
          expect(screen.queryByRole('alert')).toBeNull()
          await wait(90_000)
          reads.readSubscription.mockResolvedValue(reporting(next.razorpay_payment_id))
          act(() => { window.dispatchEvent(new Event('focus')) })
          await wait()
          expect(screen.queryByText(waiting)).toBeNull()
          expect(button().disabled).toBe(false)
          expect(screen.getByRole('alert').textContent).toBe(paymentFailed)
        })

        it('clears the failure when Pay is pressed again, even if Checkout then closes', async () => {
          const { subscribed, opened } = await failAtPoll()
          opened.mockResolvedValue({ status: 'dismissed' })
          fireEvent.click(button())
          await wait()
          expect(subscribed).toHaveBeenCalledTimes(2)
          expect(screen.queryByRole('alert')).toBeNull()
          expect(button().disabled).toBe(false)
        })

        it('shows no failure after a reload, which starts a fresh store, even while the read still reports it', async () => {
          await failAtPoll()
          expect(screen.getByRole('alert').textContent).toBe(paymentFailed)
          cleanup()
          act(() => resetLiveBilling())
          show(accountFor(context('trial_active', 'vendor-1')))
          await wait()
          expect(screen.getByText('13')).toBeTruthy()
          expect(screen.queryByRole('alert')).toBeNull()
          expect(screen.queryByText(waiting)).toBeNull()
          expect(button().disabled).toBe(false)
        })
      })

      const badGateway = () => new ApiError('Bad gateway', 502, null, '/v1/vendors/vendor-1/subscription/confirm', 'server')
      const unavailable = () => new ApiError('Service unavailable', 503, null, '/v1/vendors/vendor-1/subscription/confirm', 'server')
      const offline = () => new ApiError('You appear to be offline. Check your connection and try again.', 0, null, '/v1/vendors/vendor-1/subscription/confirm', 'network')

      it('retries confirm at 5, 15 and 30 s after 502, 503 and network failures, while the poll runs', async () => {
        const reads = stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue(submitted())
        const confirmed = confirm().mockRejectedValueOnce(badGateway()).mockRejectedValueOnce(unavailable()).mockRejectedValueOnce(offline()).mockResolvedValue(null)
        await payDuringFreeDays()
        expect(confirmed).toHaveBeenCalledTimes(1)
        await wait(4_999)
        expect(confirmed).toHaveBeenCalledTimes(1)
        await wait(1)
        expect(confirmed).toHaveBeenCalledTimes(2)
        await wait(14_999)
        expect(confirmed).toHaveBeenCalledTimes(2)
        await wait(1)
        expect(confirmed).toHaveBeenCalledTimes(3)
        expect(reads.readSubscription).toHaveBeenCalledTimes(5)
        await wait(30_000)
        expect(confirmed).toHaveBeenCalledTimes(4)
        for (const call of confirmed.mock.calls) expect(call).toEqual(['vendor-1', callback])
        expect(screen.queryByRole('alert')).toBeNull()
        expect(screen.getByText(waiting)).toBeTruthy()
      })

      it('retries confirm at most 3 times, then shows the failure while the poll still runs', async () => {
        const reads = stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue(submitted())
        const confirmed = confirm().mockRejectedValue(badGateway())
        await payDuringFreeDays()
        await wait(50_000)
        expect(confirmed).toHaveBeenCalledTimes(4)
        expect(screen.getByRole('alert').textContent).toBe('Bad gateway')
        await wait(30_000)
        expect(confirmed).toHaveBeenCalledTimes(4)
        expect(reads.readSubscription).toHaveBeenCalledTimes(17)
        expect(screen.getByText(waiting)).toBeTruthy()
      })

      it.each([
        ['401', new ApiError('Invalid signature', 401, null, '/v1/vendors/vendor-1/subscription/confirm', 'unauthorized')],
        ['400', new ApiError('Subscription mismatch', 400, null, '/v1/vendors/vendor-1/subscription/confirm', 'validation')],
      ])('shows the could-not-confirm message for a confirm %s, with no retry, and keeps polling', async (_, failure) => {
        const reads = stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue(submitted())
        const confirmed = confirm().mockRejectedValue(failure)
        await payDuringFreeDays()
        expect(screen.getByRole('alert').textContent).toBe('We couldn’t confirm this payment here. If money was taken, it will show once Razorpay confirms it.')
        expect(screen.getByText(waiting)).toBeTruthy()
        reads.readSubscription.mockResolvedValue(paid())
        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(screen.getByText('Paid')).toBeTruthy()
        await wait(60_000)
        expect(confirmed).toHaveBeenCalledOnce()
      })

      it('shows getErrorMessage for a failed subscribe after one call, and opens no Checkout', async () => {
        const reads = stubReads(async () => trial())
        const subscribed = vi.spyOn(liveBillingService, 'subscribe').mockRejectedValue(
          new ApiError('Unable to create the subscription.', 500, null, '/v1/vendors/vendor-1/subscription', 'server'))
        const opened = open()
        await payDuringFreeDays()
        expect(screen.getByRole('alert').textContent).toBe('Unable to create the subscription.')
        expect(button().disabled).toBe(false)
        expect(screen.queryByText(waiting)).toBeNull()
        await wait(60_000)
        expect(subscribed).toHaveBeenCalledOnce()
        expect(opened).not.toHaveBeenCalled()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('says the free days are the same when a payment failed and Checkout was then closed, with no confirm', async () => {
        stubReads(async () => trial())
        subscribe()
        open().mockImplementation(async (_config, options) => {
          options?.onPaymentFailure?.('Your payment was declined by the bank.')
          return { status: 'dismissed' }
        })
        const confirmed = confirm()
        await payDuringFreeDays()
        expect(screen.getByRole('alert').textContent).toBe('The payment did not go through (Your payment was declined by the bank.). Nothing changed; your free days are the same.')
        expect(button().nextElementSibling).toBe(screen.getByRole('alert'))
        expect(screen.getByText('13')).toBeTruthy()
        expect(screen.queryByText(waiting)).toBeNull()
        expect(button().disabled).toBe(false)
        expect(confirmed).not.toHaveBeenCalled()
      })

      it('shows no notice, sends no confirm and does not poll when Checkout is dismissed', async () => {
        const reads = stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue({ status: 'dismissed' })
        const confirmed = confirm()
        await payDuringFreeDays()
        expect(screen.queryByRole('alert')).toBeNull()
        expect(screen.queryByText(waiting)).toBeNull()
        expect(button().disabled).toBe(false)
        await wait(30_000)
        expect(confirmed).not.toHaveBeenCalled()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('shows a Checkout script failure and lets the vendor try again', async () => {
        stubReads(async () => trial())
        const subscribed = subscribe()
        const opened = open().mockRejectedValueOnce(new CheckoutBeforeOpenError('Could not load Razorpay. Check your connection and try again.'))
          .mockResolvedValueOnce({ status: 'dismissed' })
        await payDuringFreeDays()
        expect(screen.getByRole('alert').textContent).toBe('Could not load Razorpay. Check your connection and try again.')
        expect(button().disabled).toBe(false)
        fireEvent.click(button())
        await wait()
        expect(subscribed).toHaveBeenCalledTimes(2)
        expect(opened).toHaveBeenCalledTimes(2)
        expect(screen.queryByRole('alert')).toBeNull()
      })

      it('subscribes once for a double click', async () => {
        stubReads(async () => trial())
        const response = deferred<unknown>()
        const subscribed = vi.spyOn(liveBillingService, 'subscribe').mockReturnValue(response.promise)
        const opened = open().mockResolvedValue({ status: 'dismissed' })
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        fireEvent.click(button())
        fireEvent.click(button())
        await act(async () => { response.resolve(liveSubscribeResponse()) })
        await wait()
        expect(subscribed).toHaveBeenCalledOnce()
        expect(opened).toHaveBeenCalledOnce()
      })

      it('stops the poll and confirm retries when Plan unmounts, with no errors from late answers', async () => {
        const reads = stubReads(async () => trial())
        subscribe()
        open().mockResolvedValue(submitted())
        const confirmed = confirm().mockRejectedValue(badGateway())
        const errors = vi.spyOn(console, 'error')
        await payDuringFreeDays()
        cleanup()
        // The poll, its cap and the wait before confirm's first retry are all gone.
        expect(vi.getTimerCount()).toBe(0)
        await wait(120_000)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        expect(confirmed).toHaveBeenCalledOnce()
        expect(errors).not.toHaveBeenCalled()
      })

      it('stops polling after a vendor switch and ignores the first vendor’s late confirm failure', async () => {
        const reads = stubReads((vendorId) => Promise.resolve(vendorId === 'vendor-1' ? trial() : { kind: 'not-live' }))
        subscribe()
        open().mockResolvedValue(submitted())
        let fail!: (error: unknown) => void
        vi.spyOn(liveBillingService, 'confirm').mockReturnValue(new Promise((_, reject) => { fail = reject }))
        const view = render(page('vendor-1'))
        await wait()
        fireEvent.click(button())
        await wait()
        expect(screen.getByText(waiting)).toBeTruthy()
        signIn('vendor-2')
        view.rerender(page('vendor-2'))
        await wait()
        expect(screen.getByText('Free days start when your shop goes live.')).toBeTruthy()
        await act(async () => { fail(new ApiError('Invalid signature', 401, null, '/v1/vendors/vendor-1/subscription/confirm', 'unauthorized')) })
        await wait(90_000)
        expect(reads.readSubscription.mock.calls.filter(([vendorId]) => vendorId === 'vendor-1')).toHaveLength(1)
        expect(screen.queryByText(waiting)).toBeNull()
        expect(screen.queryByRole('alert')).toBeNull()
      })

      it('opens no Checkout for a subscribe answer that lands after a vendor switch', async () => {
        stubReads((vendorId) => Promise.resolve(vendorId === 'vendor-1' ? trial() : { kind: 'not-live' }))
        const response = deferred<unknown>()
        vi.spyOn(liveBillingService, 'subscribe').mockReturnValue(response.promise)
        const opened = open()
        const view = render(page('vendor-1'))
        await wait()
        fireEvent.click(button())
        signIn('vendor-2')
        view.rerender(page('vendor-2'))
        await wait()
        await act(async () => { response.resolve(liveSubscribeResponse()) })
        await wait()
        expect(opened).not.toHaveBeenCalled()
        expect(screen.queryByRole('alert')).toBeNull()
      })
    })

    describe('Keep shop open and Pay ₹399', () => {
      const keepOpen = 'Keep shop open · ₹399'
      const pay = 'Pay ₹399 with Razorpay'
      const keepOpenWaiting = 'Confirming your payment…'
      const paymentWaiting = 'Confirming your payment…'
      /** 21 days before P: the last paid day is 12 Nov and P is IST midnight starting 13 Nov. */
      const inPaidDays = new Date('2026-10-22T18:30:00Z')
      /** A week after P and after the trial end. */
      const lapsed = new Date('2026-11-20T10:00:00Z')
      const callback = { razorpay_payment_id: 'pay_FakePayment0002', razorpay_subscription_id: 'sub_FakeRejoin0001', razorpay_signature: 'fake_signature_0002' }
      const read = (subscription: Record<string, unknown>): LiveSubscriptionRead => ({ kind: 'subscription', subscription })
      /** Paid again after paying to reopen: a new period from the payment. */
      const paidAgain = () => read(livePaidSubscription({
        razorpay_subscription_id: 'sub_FakeRejoin0001', current_period_start: '2026-11-20T10:05:02Z',
        current_period_end: '2026-12-19T18:30Z', next_billing_at: '2026-12-19T18:30Z', updated_at: '2026-11-20T10:05:05.10427Z',
      }))
      const subscribe = () => vi.spyOn(liveBillingService, 'subscribe').mockResolvedValue(liveSubscribeResponse({ razorpay_subscription_id: 'sub_FakeRejoin0001' }))
      const open = () => vi.spyOn(checkout, 'openSubscriptionCheckout')
      const confirm = () => vi.spyOn(liveBillingService, 'confirm')
      const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
      /** Rows 4 and 5, which offer Keep shop open: row, eyebrow and read. */
      const stoppedRows = [
        ['4, Stopped', 'Plan stopped', () => read(liveStoppedSubscription()), 'You stopped the plan.'],
        ['5, AutoPay off', 'AutoPay off', () => read(liveCancelledPaidSubscription()), 'AutoPay is off, so no more ₹399 is charged.'],
      ] as const

      beforeEach(() => {
        // The suite fakes only Date, and useFakeTimers() does not reinstall over it.
        vi.useRealTimers()
        vi.useFakeTimers()
      })

      /** Shows Plan at `now` on the stubbed read, then presses `action`. */
      async function press(now: Date, action: string) {
        vi.setSystemTime(now)
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        fireEvent.click(button(action))
        await wait()
      }

      it.each([
        ['Plan stopped', inPaidDays, keepOpen, () => read(liveStoppedSubscription())],
        ['AutoPay off', inPaidDays, keepOpen, () => read(liveCancelledPaidSubscription())],
        ['Payment failed', lapsed, pay, () => read(liveHaltedSubscription())],
        ['Shop closed', lapsed, pay, () => read(liveTrialSubscription())],
      ])('shows no help line under the %s action, and a failed payment’s alert directly follows it', async (_, now, action, current) => {
        stubReads(async () => current())
        subscribe()
        open().mockImplementation(async (_config, options) => {
          options?.onPaymentFailure?.('Your payment was declined by the bank.')
          return { status: 'dismissed' }
        })
        confirm()
        vi.setSystemTime(now)
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(button(action).nextElementSibling).toBeNull()
        expect(screen.queryByText(/Opens Razorpay Checkout|card or UPI|AutoPay charges/)).toBeNull()
        fireEvent.click(button(action))
        await wait()
        expect(button(action).nextElementSibling).toBe(screen.getByRole('alert'))
      })

      it.each(stoppedRows)('keeps the shop open from row %s: subscribe, Checkout, confirm, the confirming variant at once, then the poll until a settled read', async (_, eyebrow, stopped, reason) => {
        const reads = stubReads(async () => stopped())
        const subscribed = subscribe()
        const opened = open().mockResolvedValue({ status: 'submitted', callback: { ...callback } })
        const confirmed = confirm().mockResolvedValue(null)
        vi.setSystemTime(inPaidDays)
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText(eyebrow)).toBeTruthy()
        expect(screen.queryByText(/Opens Razorpay Checkout/)).toBeNull()
        fireEvent.click(button(keepOpen))
        await wait()
        expect(subscribed).toHaveBeenCalledExactlyOnceWith('vendor-1', 'MITHRA_SOCIAL_STARTER_MONTHLY')
        expect(opened.mock.calls[0][0]).toMatchObject({ keyId: 'rzp_test_FakeKey0001', subscriptionId: 'sub_FakeRejoin0001' })
        expect(confirmed).toHaveBeenCalledExactlyOnceWith('vendor-1', callback)
        expect(subscribed.mock.invocationCallOrder[0]).toBeLessThan(opened.mock.invocationCallOrder[0])
        expect(opened.mock.invocationCallOrder[0]).toBeLessThan(confirmed.mock.invocationCallOrder[0])
        // The confirming variant at once: same eyebrow and days, no Pay sentence, no action, no "If you do not pay".
        expect(screen.getByText(eyebrow)).toBeTruthy()
        expect(screen.getByText('21')).toBeTruthy()
        expect(screen.getByText(`${reason} Shop stays open until 12 Nov.`)).toBeTruthy()
        expect(screen.getAllByText(keepOpenWaiting)).toHaveLength(1)
        expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
        expect(screen.getAllByRole('button').map((item) => item.textContent)).toEqual(['Check again'])

        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(screen.queryByRole('button', { name: keepOpen })).toBeNull()
        // Gap E's fixed shape once the ₹399 is captured: ACTIVE, the flag false, P a month later.
        reads.readSubscription.mockResolvedValue(read(livePaidSubscription({
          razorpay_subscription_id: 'sub_FakeRejoin0001', current_period_start: '2026-11-12T18:30Z',
          current_period_end: '2026-12-12T18:30Z', next_billing_at: '2026-12-12T18:30Z', updated_at: '2026-10-22T18:31:40.52208Z',
        })))
        await wait(5_000)
        expect(screen.getByText('You paid ₹399 via Razorpay. Shop stays open until 12 Dec. Next month is another ₹399.')).toBeTruthy()
        expect(screen.queryByText(keepOpenWaiting)).toBeNull()
        await wait(90_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        expect(screen.queryByRole('alert')).toBeNull()
      })

      it.each([
        ['1, Payment failed', 'Payment failed', () => read(liveHaltedSubscription()), 'Paid days are over.'],
        ['6′, Shop closed after a stopped plan', 'Paid days are over.', () => read(liveStoppedSubscription()), 'Paid days are over.'],
        ['6′, Shop closed after AutoPay off', 'Paid days are over.', () => read(liveCancelledPaidSubscription()), 'Paid days are over.'],
        ['10, Shop closed after free days', 'Free days are over.', () => read(liveTrialSubscription()), 'Free days are over.'],
        ['11, Shop closed while paying again', 'Paid days are over.', () => read(liveHaltedSubscription({
          status: 'PAYMENT_PENDING', razorpay_subscription_id: 'sub_FakePayAgain0002', razorpay_status: 'created',
        })), 'Paid days are over.'],
      ])('pays ₹399 from row %s: subscribe, Checkout, confirm, Confirming at once, then the poll until a settled read', async (_, shown, closed, ended) => {
        const reads = stubReads(async () => closed())
        const subscribed = subscribe()
        const opened = open().mockResolvedValue({ status: 'submitted', callback: { ...callback } })
        const confirmed = confirm().mockResolvedValue(null)
        vi.setSystemTime(lapsed)
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText(new RegExp(shown))).toBeTruthy()
        expect(screen.queryByText(/Opens Razorpay Checkout/)).toBeNull()
        fireEvent.click(button(pay))
        await wait()
        expect(subscribed).toHaveBeenCalledExactlyOnceWith('vendor-1', 'MITHRA_SOCIAL_STARTER_MONTHLY')
        expect(opened).toHaveBeenCalledOnce()
        expect(confirmed).toHaveBeenCalledExactlyOnceWith('vendor-1', callback)
        expect(subscribed.mock.invocationCallOrder[0]).toBeLessThan(opened.mock.invocationCallOrder[0])
        expect(opened.mock.invocationCallOrder[0]).toBeLessThan(confirmed.mock.invocationCallOrder[0])
        // Confirming (rows 8 and 8b) at once: no Pay sentence, no action, no "If you do not pay".
        expect(screen.getByText('Shop closed')).toBeTruthy()
        expect(screen.getByText(`${ended} Customers cannot see your shop.`)).toBeTruthy()
        expect(screen.getAllByText(paymentWaiting)).toHaveLength(1)
        expect(screen.queryByText(/Pay ₹399/)).toBeNull()
        expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
        expect(screen.getAllByRole('button').map((item) => item.textContent)).toEqual(['Check again'])

        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(screen.queryByRole('button', { name: pay })).toBeNull()
        reads.readSubscription.mockResolvedValue(paidAgain())
        await wait(5_000)
        expect(screen.getByText('You paid ₹399 via Razorpay. Shop stays open until 19 Dec. Next month is another ₹399.')).toBeTruthy()
        expect(screen.queryByText(paymentWaiting)).toBeNull()
        expect(screen.queryByRole('button', { name: pay })).toBeNull()
        await wait(90_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
      })

      it('keeps the Pay ₹399 poll and hold through a Confirming read, showing only its status line and one Check again, until Paid', async () => {
        const reads = stubReads(async () => read(liveTrialSubscription()))
        subscribe()
        open().mockResolvedValue({ status: 'submitted', callback: { ...callback } })
        confirm().mockResolvedValue(null)
        await press(lapsed, pay)
        // Row 8b: Shop closed · Confirming payment…
        reads.readSubscription.mockResolvedValue(read(liveTrialAutoPaySubscription()))
        await wait(5_000)
        expect(screen.getAllByText(paymentWaiting)).toHaveLength(1)
        expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull()
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Check again'])
        await wait(5_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        await wait(80_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(19)
        await wait(60_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(19)
        expect(screen.getAllByText(paymentWaiting)).toHaveLength(1)
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Check again'])

        reads.readSubscription.mockResolvedValue(paidAgain())
        fireEvent.click(button('Check again'))
        await wait()
        expect(screen.getByText('You paid ₹399 via Razorpay. Shop stays open until 19 Dec. Next month is another ₹399.')).toBeTruthy()
        expect(screen.queryByText(paymentWaiting)).toBeNull()
        expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
      })

      it.each([
        ['Keep shop open, through Stopped turning into AutoPay off', inPaidDays, keepOpen, keepOpenWaiting, () => read(liveStoppedSubscription()),
          () => read(liveCancelledPaidSubscription()), 'AutoPay off', () => read(liveActivatedSubscription()), 'AutoPay on.'],
        ['Pay ₹399, through Payment failed turning into Shop closed while paying again (row 11)', lapsed, pay, paymentWaiting, () => read(liveHaltedSubscription()),
          () => read(liveHaltedSubscription({ status: 'PAYMENT_PENDING', razorpay_subscription_id: 'sub_FakePayAgain0002', razorpay_status: 'created' })),
          'Paid days are over.', paidAgain, 'You paid ₹399 via Razorpay. Shop stays open until 19 Dec. Next month is another ₹399.'],
      ])('holds %s, past the 90 s cap, until a settled read', async (_, now, action, waitingLine, before, after, shown, settled, settledText) => {
        const reads = stubReads(async () => before())
        subscribe()
        open().mockResolvedValue({ status: 'submitted', callback: { ...callback } })
        confirm().mockResolvedValue(null)
        await press(now, action)
        reads.readSubscription.mockResolvedValue(after())
        await wait(5_000)
        expect(screen.getByText(new RegExp(shown))).toBeTruthy()
        expect(screen.getByText(waitingLine)).toBeTruthy()
        expect(screen.queryByRole('button', { name: action })).toBeNull()
        await wait(85_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(19)
        expect(screen.getByText(waitingLine)).toBeTruthy()
        expect(screen.queryByRole('button', { name: action })).toBeNull()
        expect(button('Check again')).toBeTruthy()

        reads.readSubscription.mockResolvedValue(settled())
        fireEvent.click(button('Check again'))
        await wait()
        expect(screen.getByText(settledText)).toBeTruthy()
        expect(screen.queryByText(waitingLine)).toBeNull()
        expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
      })

      it.each(stoppedRows)('names the last paid day when Keep shop open is refused with a 409 from row %s, gap E, after one subscribe', async (_, eyebrow, stopped) => {
        const reads = stubReads(async () => stopped())
        const subscribed = vi.spyOn(liveBillingService, 'subscribe').mockRejectedValue(
          new ApiError('An active subscription already exists.', 409, null, '/v1/vendors/vendor-1/subscription', 'client'))
        const opened = open()
        await press(inPaidDays, keepOpen)
        expect(screen.getByRole('alert').textContent).toBe('Couldn’t start the payment right now. Your shop stays open until 12 Nov.')
        expect(screen.getByText(eyebrow)).toBeTruthy()
        expect(button(keepOpen).disabled).toBe(false)
        await wait(60_000)
        expect(subscribed).toHaveBeenCalledOnce()
        expect(opened).not.toHaveBeenCalled()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('shows the backend’s message when paying after the trial fails with a 500, gap I, after one subscribe', async () => {
        const reads = stubReads(async () => read(liveTrialSubscription()))
        const subscribed = vi.spyOn(liveBillingService, 'subscribe').mockRejectedValue(
          new ApiError('Unable to initiate subscription payment at this time.', 500, null, '/v1/vendors/vendor-1/subscription', 'server'))
        const opened = open()
        await press(lapsed, pay)
        expect(screen.getByRole('alert').textContent).toBe('Unable to initiate subscription payment at this time.')
        expect(screen.getByText('Shop closed')).toBeTruthy()
        expect(button(pay).disabled).toBe(false)
        await wait(60_000)
        expect(subscribed).toHaveBeenCalledOnce()
        expect(opened).not.toHaveBeenCalled()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('shows a 409 while paying to reopen with getErrorMessage, not the gap E message', async () => {
        stubReads(async () => read(liveHaltedSubscription()))
        vi.spyOn(liveBillingService, 'subscribe').mockRejectedValue(
          new ApiError('An active subscription already exists.', 409, null, '/v1/vendors/vendor-1/subscription', 'client'))
        await press(lapsed, pay)
        expect(screen.getByRole('alert').textContent).toBe('An active subscription already exists.')
      })

      it.each([
        ['Keep shop open', inPaidDays, keepOpen, () => read(liveStoppedSubscription()), 'Plan stopped',
          'The payment did not go through (Your payment was declined by the bank.). Nothing changed; the plan is still stopped.'],
        ['Pay ₹399', lapsed, pay, () => read(liveHaltedSubscription()), 'Payment failed',
          'The payment did not go through (Your payment was declined by the bank.). Nothing changed; your shop is still hidden.'],
      ])('words %s’s failed payment after Checkout closes, with the state unchanged and no confirm', async (_, now, action, current, eyebrow, message) => {
        const reads = stubReads(async () => current())
        subscribe()
        open().mockImplementation(async (_config, options) => {
          options?.onPaymentFailure?.('Your payment was declined by the bank.')
          return { status: 'dismissed' }
        })
        const confirmed = confirm()
        await press(now, action)
        expect(screen.getByRole('alert').textContent).toBe(message)
        expect(screen.getByText(eyebrow)).toBeTruthy()
        expect(button(action).disabled).toBe(false)
        expect(screen.queryByText(/^Confirming/)).toBeNull()
        await wait(30_000)
        expect(confirmed).not.toHaveBeenCalled()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it.each([
        ['Keep shop open', inPaidDays, keepOpen, () => read(liveStoppedSubscription())],
        ['Pay ₹399', lapsed, pay, () => read(liveHaltedSubscription())],
      ])('subscribes once for a double click on %s', async (_, now, action, current) => {
        stubReads(async () => current())
        const response = deferred<unknown>()
        const subscribed = vi.spyOn(liveBillingService, 'subscribe').mockReturnValue(response.promise)
        const opened = open().mockResolvedValue({ status: 'dismissed' })
        vi.setSystemTime(now)
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        fireEvent.click(button(action))
        fireEvent.click(button(action))
        await act(async () => { response.resolve(liveSubscribeResponse()) })
        await wait()
        expect(subscribed).toHaveBeenCalledOnce()
        expect(opened).toHaveBeenCalledOnce()
        expect(screen.queryByRole('alert')).toBeNull()
      })
    })

    describe('Staying current', () => {
      /** Lets pending promises and timers due within `ms` run. */
      const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      const focus = () => act(async () => { window.dispatchEvent(new Event('focus')) })
      const day = 24 * 60 * 60 * 1000
      /** Row 7: free days while the payment is confirmed. */
      const confirmingFreeDays = (): LiveSubscriptionRead => ({ kind: 'subscription', subscription: liveTrialAutoPaySubscription() })
      const keptFreeDays = 'Your shop is live free until 12 Oct, 3:34 pm. Your free days are kept.'
      /** How long a good read stays fresh: focus before then sends nothing. */
      const freshFor = 15 * 60 * 1000

      beforeEach(() => {
        // The suite fakes only Date, and useFakeTimers() does not reinstall over it.
        vi.useRealTimers()
        vi.useFakeTimers()
        vi.setSystemTime(daysBeforeEnd(12.5))
      })

      it('rereads the subscription, not the plans list, when the window regains focus once the read is 15 minutes old', async () => {
        const reads = stubReads(async () => trial())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText('13')).toBeTruthy()
        reads.readSubscription.mockImplementation(async () => confirmingFreeDays())
        await focus()
        await wait()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        await wait(freshFor - 1)
        await focus()
        await wait()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        expect(screen.getByText('13')).toBeTruthy()
        await wait(1)
        await focus()
        await wait()
        expect(screen.getByText(keptFreeDays)).toBeTruthy()
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(reads.listPaidPlans).toHaveBeenCalledOnce()
      })

      it('rereads at T, so free days turn into Shop closed at that moment', async () => {
        vi.setSystemTime(daysBeforeEnd(2.5))
        const reads = stubReads(async () => trial())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText('3')).toBeTruthy()
        await wait(Date.parse(trialEnd) - Date.now() - 1)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        expect(screen.getByText('3')).toBeTruthy()
        await wait(1)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(screen.getByText('Shop closed')).toBeTruthy()
        expect(screen.getByText('Free days are over. Customers cannot see your shop. Pay ₹399 with Razorpay to open it again.')).toBeTruthy()
      })

      it('rereads at T for row 7, so free days while the payment is confirmed turn into Confirming at that moment (row 8)', async () => {
        vi.setSystemTime(daysBeforeEnd(2.5))
        const reads = stubReads(async () => confirmingFreeDays())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText(keptFreeDays)).toBeTruthy()
        await wait(Date.parse(trialEnd) - Date.now() - 1)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        await wait(1)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(screen.getByText('Shop closed')).toBeTruthy()
        expect(screen.getByText('Free days are over. Customers cannot see your shop.')).toBeTruthy()
        expect(screen.getByText(/^Confirming your payment…/)).toBeTruthy()
        expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull()
      })

      it('rereads at a P 30 days away, beyond the longest browser timer, so Paid turns into Collecting at that moment', async () => {
        const paidThrough = Date.parse('2026-11-12T18:30Z')
        vi.setSystemTime(paidThrough - 30 * day)
        const reads = stubReads(async () => ({ kind: 'subscription', subscription: livePaidSubscription() }))
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText('Paid')).toBeTruthy()
        // A browser runs a timer set beyond about 24.8 days at once.
        await wait(25 * day)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        await wait(paidThrough - Date.now() - 1)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        expect(screen.getByText('Paid')).toBeTruthy()
        await wait(1)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        // Row 6: the renewal is being collected, so the shop stays open with no dates and nothing to pay.
        expect(screen.getByText('AutoPay on.')).toBeTruthy()
        expect(screen.getByText('Shop is open')).toBeTruthy()
        expect(screen.queryByText('Shop closed')).toBeNull()
        expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull()
        expect(screen.queryByRole('region', { name: 'If you do not pay' })).toBeNull()
      })

      it('rereads at P for a stopped plan, so it turns into Shop closed at that moment (row 6′)', async () => {
        const paidThrough = Date.parse('2026-11-12T18:30Z')
        vi.setSystemTime(paidThrough - 3 * day)
        const reads = stubReads(async () => ({ kind: 'subscription', subscription: liveStoppedSubscription() }))
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText('Plan stopped')).toBeTruthy()
        await wait(3 * day)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(screen.getByText('Shop closed')).toBeTruthy()
        expect(screen.getByText('Paid days are over. Customers cannot see your shop. Pay ₹399 with Razorpay to open it again.')).toBeTruthy()
      })

      const readFailure = (status: number, kind: 'server' | 'network', message = 'Something went wrong on our side. Please try again later.') =>
        new ApiError(message, status, null, '/v1/vendors/vendor-1/subscription', kind)
      const badGateway = () => readFailure(502, 'server')
      const unavailable = () => readFailure(503, 'server')
      const offline = () => readFailure(0, 'network', 'You appear to be offline. Check your connection and try again.')
      const notResponding = 'MithraDirect isn’t responding. Try again in a minute.'

      it('shows the plan skeleton under one status while the first read runs, not the logo loader', async () => {
        stubReads(() => new Promise(() => {}))
        const view = show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByRole('status', { name: 'Reading shop plan…' }).textContent).toBe('Reading shop plan…')
        expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull()
        expect(view.container.querySelector('[data-slot="page-loader"]')).toBeNull()
      })

      it('retries a read quietly 5, 15 and 30 s apart on 502, 503 and network failures, then says MithraDirect isn’t responding; Try again rereads', async () => {
        const reads = stubReads(async () => trial())
        reads.readSubscription.mockRejectedValueOnce(badGateway()).mockRejectedValueOnce(unavailable()).mockRejectedValueOnce(offline()).mockRejectedValueOnce(badGateway())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        expect(screen.getByRole('status').textContent).toBe('Reading shop plan…')
        await wait(4_999)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        await wait(1)
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        await wait(15_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        expect(screen.queryByRole('alert')).toBeNull()
        await wait(29_999)
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        expect(screen.getByRole('status').textContent).toBe('Reading shop plan…')
        await wait(1)
        expect(reads.readSubscription).toHaveBeenCalledTimes(4)
        expect(screen.getByRole('alert').textContent).toBe(notResponding)
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again'])
        await wait(60_000)
        expect(reads.readSubscription).toHaveBeenCalledTimes(4)

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        await wait()
        expect(reads.readSubscription).toHaveBeenCalledTimes(5)
        expect(screen.getByText('13')).toBeTruthy()
        expect(screen.queryByRole('alert')).toBeNull()
      })

      it('shows any other read failure at once through getErrorMessage, with no quiet retries', async () => {
        const reads = stubReads(async () => { throw readFailure(500, 'server', 'Billing is down for a moment.') })
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByRole('alert').textContent).toBe('Billing is down for a moment.')
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again'])
        await wait(60_000)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it.each([
        ['any other failure', () => readFailure(500, 'server', 'Billing is down for a moment.'), 0, 2, 'Billing is down for a moment.'],
        ['an outage, after its quiet retries', unavailable, 50_000, 5, notResponding],
      ])('keeps the last view on screen with the error line and Try again when a background reread hits %s', async (_, failure, retrying, calls, message) => {
        const reads = stubReads(async () => trial())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        reads.readSubscription.mockImplementation(async () => { throw failure() })
        await wait(freshFor)
        await focus()
        await wait(retrying)
        expect(reads.readSubscription).toHaveBeenCalledTimes(calls)
        expect(screen.getByRole('alert').textContent).toBe(message)
        expect(screen.getByText('13')).toBeTruthy()
        expect(screen.getByText('Free days')).toBeTruthy()
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again', 'Pay ₹399 with Razorpay'])

        reads.readSubscription.mockImplementation(async () => confirmingFreeDays())
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        await wait()
        expect(screen.getByText(keptFreeDays)).toBeTruthy()
        expect(screen.queryByRole('alert')).toBeNull()
      })

      it('keeps Confirming on screen when Check again fails', async () => {
        vi.setSystemTime(daysBeforeEnd(-0.5))
        const reads = stubReads(async () => confirmingFreeDays())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        reads.readSubscription.mockImplementation(async () => { throw readFailure(500, 'server', 'Billing is down for a moment.') })
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
        await wait()
        expect(screen.getByRole('alert').textContent).toBe('Billing is down for a moment.')
        expect(screen.getByText('Shop closed')).toBeTruthy()
        expect(screen.getByText(/^Confirming your payment…/)).toBeTruthy()
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again', 'Check again'])
      })

      it('rereads on neither focus nor T after unmount', async () => {
        vi.setSystemTime(daysBeforeEnd(2.5))
        const reads = stubReads(async () => trial())
        const { unmount } = show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        unmount()
        await focus()
        await wait(3 * day)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('stops a read’s quiet retries once nothing shows it, and reads afresh on return', async () => {
        const reads = stubReads(async () => { throw unavailable() })
        const { unmount } = show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        unmount()
        await wait(60_000)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
        reads.readSubscription.mockImplementation(async () => trial())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText('13')).toBeTruthy()
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
      })

      it('rereads on neither focus nor T after sign-out through clearSession', async () => {
        vi.setSystemTime(daysBeforeEnd(2.5))
        const reads = stubReads(async () => trial())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        act(() => { useAuthStore.getState().clearSession() })
        await wait()
        const signedOut = reads.readSubscription.mock.calls.length
        await focus()
        await wait(3 * day)
        expect(reads.readSubscription).toHaveBeenCalledTimes(signedOut)
      })

      it('never rereads the first vendor on focus or at its T after a vendor switch through applySession', async () => {
        vi.setSystemTime(daysBeforeEnd(2.5))
        // The second vendor's read never lands, so only the switch itself can clear the first vendor's timer.
        const reads = stubReads((vendorId) => vendorId === 'vendor-1' ? Promise.resolve(trial()) : new Promise(() => {}))
        const firstVendorReads = () => reads.readSubscription.mock.calls.filter(([vendorId]) => vendorId === 'vendor-1').length
        const view = render(page('vendor-1'))
        await wait()
        signIn('vendor-2')
        view.rerender(page('vendor-2'))
        await wait()
        expect(screen.getByRole('status').textContent).toBe('Reading shop plan…')
        const switched = firstVendorReads()
        await focus()
        await wait(3 * day)
        expect(firstVendorReads()).toBe(switched)
        expect(reads.readSubscription).toHaveBeenLastCalledWith('vendor-2', expect.anything())
      })
    })

    it('shows only the note for a shop that is not live', async () => {
      stubReads(async () => ({ kind: 'not-live' }))
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('Free days start when your shop goes live.')).toBeTruthy()
      expect(screen.queryByRole('region')).toBeNull()
      expect(screen.queryAllByRole('button')).toEqual([])
    })

    it('shows a failed read with Try again, which rereads', async () => {
      const reads = stubReads(async () => { throw new ApiError('Billing is down for a moment.', 500, null, '/v1/vendors/vendor-1/subscription', 'server') })
      show(accountFor(context('trial_active', 'vendor-1')))
      expect((await screen.findByRole('alert')).textContent).toBe('Billing is down for a moment.')
      expect(screen.queryByRole('region')).toBeNull()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again'])
      reads.readSubscription.mockImplementation(async () => trial())
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      expect(await screen.findByText('13')).toBeTruthy()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(reads.readSubscription).toHaveBeenCalledTimes(2)
    })

    it('takes the error path when only the plans list fails', async () => {
      stubReads(async () => trial(), async () => { throw new ApiError('Plans are unavailable.', 500, null, '/v1/subscription-plans', 'server') })
      show(accountFor(context('trial_active', 'vendor-1')))
      expect((await screen.findByRole('alert')).textContent).toBe('Plans are unavailable.')
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    })

    it('takes the error path for a response that matches no row', async () => {
      stubReads(async () => ({ kind: 'subscription', subscription: liveTrialSubscription({ status: 'SOMETHING_NEW' }) }))
      show(accountFor(context('trial_active', 'vendor-1')))
      expect((await screen.findByRole('alert')).textContent).toBe('Couldn’t read your shop plan. Try again in a moment.')
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    })

    it('rereads on mount, and a read landing after unmount raises no error', async () => {
      const first = deferred<LiveSubscriptionRead>()
      const reads = stubReads(() => first.promise)
      const errors = vi.spyOn(console, 'error')
      show(accountFor(context('trial_active', 'vendor-1'))).unmount()
      await act(async () => { first.resolve(trial()) })
      expect(errors).not.toHaveBeenCalled()
      reads.readSubscription.mockImplementation(async () => ({ kind: 'not-live' }))
      show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('Free days start when your shop goes live.')).toBeTruthy()
      expect(reads.readSubscription).toHaveBeenCalledTimes(2)
    })

    it('rereads the subscription on every open but the plans list once, and keeps Checkout off until the open’s read lands', async () => {
      const reads = stubReads(async () => trial())
      const { unmount } = show(accountFor(context('trial_active', 'vendor-1')))
      expect(await screen.findByText('13')).toBeTruthy()
      unmount()
      const reopened = deferred<LiveSubscriptionRead>()
      reads.readSubscription.mockImplementation(() => reopened.promise)
      show(accountFor(context('trial_active', 'vendor-1')))
      // The last view shows at once, but Checkout waits for this open's read.
      expect(screen.getByText('13')).toBeTruthy()
      expect((screen.getByRole('button', { name: 'Pay ₹399 with Razorpay' }) as HTMLButtonElement).disabled).toBe(true)
      expect(reads.readSubscription).toHaveBeenCalledTimes(2)
      await act(async () => { reopened.resolve(trial()) })
      expect((screen.getByRole('button', { name: 'Pay ₹399 with Razorpay' }) as HTMLButtonElement).disabled).toBe(false)
      expect(reads.listPaidPlans).toHaveBeenCalledOnce()
    })

    it('drops the first vendor’s late read after a vendor switch through applySession', async () => {
      const first = deferred<LiveSubscriptionRead>()
      stubReads((vendorId) => vendorId === 'vendor-1' ? first.promise : Promise.resolve({ kind: 'not-live' }))
      const view = render(page('vendor-1'))
      signIn('vendor-2')
      view.rerender(page('vendor-2'))
      expect(await screen.findByText('Free days start when your shop goes live.')).toBeTruthy()
      await act(async () => { first.resolve(trial()) })
      expect(screen.queryByText('Free days')).toBeNull()
      expect(screen.getByText('Free days start when your shop goes live.')).toBeTruthy()
    })

    it('reads again when a new session starts for the same vendor', async () => {
      const reads = stubReads(async () => trial())
      render(page('vendor-1'))
      expect(await screen.findByText('13')).toBeTruthy()
      act(() => { signIn('vendor-1') })
      expect(await screen.findByText('13')).toBeTruthy()
      expect(reads.readSubscription).toHaveBeenCalledTimes(2)
    })

    it('drops a read that lands after sign-out, so the next vendor never sees it', async () => {
      const first = deferred<LiveSubscriptionRead>()
      const second = deferred<LiveSubscriptionRead>()
      stubReads((vendorId) => vendorId === 'vendor-1' ? first.promise : second.promise)
      const view = render(page('vendor-1'))
      act(() => { useAuthStore.getState().clearSession() })
      await act(async () => { first.resolve(trial()) })
      signIn('vendor-2')
      view.rerender(page('vendor-2'))
      expect(screen.getByRole('status').textContent).toBe('Reading shop plan…')
      expect(screen.queryByText('Free days')).toBeNull()
      await act(async () => { second.resolve({ kind: 'not-live' }) })
      expect(screen.getByText('Free days start when your shop goes live.')).toBeTruthy()
    })

    describe('Payments you made', () => {
      /** Lets pending promises and timers due within `ms` run. */
      const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      const section = () => screen.getByRole('region', { name: 'Payments you made' })
      const rows = () => within(section()).queryAllByRole('listitem').map((row) => row.textContent)
      const charged = liveHistoryEvent('SUBSCRIPTION_CHARGED', {
        previous_status: 'ACTIVE', new_status: 'ACTIVE', external_payment_id: 'pay_FakeCharge0001', event_at: '2026-10-13T10:10:02.31872Z',
      })

      beforeEach(() => {
        // The suite fakes only Date, and useFakeTimers() does not reinstall over it.
        vi.useRealTimers()
        vi.useFakeTimers()
        vi.setSystemTime(daysBeforeEnd(12.5))
      })

      it('lists each event once, newest first, from "Free days started", with no amount the backend did not send', async () => {
        vi.setSystemTime(new Date('2026-10-15T06:00:00Z'))
        const reads = stubReads(async () => ({ kind: 'subscription', subscription: liveStoppedSubscription() }), undefined, async () => liveStoppedHistory())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getByText('You stopped the plan. Shop stays open until 12 Nov. Pay ₹399 with Razorpay if you want to keep it after that.')).toBeTruthy()
        expect(rows()).toEqual(['Plan stoppedYesterday', 'Payment received2 days ago', 'Free days started17 days ago'])
        expect(section().textContent).not.toMatch(/₹/)
        expect(reads.readHistory).toHaveBeenCalledExactlyOnceWith('vendor-1', expect.anything())
      })

      it('shows an amount only when the event carries one', async () => {
        vi.setSystemTime(new Date('2026-10-15T06:00:00Z'))
        stubReads(async () => ({ kind: 'subscription', subscription: livePaidSubscription() }), undefined, async () => [{ ...charged, amount: 399 }])
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(rows()).toEqual(['Payment received₹399 · 2 days ago', 'Free days started17 days ago'])
      })

      it('keeps a history failure inside the section, with its own Try again', async () => {
        const reads = stubReads(async () => trial(), undefined, async () => { throw new ApiError('History is unavailable.', 500, null, '/v1/vendors/vendor-1/subscription/history', 'server') })
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(screen.getAllByRole('alert')).toEqual([within(section()).getByRole('alert')])
        expect(within(section()).getByRole('alert').textContent).toBe('History is unavailable.')
        expect(screen.getByText('13')).toBeTruthy()
        expect(screen.getByRole('button', { name: 'Pay ₹399 with Razorpay' })).toBeTruthy()

        reads.readHistory.mockResolvedValue([])
        fireEvent.click(within(section()).getByRole('button', { name: 'Try again' }))
        await wait()
        expect(rows()).toEqual(['Free days started2 days ago'])
        expect(screen.queryByRole('alert')).toBeNull()
        expect(reads.readHistory).toHaveBeenCalledTimes(2)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('rereads the history after a successful cancel, which still needs no subscription reread', async () => {
        vi.setSystemTime(new Date('2026-10-22T18:30:00Z'))
        const reads = stubReads(async () => ({ kind: 'subscription', subscription: livePaidSubscription() }), undefined, async () => [charged])
        vi.spyOn(liveBillingService, 'cancel').mockResolvedValue(liveStoppedSubscription())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(rows()).toEqual(['Payment received10 days ago', 'Free days started25 days ago'])
        reads.readHistory.mockResolvedValue(liveStoppedHistory())
        fireEvent.click(screen.getByRole('button', { name: 'Stop the plan' }))
        fireEvent.click(screen.getByRole('button', { name: 'Yes, stop the plan' }))
        await wait()
        expect(rows()[0]).toBe('Plan stopped9 days ago')
        expect(reads.readHistory).toHaveBeenCalledTimes(2)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('rereads the history once confirm succeeds, before the next poll read', async () => {
        const reads = stubReads(async () => trial())
        vi.spyOn(liveBillingService, 'subscribe').mockResolvedValue(liveSubscribeResponse())
        vi.spyOn(checkout, 'openSubscriptionCheckout').mockResolvedValue({
          status: 'submitted', callback: { razorpay_payment_id: 'pay_FakePayment0001', razorpay_subscription_id: 'sub_FakeAutoPay0001', razorpay_signature: 'fake_signature_0001' },
        })
        const confirmed = deferred<unknown>()
        vi.spyOn(liveBillingService, 'confirm').mockReturnValue(confirmed.promise)
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        fireEvent.click(screen.getByRole('button', { name: 'Pay ₹399 with Razorpay' }))
        await wait()
        expect(reads.readHistory).toHaveBeenCalledOnce()
        await act(async () => { confirmed.resolve(null) })
        await wait()
        expect(reads.readHistory).toHaveBeenCalledTimes(2)
        expect(reads.readSubscription).toHaveBeenCalledOnce()
      })

      it('drops a history read that lands after a vendor switch', async () => {
        const first = deferred<unknown>()
        const reads = stubReads(async () => trial(), undefined, () => first.promise)
        const view = render(page('vendor-1'))
        await wait()
        expect(within(section()).getByRole('status').textContent).toBe('Reading payments…')
        reads.readHistory.mockResolvedValue([])
        act(() => { signIn('vendor-2') })
        view.rerender(page('vendor-2'))
        await wait()
        await act(async () => { first.resolve(liveStoppedHistory()) })
        expect(rows()).toEqual(['Free days started2 days ago'])
        expect(reads.readHistory).toHaveBeenLastCalledWith('vendor-2', expect.anything())
      })

      // TEMP(vendor-billing-reads): see docs/VENDOR_BILLING_READS_TARGET.md.
      it('rereads the history on focus only when the reread changed', async () => {
        const reads = stubReads(async () => trial())
        show(accountFor(context('trial_active', 'vendor-1')))
        await wait()
        expect(reads.readHistory).toHaveBeenCalledOnce()
        // Past the 15 minutes a good read stays fresh.
        await act(async () => { await vi.advanceTimersByTimeAsync(15 * 60 * 1000) })
        await act(async () => { window.dispatchEvent(new Event('focus')) })
        await wait()
        expect(reads.readSubscription).toHaveBeenCalledTimes(2)
        expect(reads.readHistory).toHaveBeenCalledOnce()

        reads.readSubscription.mockImplementation(async () => ({ kind: 'subscription', subscription: liveTrialAutoPaySubscription() }))
        await act(async () => { await vi.advanceTimersByTimeAsync(15 * 60 * 1000) })
        await act(async () => { window.dispatchEvent(new Event('focus')) })
        await wait()
        expect(reads.readSubscription).toHaveBeenCalledTimes(3)
        expect(reads.readHistory).toHaveBeenCalledTimes(2)
      })

      // TEMP(vendor-billing-reads): see docs/VENDOR_BILLING_READS_TARGET.md.
      describe('when Plan opens again', () => {
        /** Opens Plan, lets its reads land, and leaves it. */
        async function visit(vendorId = 'vendor-1') {
          const view = render(page(vendorId))
          await wait()
          view.unmount()
        }

        it('shows the last rows at once and reads no history when the subscription read is unchanged', async () => {
          vi.setSystemTime(new Date('2026-10-15T06:00:00Z'))
          const reads = stubReads(async () => ({ kind: 'subscription', subscription: liveStoppedSubscription() }), undefined, async () => liveStoppedHistory())
          await visit()
          render(page('vendor-1'))
          expect(rows()).toEqual(['Plan stoppedYesterday', 'Payment received2 days ago', 'Free days started17 days ago'])
          expect(within(section()).queryByRole('status')).toBeNull()
          await wait()
          expect(reads.readSubscription).toHaveBeenCalledTimes(2)
          expect(reads.readHistory).toHaveBeenCalledOnce()
          expect(rows()).toHaveLength(3)
        })

        it('reads the history once when the subscription read changed', async () => {
          const reads = stubReads(async () => trial())
          await visit()
          reads.readSubscription.mockImplementation(async () => ({ kind: 'subscription', subscription: liveTrialAutoPaySubscription() }))
          render(page('vendor-1'))
          await wait()
          expect(reads.readSubscription).toHaveBeenCalledTimes(2)
          expect(reads.readHistory).toHaveBeenCalledTimes(2)
        })

        it('reads the history again after a failed history read, which is never kept', async () => {
          const reads = stubReads(async () => trial(), undefined, async () => { throw new ApiError('History is unavailable.', 500, null, '/v1/vendors/vendor-1/subscription/history', 'server') })
          await visit()
          reads.readHistory.mockResolvedValue([])
          render(page('vendor-1'))
          await wait()
          expect(reads.readHistory).toHaveBeenCalledTimes(2)
          expect(rows()).toEqual(['Free days started2 days ago'])
        })

        it('reads its own history after a vendor switch or a sign-out, never the last vendor\'s', async () => {
          const reads = stubReads(async () => trial(), undefined, async () => [])
          await visit('vendor-1')
          act(() => { signIn('vendor-2') })
          await visit('vendor-2')
          expect(reads.readHistory).toHaveBeenLastCalledWith('vendor-2', expect.anything())
          act(() => { useAuthStore.getState().clearSession(); signIn('vendor-1') })
          await visit('vendor-1')
          expect(reads.readHistory.mock.calls.map(([vendorId]) => vendorId)).toEqual(['vendor-1', 'vendor-2', 'vendor-1'])
        })
      })
    })
  })
})
