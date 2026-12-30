// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { CustomerOrder } from '@/shared/api'
import { OrderCard } from './OrderCard'

afterEach(() => cleanup())

const baseOrder: CustomerOrder = {
  id: '1983',
  storeId: '273',
  storeName: 'SRK Foods',
  total: 520,
  status: 'SCHEDULED',
  placedAt: '2026-10-09T00:00:00.000Z',
  items: [
    { name: 'Amla Pickle (500 gr)', qty: 2, size: '500 gr' },
    { name: 'Garlic Pickle', qty: 1 },
  ],
}

function renderCard(order: CustomerOrder = baseOrder) {
  return render(
    <MemoryRouter>
      <OrderCard order={order} storeId="273" />
    </MemoryRouter>,
  )
}

describe('OrderCard', () => {
  it('shows scannable list fields and View details without an inline Chat with Owner link', () => {
    renderCard()
    expect(screen.getByText('Order #1983')).toBeTruthy()
    expect(screen.getByText('Scheduled')).toBeTruthy()
    expect(screen.getByText('Amla Pickle')).toBeTruthy()
    expect(screen.getByText(/500 gr · Qty 3 · \+1 more/)).toBeTruthy()
    expect(screen.getByText('View details')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Chat with Owner/i })).toBeNull()
  })

  it('keeps View details for delivered and cancelled orders', () => {
    renderCard({ ...baseOrder, status: 'DELIVERED' })
    expect(screen.getByText('View details')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Chat with Owner/i })).toBeNull()

    cleanup()
    renderCard({ ...baseOrder, status: 'CANCELLED' })
    expect(screen.getByText('View details')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Chat with Owner/i })).toBeNull()
  })

  it('shows pickup ready time instead of delivery estimate', () => {
    renderCard({
      ...baseOrder,
      deliveryMethod: 'STORE_PICKUP',
      readyInMinutes: 30,
      pickupSlot: 'Evening',
    })
    expect(screen.getByText('Pickup: Ready in about 30 minutes · Evening')).toBeTruthy()
    expect(screen.queryByText(/Estimated delivery:/)).toBeNull()
  })

  it('shows the store name only when asked', () => {
    renderCard()
    expect(screen.queryByText('SRK Foods')).toBeNull()

    cleanup()
    render(
      <MemoryRouter>
        <OrderCard order={baseOrder} showStoreName />
      </MemoryRouter>,
    )
    expect(screen.getByText('SRK Foods')).toBeTruthy()
  })

  it('offers no detail link for an order with no store', () => {
    render(
      <MemoryRouter>
        <OrderCard order={{ ...baseOrder, storeId: undefined }} />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('link')).toBeNull()
  })
})
