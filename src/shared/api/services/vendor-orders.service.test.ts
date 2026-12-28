import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeliveryStatus } from '@/modules/vendor/types/dashboard'
import { resetDemoState } from '../fixtures/demo-state'
import { isLiveApi } from '../mode'
import { BEARER, installFakeApi, signIn, uninstallFakeApi } from '@/test/fake-api'

/**
 * The refusal path, which is the point of this service.
 *
 * `POST /v1/vendors/{v}/orders/bulk-status-update` answers an illegal transition with
 * **HTTP 200**, `success: true`, and `success_count: 0`. Nothing in the transport layer can
 * see that as a failure — `assertApiSuccess` passes, no interceptor fires — so if this
 * service does not inspect the body, the advance button reports a silent no-op as a success.
 * That was the live behaviour before this file existed.
 *
 * The mode is forced live because the demo branch never issues a request, and the API
 * axios adapter is faked so the test owns every response body.
 */

vi.mock('../mode', () => ({ isLiveApi: vi.fn(() => true) }))

const { ApiError } = await import('@mithra/api-client')
const {
  advanceVendorOrder,
  cancelVendorOrder,
  getVendorOrder,
  isOrderTransitionRefused,
  listVendorOrders,
  setVendorOrderPaymentStatus,
} = await import('./vendor-orders.service')
const { readPaidOrders, recordPaidOrder } = await import('./paid-orders-store')

/** The exact envelope the deployed API returns for a refused transition. */
function refusal(orderId: number) {
  return {
    timestamp: '2026-09-06T10:00:00Z',
    success: true,
    status: 200,
    data: {
      success_count: 0,
      failed_orders: [{ order_id: orderId, reason: 'Please check the input request and try again.' }],
    },
  }
}

/**
 * A Map-backed `localStorage`, because the payment record is a browser store and these
 * suites run in the node environment. Rebuilt per test so no record leaks between them.
 */
function stubStorage() {
  const entries = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
  vi.stubGlobal('localStorage', localStorage)
  vi.stubGlobal('window', { localStorage })
  return entries
}

let browserStorage: Map<string, string>
let server: ReturnType<typeof installFakeApi>

beforeEach(() => {
  vi.mocked(isLiveApi).mockReturnValue(true)
  resetDemoState()
  server = installFakeApi()
  browserStorage = stubStorage()
})

