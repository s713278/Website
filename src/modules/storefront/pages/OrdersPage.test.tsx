// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ordersService, type CustomerOrder } from '@/shared/api'
import { useCartStore } from '@/modules/storefront/store/cart-store'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { OrdersPage } from './OrdersPage'
import { deferred } from '@/test/deferred'

afterEach(() => {
  cleanup()
  useAuthStore.getState().clearSession()
  useCartStore.setState({ lines: [] })
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function order(id: string, storeId = '273'): CustomerOrder {
  return {
    id,
    storeId,
    storeName: 'Shop',
    total: 30,
    status: 'SCHEDULED',
    placedAt: '2026-09-25T00:00:00.000Z',
    items: [{ name: `Item ${id}`, qty: 1 }],
  }
}

function signIn() {
  useAuthStore.getState().applySession({
    token: 'synthetic-access-token',
    refreshToken: 'synthetic-refresh-token',
    user: {
      id: '14752',
      name: 'Customer',
      email: 'customer@example.test',
      role: 'customer',
      roles: ['customer'],
      vendors: [],
    },
  })
}

function renderOrders() {
  return render(
    <MemoryRouter initialEntries={['/stores/273/orders']}>
      <Routes>
        <Route path="/stores/:storeId/orders" element={<OrdersPage />} />
      </Routes>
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

describe('OrdersPage pagination', () => {
  it('loads page 0 of history/paged and appends the next page when the list bottom is visible', async () => {
    const observers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = []
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
          observers.push(callback)
        }
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    )
    signIn()
    const list = vi.spyOn(ordersService, 'listMyOrdersPage').mockImplementation(async (_userId, page = 0) => {
      if (page === 0) {
        return {
          orders: [order('1941')],
          pageNumber: 0,
          pageSize: 20,
          totalElements: 2,
          totalPages: 2,
          lastPage: false,
        }
      }
      return {
        orders: [order('1942')],
        pageNumber: 1,
        pageSize: 20,
        totalElements: 2,
        totalPages: 2,
        lastPage: true,
      }
    })

    renderOrders()
    await settle()

    expect(list).toHaveBeenCalledWith('14752', 0)
    expect(screen.getByText('Order #1941')).toBeTruthy()
    expect(screen.queryByText('Order #1942')).toBeNull()

    expect(observers.length).toBeGreaterThan(0)
    await act(async () => {
      observers.at(-1)?.([{ isIntersecting: true }])
      await Promise.resolve()
    })

    expect(list).toHaveBeenCalledWith('14752', 1)
    expect(screen.getByText('Order #1941')).toBeTruthy()
    expect(screen.getByText('Order #1942')).toBeTruthy()
  })

  it('drops a stale first page after the user id changes', async () => {
    signIn()
    const first = deferred<{
      orders: CustomerOrder[]
      pageNumber: number
      pageSize: number
      totalElements: number | null
      totalPages: number | null
      lastPage: boolean
    }>()
    const list = vi.spyOn(ordersService, 'listMyOrdersPage').mockImplementationOnce(() => first.promise)
    list.mockResolvedValue({
      orders: [order('2001')],
      pageNumber: 0,
      pageSize: 20,
      totalElements: 1,
      totalPages: 1,
      lastPage: true,
    })

    renderOrders()
    useAuthStore.getState().applySession({
      token: 'synthetic-access-token-2',
      refreshToken: 'synthetic-refresh-token-2',
      user: {
        id: '15000',
        name: 'Other',
        email: 'other@example.test',
        role: 'customer',
        roles: ['customer'],
        vendors: [],
      },
    })
    await settle()

    first.resolve({
      orders: [order('1941')],
      pageNumber: 0,
      pageSize: 20,
      totalElements: 1,
      totalPages: 1,
      lastPage: true,
    })
    await settle()

    expect(screen.getByText('Order #2001')).toBeTruthy()
    expect(screen.queryByText('Order #1941')).toBeNull()
  })

  it('does not fetch history when signed out and keeps Sign in on the page', async () => {
    const list = vi.spyOn(ordersService, 'listMyOrdersPage')
    renderOrders()
    await settle()
    expect(list).not.toHaveBeenCalled()
    expect(screen.getByText('Sign in to see your orders')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Sign in' }).length).toBeGreaterThan(0)
  })
})

function signInAs(id: string) {
  useAuthStore.getState().applySession({
    token: `synthetic-access-token-${id}`,
    refreshToken: `synthetic-refresh-token-${id}`,
    user: {
      id,
      name: 'Customer',
      email: 'customer@example.test',
      role: 'customer',
      roles: ['customer'],
      vendors: [],
    },
  })
}

function page(orders: CustomerOrder[], pageNumber = 0, lastPage = true) {
  return { orders, pageNumber, pageSize: 20, totalElements: null, totalPages: null, lastPage }
}

function LocationProbe() {
  return <p data-testid="path">{useLocation().pathname}</p>
}

function renderAllOrders() {
  return render(
    <MemoryRouter initialEntries={['/orders']}>
      <Routes>
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="*" element={null} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  )
}

function stubObserver() {
  const observers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observers.push(callback)
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
  return observers
}

async function scrollToBottom(observers: ReturnType<typeof stubObserver>) {
  await act(async () => {
    observers.at(-1)?.([{ isIntersecting: true }])
    await Promise.resolve()
  })
}

describe('OrdersPage across all stores (/orders)', () => {
  it('renders orders from every store instead of redirecting when the cart and store cache are empty', async () => {
    signIn()
    const list = vi.spyOn(ordersService, 'listMyOrdersPage').mockResolvedValue(
      page([order('1', '273'), order('2', '91')]),
    )

    renderAllOrders()
    await settle()

    expect(screen.getByTestId('path').textContent).toBe('/orders')
    expect(list).toHaveBeenCalledWith('14752', 0)
    expect(screen.getByText('Order #1')).toBeTruthy()
    expect(screen.getByText('Order #2')).toBeTruthy()
  })

  it('is not hijacked into the store of the current cart', async () => {
    signIn()
    useCartStore.setState({
      lines: [{ storeId: '273', itemId: '1', name: 'Item', qty: 1 } as never],
    })
    vi.spyOn(ordersService, 'listMyOrdersPage').mockResolvedValue(page([order('2', '91')]))

    renderAllOrders()
    await settle()

    expect(screen.getByTestId('path').textContent).toBe('/orders')
    expect(screen.getByText('Order #2')).toBeTruthy()
  })

  it('shows the store name on each card and links to that store order, with no link when the store is unknown', async () => {
    signIn()
    vi.spyOn(ordersService, 'listMyOrdersPage').mockResolvedValue(
      page([
        { ...order('1', '273'), storeName: 'Amma Pickles' },
        { ...order('2', '91'), storeName: 'Daily Dairy' },
        { ...order('3'), storeId: undefined, storeName: 'Unknown Shop' },
      ]),
    )

    renderAllOrders()
    await settle()

    expect(screen.getByText('Amma Pickles')).toBeTruthy()
    expect(screen.getByText('Daily Dairy')).toBeTruthy()
    expect(screen.getByText('Unknown Shop')).toBeTruthy()
    expect(
      screen.getAllByRole('link', { name: 'View details' }).map((link) => link.getAttribute('href')),
    ).toEqual(['/stores/273/orders/1', '/stores/91/orders/2'])
  })

  it('prompts a signed-out visitor to sign in with a return to /orders', async () => {
    const list = vi.spyOn(ordersService, 'listMyOrdersPage')
    let loginState: unknown
    function Login() {
      loginState = useLocation().state
      return null
    }
    render(
      <MemoryRouter initialEntries={['/orders']}>
        <Routes>
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>,
    )
    await settle()

    expect(list).not.toHaveBeenCalled()
    expect(screen.getByText('Sign in to see your orders')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }))
    expect(loginState).toEqual({ from: '/orders' })
  })

  it('offers Browse stores when there are no orders', async () => {
    signIn()
    vi.spyOn(ordersService, 'listMyOrdersPage').mockResolvedValue(page([]))

    renderAllOrders()
    await settle()

    expect(screen.getByText('No orders yet')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Browse stores' }).getAttribute('href')).toBe('/stores')
  })

  it('shows a load error and recovers on Try again', async () => {
    signIn()
    const list = vi
      .spyOn(ordersService, 'listMyOrdersPage')
      .mockRejectedValueOnce(new Error('History is down'))
      .mockResolvedValue(page([order('5', '91')]))

    renderAllOrders()
    await settle()

    expect(screen.getByRole('alert').textContent).toContain('History is down')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await settle()

    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Order #5')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('appends the next page when the list bottom is visible, and retries a failed page', async () => {
    const observers = stubObserver()
    signIn()
    const list = vi
      .spyOn(ordersService, 'listMyOrdersPage')
      .mockResolvedValueOnce(page([order('1', '273')], 0, false))
      .mockRejectedValueOnce(new Error('Page two failed'))
      .mockResolvedValue(page([order('2', '91')], 1))

    renderAllOrders()
    await settle()
    await scrollToBottom(observers)
    await settle()

    expect(screen.getByText('Page two failed')).toBeTruthy()
    expect(screen.getByText('Order #1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await settle()

    expect(list).toHaveBeenLastCalledWith('14752', 1)
    expect(screen.getByText('Order #2')).toBeTruthy()
    expect(screen.getByText('Order #1')).toBeTruthy()
  })

  it('shows demo orders from every store without a live API', async () => {
    signIn()
    localStorage.setItem(
      'md-customer-orders',
      JSON.stringify([
        { ...order('ORD-1', 'alpha'), storeName: 'Alpha Demo' },
        { ...order('ORD-2', 'beta'), storeName: 'Beta Demo' },
      ]),
    )

    renderAllOrders()

    expect(await screen.findByText('Alpha Demo')).toBeTruthy()
    expect(screen.getByText('Beta Demo')).toBeTruthy()
  })
})

describe('OrdersPage account isolation', () => {
  it.each([
    ['all-store', renderAllOrders],
    ['store-scoped', renderOrders],
  ])('drops a next page still in flight when the session changes (%s)', async (_view, renderView) => {
    const observers = stubObserver()
    signIn()
    const stale = deferred<ReturnType<typeof page>>()
    vi.spyOn(ordersService, 'listMyOrdersPage').mockImplementation(async (userId, pageNumber = 0) => {
      if (userId === '15000') return page([order('2001')])
      return pageNumber === 0 ? page([order('1941')], 0, false) : stale.promise
    })

    renderView()
    await settle()
    await scrollToBottom(observers)
    await act(async () => signInAs('15000'))
    await settle()
    stale.resolve(page([order('1942')], 1))
    await settle()

    expect(screen.getByText('Order #2001')).toBeTruthy()
    expect(screen.queryByText('Order #1941')).toBeNull()
    expect(screen.queryByText('Order #1942')).toBeNull()
  })
})
