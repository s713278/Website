// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { VendorAccountContext, type VendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { isoDay } from '@/modules/vendor/lib/work-queue'
import type { VendorOrderPage, VendorOrderSummary } from '@/modules/vendor/types/dashboard'
import {
  OrderAdvancePartialError,
  OrderTransitionRefusedError,
  vendorOrdersService,
} from '@/shared/api'
import { formatCurrency } from '@/shared/lib/utils'
import { VendorOrdersPage } from './VendorOrdersPage'

/**
 * TEMP(vendor-orders-read-only): the order-writes switch is off, which hides the row controls
 * and the payment badge. The tests that cover those stay, forced on here, so turning the
 * switch back on finds them still guarding the hidden code. `undefined` reads the switch's
 * real value, which is what the read-only tests use.
 */
const orderWrites = vi.hoisted(() => ({ forced: true as boolean | undefined }))

vi.mock('@/modules/vendor/lib/order-actions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/vendor/lib/order-actions')>()
  return {
    ...actual,
    get VENDOR_ORDER_WRITES_ENABLED() {
      return orderWrites.forced ?? actual.VENDOR_ORDER_WRITES_ENABLED
    },
  }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function account(
  overrides: Partial<Pick<VendorAccount, 'vendorId' | 'mode' | 'basePath'>> = {},
): VendorAccount {
  const vendorId = overrides.vendorId ?? 'vendor-1'
  return {
    vendorId,
    mode: overrides.mode ?? 'vendor',
    basePath: overrides.basePath ?? '/vendor',
    context: {
      vendorId,
      businessName: 'Test Store',
      storeIdentifier: null,
      vendorStatus: 'ACTIVE',
      approvalStatus: 'APPROVED',
      membershipRole: 'OWNER',
      onboarding: { status: 'COMPLETED', description: null, nextStep: 11 },
      subscription: {
        tier: 'FREE',
        planName: 'Free',
        status: 'ACTIVE',
        currency: 'INR',
        monthlyPrice: 0,
        yearlyPrice: 0,
        trialEndsAt: null,
        trialDays: 0,
        limits: { maxCategories: 3, maxProducts: 10, maxSkus: 25, maxImages: 10 },
        usage: { categories: 1, products: 1, skus: 1, images: 0 },
      },
      eligibleFeatures: ['DASHBOARD'],
    },
    storeState: 'OPEN',
    plan: {
      code: 'FREE',
      name: 'Free',
      status: 'ACTIVE',
      currency: 'INR',
      monthlyPrice: 0,
      yearlyPrice: 0,
      trialEndsAt: null,
      trialDays: 0,
      limits: { categories: 3, products: 10, skus: 25, images: 10 },
      usage: { categories: 1, products: 1, skus: 1, images: 0 },
    },
    reload: () => {},
    contextStale: false,
    refreshContext: async () => {
      throw new Error('Context refresh is outside this test.')
    },
  }
}

function renderAt(
  url = '/vendor/orders',
  overrides: Partial<Pick<VendorAccount, 'vendorId' | 'mode' | 'basePath'>> = {},
) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <VendorAccountContext.Provider value={account(overrides)}>
        <VendorOrdersPage />
      </VendorAccountContext.Provider>
    </MemoryRouter>,
  )
}

async function settle() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