afterEach(() => {
  uninstallFakeApi()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('advanceVendorOrder', () => {
  it('rejects an HTTP 200 that moved nothing', async () => {
    server.post.mockResolvedValue(refusal(1931))

    await expect(advanceVendorOrder(262, '1931', 'SCHEDULED', 'IN_PROCESS')).rejects.toSatisfy(
      isOrderTransitionRefused,
    )
  })

  it('does not repeat the backend reason, which is the same sentence for every refusal', async () => {
    server.post.mockResolvedValue(refusal(1931))

    const error = await advanceVendorOrder(262, '1931', 'SCHEDULED', 'IN_PROCESS').catch(
      (thrown: unknown) => thrown,
    )

    expect(isOrderTransitionRefused(error)).toBe(true)
    expect((error as Error).message).not.toContain('Please check the input request')
    // Carried for logs, deliberately not for display.
    expect((error as { backendReason: string | null }).backendReason).toBe(
      'Please check the input request and try again.',
    )
  })

  it('rejects a response it cannot read rather than assuming the write landed', async () => {
    server.post.mockResolvedValue({ data: {} })

    await expect(advanceVendorOrder(262, '1931', 'IN_PROCESS', 'SHIPPED')).rejects.toSatisfy(
      isOrderTransitionRefused,
    )
  })

  it('resolves when the store reports the order actually moved', async () => {
    server.post.mockResolvedValue({ data: { success_count: 1, failed_orders: [] } })

    await expect(advanceVendorOrder(262, '1931', 'SCHEDULED', 'IN_PROCESS')).resolves.toBeUndefined()
    expect(server.post).toHaveBeenCalledTimes(1)
    expect(server.post).toHaveBeenCalledWith('/v1/vendors/262/orders/bulk-status-update', {
      order_ids: [1931], new_status: 'IN_PROCESS',
    })
  })

  it('posts one id in the shape the endpoint accepts', async () => {
    server.post.mockResolvedValue({ data: { success_count: 1 } })

    await advanceVendorOrder(262, '1931', 'PENDING', 'SCHEDULED')

    // `order_status` instead of `new_status` is a 400, and the ids are numbers.
    expect(server.post).toHaveBeenCalledWith('/v1/vendors/262/orders/bulk-status-update', {
      order_ids: [1931],
      new_status: 'SCHEDULED',
    })
  })

  it('waits for each hop before confirming a legacy new order', async () => {
    let finishFirst!: (value: unknown) => void
    server.post.mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve }))
      .mockResolvedValueOnce({ data: { success_count: 1 } })

    const advancing = advanceVendorOrder(262, '1931', 'PENDING', 'IN_PROCESS')
    await vi.waitFor(() => expect(server.post).toHaveBeenCalledTimes(1))
    expect(server.post.mock.calls[0][1]).toEqual({ order_ids: [1931], new_status: 'SCHEDULED' })
    finishFirst({ data: { success_count: 1 } })
    await advancing
    expect(server.post).toHaveBeenCalledTimes(2)
    expect(server.post.mock.calls[1][1]).toEqual({ order_ids: [1931], new_status: 'IN_PROCESS' })
  })

  it('stops after a refusal on the first hop', async () => {
    server.post.mockResolvedValue(refusal(1931))
    await expect(advanceVendorOrder(262, '1931', 'PENDING', 'IN_PROCESS')).rejects.toSatisfy(
      isOrderTransitionRefused,
    )
    expect(server.post).toHaveBeenCalledTimes(1)
  })

  it.each(['refusal', 'transport'])('carries partial progress after a second-hop %s failure', async (failure) => {
    server.post.mockResolvedValueOnce({ data: { success_count: 1 } })
    if (failure === 'refusal') server.post.mockResolvedValueOnce(refusal(1931))
    else server.post.mockRejectedValueOnce(new Error('Network down'))

    await expect(advanceVendorOrder(262, '1931', 'PENDING', 'IN_PROCESS')).rejects.toMatchObject({
      reachedStatus: 'SCHEDULED',
      requestedStatus: 'IN_PROCESS',
    })
    expect(server.post).toHaveBeenCalledTimes(2)
  })

})

describe('advanceVendorOrder in demo mode', () => {
  beforeEach(() => {
    vi.mocked(isLiveApi).mockReturnValue(false)
    vi.useFakeTimers()
  })

  it('visits the intermediate state and remains pending until both hops finish', async () => {
    let finished = false
    const advancing = advanceVendorOrder(262, '4021', 'PENDING', 'IN_PROCESS').then(() => {
      finished = true
    })
    const intermediate = getVendorOrder(262, '4021')
    await vi.advanceTimersByTimeAsync(150)
    expect((await intermediate)?.deliveryStatus).toBe('SCHEDULED')
    expect(finished).toBe(false)
    await vi.advanceTimersByTimeAsync(150)
    await advancing
    const final = getVendorOrder(262, '4021')
    await vi.runAllTimersAsync()
    expect((await final)?.deliveryStatus).toBe('IN_PROCESS')
    expect(server.post).not.toHaveBeenCalled()
    expect(server.get).not.toHaveBeenCalled()
  })

  it('confirms an ordinary new order in one hop', async () => {
    const advancing = advanceVendorOrder(262, '4020', 'SCHEDULED', 'IN_PROCESS')
    await vi.advanceTimersByTimeAsync(150)
    await advancing
    const final = getVendorOrder(262, '4020')
    await vi.runAllTimersAsync()
    expect((await final)?.deliveryStatus).toBe('IN_PROCESS')
  })
})

