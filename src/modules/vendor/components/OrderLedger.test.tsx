// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { VendorOrderSummary } from '@/modules/vendor/types/dashboard'
import { formatCurrency } from '@/shared/lib/utils'
import { OrderLedger } from './OrderLedger'

afterEach(cleanup)

function order(overrides: Partial<VendorOrderSummary> = {}): VendorOrderSummary {
  return {
    id: '4021',
    customerName: null,
    customerMobile: '9000000001',
    total: 320,
    deliveryStatus: 'SHIPPED',
    paymentStatus: 'DUE',
    deliveryDate: '2026-09-09',
    itemCount: 7,
    ...overrides,
  }
}

function renderLedger(orders: VendorOrderSummary[]) {
  return render(
    <MemoryRouter>
      <OrderLedger orders={orders} todayIso="2026-09-06" caption="Orders" />
    </MemoryRouter>,
  )
}

describe('OrderLedger five-column rows', () => {
  it('renders Order, Mobile, Delivery, Amount, and Status columns with no WhatsApp button', () => {
    renderLedger([order()])

    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Order',
      'Mobile',
      'Delivery',
      'Amount',
      'Status',
    ])

    const row = screen.getAllByRole('row')[1]
    const link = within(row).getByRole('link', { name: 'Order #4021' })
    expect(link.getAttribute('href')).toBe('/vendor/orders/4021')
    expect(within(row).getByText('7 items')).toBeTruthy()
    expect(within(row).getByText('90000 00001')).toBeTruthy()
    expect(within(row).getByText('Wed 9 Sep')).toBeTruthy()
    expect(within(row).getByText(formatCurrency(320))).toBeTruthy()
    expect(within(row).getByText('Out for delivery')).toBeTruthy()

    // WhatsApp outreach lives on Customers, never on order rows.
    expect(within(row).queryByRole('link', { name: /whatsapp/i })).toBeNull()
    expect(row.querySelector('a[href*="wa.me"]')).toBeNull()
    // Read-only orders keep payment badges hidden while VENDOR_ORDER_WRITES_ENABLED is false.
    expect(within(row).queryByText('Payment due')).toBeNull()
    expect(within(row).queryByText('Paid')).toBeNull()
  })

  it('handles singular item count, missing mobile, zero amount, and unknown amount honestly', () => {
    renderLedger([
      order({ id: '1', itemCount: 1, customerMobile: null, total: 0, deliveryDate: '2026-09-06' }),
      order({ id: '2', itemCount: null, total: null, deliveryDate: null }),
    ])

    const [, first, second] = screen.getAllByRole('row')
    expect(within(first).getByText('1 item')).toBeTruthy()
    expect(within(first).getByText('—')).toBeTruthy()
    expect(within(first).getByText('Today')).toBeTruthy()
    expect(within(first).getByText(formatCurrency(0))).toBeTruthy()

    expect(within(second).queryByText(/\bitems?\b/)).toBeNull()
    expect(within(second).getByText('Not set')).toBeTruthy()
    expect(within(second).getByText('Amount not available')).toBeTruthy()
  })

  it('gives a clickable row the shared brand-green list-row hover', () => {
    renderLedger([order()])

    const row = screen.getAllByRole('row')[1]
    expect(row.className).toContain('hover:bg-[var(--vc-row-hover)]')
    expect(row.className).toContain('cursor-pointer')
  })

  it('opens Order Detail under the workspace basePath and forwards linkState when a row is clicked', () => {
    function DetailEcho() {
      const location = useLocation()
      const from = (location.state as { from?: string } | null)?.from ?? ''
      return <output aria-label="Order target">{`${location.pathname}|${from}`}</output>
    }

    render(
      <MemoryRouter initialEntries={['/admin/stores/42/orders?mobile=9000000001']}>
        <Routes>
          <Route
            path="/admin/stores/:vendorId/orders"
            element={
              <OrderLedger
                orders={[order()]}
                todayIso="2026-09-06"
                caption="Orders"
                basePath="/admin/stores/42"
                linkState={{ from: '/admin/stores/42/orders?mobile=9000000001' }}
              />
            }
          />
          <Route path="/admin/stores/:vendorId/orders/:orderId" element={<DetailEcho />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Order #4021' }).getAttribute('href')).toBe(
      '/admin/stores/42/orders/4021',
    )

    fireEvent.click(screen.getByText('90000 00001'))

    expect(screen.getByLabelText('Order target').textContent).toBe(
      '/admin/stores/42/orders/4021|/admin/stores/42/orders?mobile=9000000001',
    )
  })
})