/** A promise this test settles by hand, so two responses can land out of order. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function order(id: string, total: number | null = 320): VendorOrderSummary {
  return {
    id,
    customerName: null,
    customerMobile: '9000000001',
    total,
    deliveryStatus: 'PENDING',
    paymentStatus: 'DUE',
    deliveryDate: '2026-09-09',
    itemCount: null,
  }
}

function pageOf(orders: VendorOrderSummary[], page = 0, totalPages = 1): VendorOrderPage {
  return {
    orders,
    page,
    totalPages,
    totalElements: orders.length,
    lastPage: page >= totalPages - 1,
  }
}

describe('VendorOrdersPage search, filters, and paging', () => {
  it('opens with no filters, page 0, default page size 5, and no Next 7 days preset or subtotal walk', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))

    const view = renderAt()
    await settle()

    expect(list).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledWith(
      'vendor-1',
      {
        page: 0,
        size: 5,
        mobile: null,
        status: null,
        startDate: null,
        endDate: null,
      },
      { signal: expect.any(AbortSignal) },
    )

    expect(screen.getByLabelText('Mobile')).toBeTruthy()
    expect(screen.getByLabelText('Delivery date from')).toBeTruthy()
    expect(screen.getByLabelText('Delivery date to')).toBeTruthy()
    expect(screen.getByLabelText('Delivery status')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Today' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
    expect(screen.queryByRole('button', { name: /next 7 days/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /this week/i })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Order status' })).toBeNull()
    // No order read carries a creation timestamp, so nothing may imply an order or sales date.
    expect(view.container.textContent).not.toMatch(/order date|placed|booking|sales/i)
  })

  it('fills both date fields on Today without auto-submitting, and submits combined filters only on Search', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))
    const expectedToday = isoDay(new Date())

    renderAt()
    await settle()
    expect(list).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect((screen.getByLabelText('Delivery date from') as HTMLInputElement).value).toBe(expectedToday)
    expect((screen.getByLabelText('Delivery date to') as HTMLInputElement).value).toBe(expectedToday)
    expect(list).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByLabelText('Mobile'), { target: { value: '90000 00001' } })
    fireEvent.change(screen.getByLabelText('Delivery status'), { target: { value: 'SHIPPED' } })
    expect(list).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await settle()

    expect(list).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenLastCalledWith(
      'vendor-1',
      {
        page: 0,
        size: 5,
        mobile: '9000000001',
        status: 'SHIPPED',
        startDate: expectedToday,
        endDate: expectedToday,
      },
      { signal: expect.any(AbortSignal) },
    )
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy()
  })

  it('shows Clear filters when active and resets filters and page to 0 while keeping page size', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')], 2, 4))

    renderAt('/vendor/orders?mobile=9000000001&status=IN_PROCESS&start=2026-09-08&end=2026-09-14&page=2&size=10')
    await settle()

    expect(list).toHaveBeenCalledWith(
      'vendor-1',
      {
        page: 2,
        size: 10,
        mobile: '9000000001',
        status: 'IN_PROCESS',
        startDate: '2026-09-08',
        endDate: '2026-09-14',
      },
      { signal: expect.any(AbortSignal) },
    )

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await settle()

    expect(list).toHaveBeenLastCalledWith(
      'vendor-1',
      {
        page: 0,
        size: 10,
        mobile: null,
        status: null,
        startDate: null,
        endDate: null,
      },
      { signal: expect.any(AbortSignal) },
    )
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
    expect((screen.getByLabelText('Mobile') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Delivery date from') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Delivery date to') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Delivery status') as HTMLSelectElement).value).toBe('')
  })

  it('offers 3, 5, and 10 rows per page (default 5) and resets to page 0 when page size or search changes', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')], 1, 3))

    renderAt('/vendor/orders?page=1')
    await settle()

    const sizeSelect = screen.getByLabelText('Rows per page') as HTMLSelectElement
    expect(Array.from(sizeSelect.options).map((option) => option.value)).toEqual(['3', '5', '10'])
    expect(sizeSelect.value).toBe('5')

    fireEvent.change(sizeSelect, { target: { value: '10' } })
    await settle()

    expect(list).toHaveBeenLastCalledWith(
      'vendor-1',
      expect.objectContaining({ page: 0, size: 10 }),
      { signal: expect.any(AbortSignal) },
    )

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await settle()
    expect(list).toHaveBeenLastCalledWith(
      'vendor-1',
      expect.objectContaining({ page: 1, size: 10 }),
      { signal: expect.any(AbortSignal) },
    )

    fireEvent.change(screen.getByLabelText('Delivery status'), { target: { value: 'SCHEDULED' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await settle()
    expect(list).toHaveBeenLastCalledWith(
      'vendor-1',
      expect.objectContaining({ page: 0, size: 10, status: 'SCHEDULED' }),
      { signal: expect.any(AbortSignal) },
    )
  })

  it('aborts and ignores a stale response that arrives after a new search is submitted', async () => {
    const stale = deferred<VendorOrderPage>()
    const fresh = deferred<VendorOrderPage>()
    const list = vi
      .spyOn(vendorOrdersService, 'list')
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(fresh.promise)

    renderAt('/vendor/orders?status=IN_PROCESS')
    const firstSignal = list.mock.calls[0][2]?.signal as AbortSignal
    expect(firstSignal.aborted).toBe(false)

    fireEvent.change(screen.getByLabelText('Delivery status'), { target: { value: 'SCHEDULED' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    expect(firstSignal.aborted).toBe(true)

    await act(async () => {
      fresh.resolve(pageOf([order('4020')]))
      stale.resolve(pageOf([order('4099')]))
      await Promise.resolve()
    })

    expect(screen.getByRole('link', { name: 'Order #4020' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Order #4099' })).toBeNull()
  })

  it('refuses an inverted delivery-date range without calling the service', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([]))

    renderAt('/vendor/orders?start=2026-09-14&end=2026-09-08')
    await settle()

    expect(list).not.toHaveBeenCalled()
    expect(screen.getByText(/last delivery date is before the first one/i)).toBeTruthy()
  })
})

describe('VendorOrdersPage loading and failure states', () => {
  it('shows row skeletons on first load, and no ledger', () => {
    vi.spyOn(vendorOrdersService, 'list').mockReturnValue(deferred<VendorOrderPage>().promise)

    renderAt()

    expect(screen.getByRole('status', { name: 'Loading orders' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('keeps the previous rows, dimmed and busy, while a new search refetches', async () => {
    const next = deferred<VendorOrderPage>()
    vi.spyOn(vendorOrdersService, 'list')
      .mockResolvedValueOnce(pageOf([order('4021')]))
      .mockReturnValueOnce(next.promise)

    renderAt()
    await settle()

    fireEvent.change(screen.getByLabelText('Delivery status'), { target: { value: 'SCHEDULED' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await settle()

    const old = screen.getByRole('link', { name: 'Order #4021' })
    expect(old.closest('[aria-busy="true"]')).not.toBeNull()
    expect(screen.getByRole('status', { name: 'Updating orders' })).toBeTruthy()
    expect(screen.queryByRole('status', { name: 'Loading orders' })).toBeNull()

    await act(async () => {
      next.resolve(pageOf([order('4030')]))
      await Promise.resolve()
    })

    const fresh = screen.getByRole('link', { name: 'Order #4030' })
    expect(screen.queryByRole('link', { name: 'Order #4021' })).toBeNull()
    expect(fresh.closest('[aria-busy]')).toBeNull()
    expect(screen.queryByRole('status', { name: 'Updating orders' })).toBeNull()
  })

  it('says a request failed rather than reporting an empty list, and retries it', async () => {
    const list = vi
      .spyOn(vendorOrdersService, 'list')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(pageOf([order('4021')]))

    renderAt()
    await settle()

    expect(within(screen.getByRole('alert')).getByText('Something went wrong')).toBeTruthy()
    expect(screen.queryByText('No orders yet.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await settle()

    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('link', { name: 'Order #4021' })).toBeTruthy()
  })
})

describe('VendorOrdersPage actions', () => {
  it('keeps the active row busy when another confirmation is attempted', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021'), order('4022')]))
    const completion = deferred<void>()
    const advance = vi.spyOn(vendorOrdersService, 'advance').mockReturnValue(completion.promise)
    renderAt()
    await settle()
    const buttons = screen.getAllByRole('button', { name: 'Confirm order' })
    fireEvent.click(buttons[0])
    fireEvent.click(buttons[1])
    await settle()
    expect(advance).toHaveBeenCalledTimes(1)
    expect(buttons.every((button) => button.hasAttribute('disabled'))).toBe(true)
    expect(buttons[0].textContent).toBe('Working…')
    await act(async () => {
      completion.resolve()
    })
    await settle()
  })

  it('keeps a legacy confirmation busy until the service finishes and reloads Confirmed', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))
    const completion = deferred<void>()
    const advance = vi.spyOn(vendorOrdersService, 'advance').mockReturnValue(completion.promise)

    renderAt()
    await settle()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm order' }))
    await settle()

    expect(advance).toHaveBeenCalledWith('vendor-1', '4021', 'PENDING', 'IN_PROCESS')
    expect(screen.getByRole('button', { name: 'Working…' }).hasAttribute('disabled')).toBe(true)
    expect(list).toHaveBeenCalledTimes(1)

    list.mockResolvedValue(pageOf([{ ...order('4021'), deliveryStatus: 'IN_PROCESS' }]))
    await act(async () => {
      completion.resolve()
    })
    await settle()
    expect(screen.getByRole('button', { name: 'Mark out for delivery' })).toBeTruthy()
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('reports a refusal that arrived as a success', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))
    vi.spyOn(vendorOrdersService, 'advance').mockRejectedValue(
      new OrderTransitionRefusedError(
        '4021',
        'SCHEDULED',
        'Please check the input request and try again.',
      ),
    )

    renderAt()
    await settle()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm order' }))
    await settle()

    expect(screen.getByText(/Could not move this order to "Confirmed"/)).toBeTruthy()
    expect(screen.queryByText(/Please check the input request/)).toBeNull()
  })

  it('explains partial progress and reloads before another confirmation', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))
    vi.spyOn(vendorOrdersService, 'advance').mockRejectedValue(
      new OrderAdvancePartialError('SCHEDULED', 'IN_PROCESS', new Error('Network down')),
    )
    const view = renderAt()
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm order' }))
    await settle()
    expect(screen.getByText(/moved partway.*Reload to see where it stands/)).toBeTruthy()
    list.mockResolvedValue(pageOf([{ ...order('4021'), deliveryStatus: 'SCHEDULED' }]))
    view.unmount()
    renderAt()
    await settle()
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Confirm order' })).toBeTruthy()
  })
})

describe('VendorOrdersPage payment record', () => {
  it('records a payment against the row and reads the list back', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))
    const setPaymentStatus = vi
      .spyOn(vendorOrdersService, 'setPaymentStatus')
      .mockResolvedValue(undefined)

    renderAt()
    await settle()

    fireEvent.click(screen.getByRole('button', { name: 'Mark paid' }))
    await settle()

    expect(setPaymentStatus).toHaveBeenCalledWith('vendor-1', '4021', 'PAID')
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('marks the pressed row action busy and keeps its label', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))
    const completion = deferred<void>()
    vi.spyOn(vendorOrdersService, 'setPaymentStatus').mockReturnValue(completion.promise)

    renderAt()
    await settle()

    fireEvent.click(screen.getByRole('button', { name: 'Mark paid' }))
    await settle()

    const saving = screen.getByRole('button', { name: 'Saving…' })
    expect(saving.getAttribute('aria-busy')).toBe('true')
    expect(saving.hasAttribute('disabled')).toBe(true)
    await act(async () => {
      completion.resolve()
    })
    await settle()
  })

  it('offers the control on a row whose payment status the store omitted', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(
      pageOf([{ ...order('4021'), paymentStatus: null }]),
    )

    renderAt()
    await settle()

    expect(screen.getByRole('button', { name: 'Mark paid' })).toBeTruthy()
    expect(screen.queryByText('Payment due')).toBeNull()
    expect(screen.queryByText('Paid')).toBeNull()
  })

  it('offers nothing to press on an order that is already paid', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(
      pageOf([{ ...order('4021'), paymentStatus: 'PAID' }]),
    )

    renderAt()
    await settle()

    expect(screen.queryByRole('button', { name: 'Mark paid' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mark unpaid' })).toBeNull()
  })

  it('offers nothing on a cancelled order, which would raise a refund question', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(
      pageOf([{ ...order('4021'), deliveryStatus: 'CANCELLED' }]),
    )

    renderAt()
    await settle()

    expect(screen.queryByRole('button', { name: 'Mark paid' })).toBeNull()
  })

  it('says so when the browser refused to keep the record', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))
    vi.spyOn(vendorOrdersService, 'setPaymentStatus').mockRejectedValue(
      new Error('This browser cannot save the payment record.'),
    )

    renderAt()
    await settle()

    fireEvent.click(screen.getByRole('button', { name: 'Mark paid' }))
    await settle()

    expect(screen.getByText('This browser cannot save the payment record.')).toBeTruthy()
  })

  it('shows no payment filter, and no count of what is unpaid', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))

    renderAt()
    await settle()

    const statusSelect = screen.getByLabelText('Delivery status') as HTMLSelectElement
    expect(Array.from(statusSelect.options).map((option) => option.textContent)).toEqual([
      'All statuses',
      'New',
      'Confirmed',
      'Out for delivery',
      'Delivered',
      'Cancelled',
    ])
    expect(screen.queryByLabelText(/payment/i)).toBeNull()
    expect(screen.queryByText(/unpaid/i)).toBeNull()
  })
})

describe('VendorOrdersPage read-only', () => {
  beforeEach(() => {
    orderWrites.forced = undefined
  })

  afterEach(() => {
    orderWrites.forced = true
  })

  it('offers no order or payment control, drops Next step, and renders five columns with no WhatsApp button', async () => {
    vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(
      pageOf([order('4021'), { ...order('4022'), deliveryStatus: 'SHIPPED', paymentStatus: 'PAID' }]),
    )

    renderAt()
    await settle()

    expect(screen.queryByRole('button', { name: 'Confirm order' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mark delivered' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mark paid' })).toBeNull()
    expect(screen.queryByText('Payment due')).toBeNull()
    expect(screen.queryByText('Paid')).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Next step' })).toBeNull()
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Order',
      'Mobile',
      'Delivery',
      'Amount',
      'Status',
    ])

    const row = screen.getByRole('link', { name: 'Order #4021' }).closest('tr') as HTMLElement
    expect(within(row).getByText('90000 00001')).toBeTruthy()
    expect(within(row).getByText('New')).toBeTruthy()
    expect(within(row).getByText(formatCurrency(320))).toBeTruthy()
    expect(within(row).queryByRole('link', { name: /whatsapp/i })).toBeNull()
    expect(row.querySelector('a[href*="wa.me"]')).toBeNull()
  })
})

describe('VendorOrdersPage workspace basePath and filter round-trip', () => {
  function TargetStateEcho() {
    const location = useLocation()
    const from = (location.state as { from?: string } | null)?.from ?? ''
    return <output aria-label="Target location">{`${location.pathname}|${from}`}</output>
  }

  it('resolves section tabs, order row links, and linkState.from with active filters under managed basePath', async () => {
    const list = vi.spyOn(vendorOrdersService, 'list').mockResolvedValue(pageOf([order('4021')]))

    render(
      <MemoryRouter initialEntries={['/admin/stores/42/orders?mobile=9000000001&status=SCHEDULED&page=1&size=10']}>
        <VendorAccountContext.Provider
          value={account({ vendorId: '42', mode: 'managed', basePath: '/admin/stores/42' })}
        >
          <Routes>
            <Route path="/admin/stores/:vendorId/orders" element={<VendorOrdersPage />} />
            <Route path="/admin/stores/:vendorId/orders/:orderId" element={<TargetStateEcho />} />
          </Routes>
        </VendorAccountContext.Provider>
      </MemoryRouter>,
    )
    await settle()

    expect(list).toHaveBeenCalledWith(
      '42',
      expect.objectContaining({ mobile: '9000000001', status: 'SCHEDULED', page: 1, size: 10 }),
      { signal: expect.any(AbortSignal) },
    )
    expect(screen.getByRole('link', { name: 'Orders' }).getAttribute('href')).toBe(
      '/admin/stores/42/orders',
    )
    expect(screen.getByRole('link', { name: 'Subscriptions' }).getAttribute('href')).toBe(
      '/admin/stores/42/orders/subscriptions',
    )

    const orderLink = screen.getByRole('link', { name: 'Order #4021' })
    expect(orderLink.getAttribute('href')).toBe('/admin/stores/42/orders/4021')
    fireEvent.click(orderLink)

    expect(screen.getByLabelText('Target location').textContent).toBe(
      '/admin/stores/42/orders/4021|/admin/stores/42/orders?mobile=9000000001&status=SCHEDULED&page=1&size=10',
    )
  })
})