describe.each([true, false])('advanceVendorOrder with live mode %s', (live) => {
  beforeEach(() => {
    vi.mocked(isLiveApi).mockReturnValue(live)
    vi.useFakeTimers()
  })

  it('refuses a hop that skips the actual order state, even when the caller is stale', async () => {
    server.post.mockResolvedValue(refusal(4021))
    // This fixture is PENDING. A caller claiming IN_PROCESS must not bypass the actual
    // order's one-hop rule, which the live endpoint enforces against its own stored state.
    const rejected = expect(
      advanceVendorOrder(262, '4021', 'IN_PROCESS', 'SHIPPED'),
    ).rejects.toSatisfy(isOrderTransitionRefused)
    await vi.runAllTimersAsync()
    await rejected
    if (live) expect(server.post).toHaveBeenCalledTimes(1)
    else {
      const unchanged = getVendorOrder(262, '4021')
      await vi.runAllTimersAsync()
      expect((await unchanged)?.deliveryStatus).toBe('PENDING')
      expect(server.post).not.toHaveBeenCalled()
    }
  })

  it.each<DeliveryStatus>(['PENDING', 'CANCELLED'])('refuses destination %s before any write', async (target) => {
    const rejected = expect(
      advanceVendorOrder(262, '4021', 'PENDING', target),
    ).rejects.toSatisfy(isOrderTransitionRefused)
    await vi.runAllTimersAsync()
    await rejected
    expect(server.post).not.toHaveBeenCalled()
  })
})

describe('cancelVendorOrder', () => {
  it('uses its own endpoint and camelCase key, never the bulk one', async () => {
    // `CANCELLED` is in the bulk endpoint's declared enum but returns 417 with a rolled-back
    // transaction, and `cancel_reason` in snake_case is a 400. Both spellings have burned
    // someone already.
    server.patch.mockResolvedValue({ data: 'Order cancelled successfully.' })

    await cancelVendorOrder(262, '1931', 'Out of stock')

    expect(server.patch).toHaveBeenCalledWith('/v1/vendors/262/orders/1931/cancel', {
      cancelReason: 'Out of stock',
    })
    expect(server.post).not.toHaveBeenCalled()
  })
})

describe('listVendorOrders filters and paging', () => {
  it('forwards mobile_no (digits only), dates, status, page, size and AbortSignal in live mode', async () => {
    server.get.mockResolvedValue(listPage([row('1931', 'DUE')]))
    const controller = new AbortController()

    await listVendorOrders(
      262,
      {
        page: 2,
        size: 10,
        mobile: '90000 00001',
        status: 'IN_PROCESS',
        startDate: '2026-09-01',
        endDate: '2026-09-09',
      },
      { signal: controller.signal },
    )

    expect(server.get).toHaveBeenCalledWith(
      '/v1/vendors/262/orders/?page=2&size=10&mobile_no=9000000001&order_status=IN_PROCESS&start_date=2026-09-01&end_date=2026-09-09',
    )
    expect(server.requests[0].signal).toBe(controller.signal)
  })

  it('defaults to page 0 and size 5 and omits empty filters in live mode', async () => {
    server.get.mockResolvedValue(listPage([]))

    await listVendorOrders(262, { mobile: '   ', status: null, startDate: null, endDate: null })

    expect(server.get).toHaveBeenCalledWith('/v1/vendors/262/orders/?page=0&size=5')
  })

  it('filters by mobile, status, date range and pages in demo mode', async () => {
    vi.mocked(isLiveApi).mockReturnValue(false)
    vi.useFakeTimers()

    const byMobilePromise = listVendorOrders(262, { mobile: '90000 00003', page: 0, size: 5 })
    await vi.runAllTimersAsync()
    const byMobile = await byMobilePromise

    expect(byMobile.orders.map((entry) => entry.id)).toEqual(['4019'])
    expect(byMobile.totalElements).toBe(1)

    const pagedPromise = listVendorOrders(262, { page: 1, size: 3 })
    await vi.runAllTimersAsync()
    const paged = await pagedPromise

    expect(paged.orders).toHaveLength(3)
    expect(paged.page).toBe(1)
    expect(paged.totalPages).toBe(3)
    expect(server.get).not.toHaveBeenCalled()
  })
})

describe('getVendorOrder', () => {
  describe('in demo mode', () => {
    beforeEach(() => {
      vi.mocked(isLiveApi).mockReturnValue(false)
      vi.useFakeTimers()
    })

    it('names the opened sample vendor on its order, and keeps the demo vendor for other ids', async () => {
      const sample = getVendorOrder(9002, '4021')
      const demo = getVendorOrder('r1', '4021')
      await vi.runAllTimersAsync()

      expect((await sample)?.storeName).toBe('Sample Spice Corner')
      expect((await demo)?.storeName).toBe('Green Bowl Grocers')
    })
  })

  it('forwards AbortSignal to the order items endpoint in live mode', async () => {
    const controller = new AbortController()
    server.get.mockResolvedValue({
      data: {
        order_id: 1931,
        store_name: 'Green Bowl Grocers',
        customer_name: 'Asha',
        customer_mobile: '9000000001',
        delivery_date: '2026-09-09',
        delivery_slot: '8:00 AM - 10:00 AM',
        delivery_method: 'HOME_DELIVERY',
        order_status: 'SCHEDULED',
        notes: 'Call at gate',
        order_amount: { amount: 320, gross_amount: 320 },
        order_items: [],
      },
    })

    const result = await getVendorOrder(262, '1931', { signal: controller.signal })

    expect(server.get).toHaveBeenCalledWith('/v1/vendors/262/orders/1931/items')
    expect(server.requests[0].signal).toBe(controller.signal)
    expect(result).toMatchObject({
      id: '1931',
      storeName: 'Green Bowl Grocers',
      customerName: 'Asha',
      deliverySlot: '8:00 AM - 10:00 AM',
      notes: 'Call at gate',
    })
  })

  it('reports a missing order as absent, not as a failure', async () => {
    // The screen says different things for the two, and only one is worth a retry.
    server.get.mockRejectedValue(new ApiError('Not found', 404, {}, '/items', 'not_found'))

    await expect(getVendorOrder(262, '999999')).resolves.toBeNull()
  })

  it('still throws when the request itself failed', async () => {
    server.get.mockRejectedValue(new ApiError('Server error', 500, {}, '/items', 'server'))

    await expect(getVendorOrder(262, '1931')).rejects.toBeInstanceOf(ApiError)
  })
})

/**
 * The vendor's own payment record.
 *
 * No backend route can store one — both `PATCH` routes carrying `payment_status` return
 * 417 for every body, and `PATCH /v1/users/{u}/orders/{o}` answers a payment write with a
 * false `200` and changes nothing. So the record lives on the device, layered over the
 * backend's read here in the service, and the screens never learn where it is kept. See
 * `docs/adr/0003-payment-status-is-a-device-local-vendor-record.md`.
 */

/** One list row in the 15-key shape the deployed endpoint returns. */
function row(orderId: string, paymentStatus: string | null, orderStatus = 'DELIVERED') {
  return {
    order_id: orderId,
    order_status: orderStatus,
    payment_status: paymentStatus,
    amount: 320,
    mobile: '9000000001',
    delivery_date: '2026-09-09',
  }
}

function listPage(rows: ReturnType<typeof row>[]) {
  return { data: { result: rows, page_number: 0, total_pages: 1, total_elements: rows.length } }
}

describe('the payment record on a live read', () => {
  it('shows an order this vendor marked paid, though the store still calls it due', async () => {
    recordPaidOrder('262', '1931', true)
    server.get.mockResolvedValue(listPage([row('1931', 'DUE')]))

    const page = await listVendorOrders(262, {})

    expect(page.orders[0].paymentStatus).toBe('PAID')
  })

  it('carries the same record onto order detail', async () => {
    recordPaidOrder('262', '1931', true)
    server.get.mockResolvedValue({ data: row('1931', 'DUE') })

    expect((await getVendorOrder(262, '1931'))?.paymentStatus).toBe('PAID')
  })

  it('keeps one vendor account on a shared device out of another one', async () => {
    recordPaidOrder('262', '1931', true)
    server.get.mockResolvedValue(listPage([row('1931', 'DUE')]))

    const page = await listVendorOrders(999, {})

    expect(page.orders[0].paymentStatus).toBe('DUE')
  })

  it('leaves an unknown payment status unknown, rather than calling it due', async () => {
    // `null` is what the mapper yields when the backend omitted the field. Collapsing it
    // into DUE would state something the store never said.
    server.get.mockResolvedValue(listPage([row('1931', null)]))

    expect((await listVendorOrders(262, {})).orders[0].paymentStatus).toBeNull()
  })

  it('applies the record to an order whose payment status the store omitted', async () => {
    recordPaidOrder('262', '1931', true)
    server.get.mockResolvedValue(listPage([row('1931', null)]))

    expect((await listVendorOrders(262, {})).orders[0].paymentStatus).toBe('PAID')
  })

  it('lets a backend PAID win, and drops the note it makes redundant', async () => {
    // Nothing can produce a backend PAID today. This is what makes the store self-emptying
    // if that ever changes, rather than two records fighting.
    recordPaidOrder('262', '1931', true)
    server.get.mockResolvedValue(listPage([row('1931', 'PAID')]))

    const page = await listVendorOrders(262, {})

    expect(page.orders[0].paymentStatus).toBe('PAID')
    expect([...readPaidOrders('262')]).toEqual([])
  })

  it('stops applying a record the vendor reversed', async () => {
    recordPaidOrder('262', '1931', true)
    recordPaidOrder('262', '1931', false)
    server.get.mockResolvedValue(listPage([row('1931', 'DUE')]))

    expect((await listVendorOrders(262, {})).orders[0].paymentStatus).toBe('DUE')
  })
})

describe('setVendorOrderPaymentStatus', () => {
  it('records a payment without asking the backend to, because nothing there can', async () => {
    await setVendorOrderPaymentStatus(262, '1931', 'PAID')

    expect([...readPaidOrders('262')]).toEqual(['1931'])
    // `PATCH /v1/users/{u}/orders/{o}` answers a payment write with a false 200 and a
    // success message. A client that trusted it would toast over an unpaid order.
    expect(server.patch).not.toHaveBeenCalled()
    expect(server.post).not.toHaveBeenCalled()
    expect(server.get).not.toHaveBeenCalled()
  })

  it('reverses one', async () => {
    await setVendorOrderPaymentStatus(262, '1931', 'PAID')
    await setVendorOrderPaymentStatus(262, '1931', 'DUE')

    expect([...readPaidOrders('262')]).toEqual([])
  })
})

describe('setVendorOrderPaymentStatus in demo mode', () => {
  beforeEach(() => {
    vi.mocked(isLiveApi).mockReturnValue(false)
    vi.useFakeTimers()
  })

  it('writes the demo order and leaves the browser alone, so a reload resets it', async () => {
    const marking = setVendorOrderPaymentStatus(262, '4009', 'PAID')
    await vi.runAllTimersAsync()
    await marking

    const marked = getVendorOrder(262, '4009')
    await vi.runAllTimersAsync()
    expect((await marked)?.paymentStatus).toBe('PAID')
    // Demo flags must never land in a real vendor's storage, and demo's reset-on-reload
    // contract is what makes a walkthrough repeatable.
    expect(browserStorage.size).toBe(0)

    resetDemoState()
    const afterReload = getVendorOrder(262, '4009')
    await vi.runAllTimersAsync()
    expect((await afterReload)?.paymentStatus).toBe('DUE')
  })

  it('says so when there is no such demo order', async () => {
    const rejected = expect(setVendorOrderPaymentStatus(262, '9999', 'PAID')).rejects.toThrow()
    await vi.runAllTimersAsync()
    await rejected
  })
})

describe('vendor order requests', () => {
  it('sends the bearer token on every live read and write', async () => {
    signIn()
    server.get.mockResolvedValue(listPage([]))
    server.post.mockResolvedValue({ data: { success_count: 1 } })

    await listVendorOrders(262)
    await getVendorOrder(262, '1931')
    await advanceVendorOrder(262, '1931', 'SCHEDULED', 'IN_PROCESS')
    await cancelVendorOrder(262, '1931', 'Out of stock')

    expect(server.requests.map((request) => request.headers.Authorization)).toEqual(
      Array(4).fill(BEARER),
    )
  })
})
