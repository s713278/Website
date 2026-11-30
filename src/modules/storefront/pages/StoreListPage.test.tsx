// @vitest-environment jsdom

import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom'
import { catalogService, isLiveApi } from '@/shared/api'
import type { Store } from '@/modules/storefront/types'
import { StoreListPage } from './StoreListPage'

const { suggestions, select } = vi.hoisted(() => ({
  suggestions: vi.fn(),
  select: vi.fn(),
}))

vi.mock('@/modules/marketing/lib/landing-location', () => ({
  createLandingLocationSearch: () => Promise.resolve({ suggestions, select, reset: vi.fn() }),
}))

const shop = {
  id: '394',
  name: 'Mithra Test Store',
  category: 'Fresh Milk, Ghee & Butter',
  rating: 0,
  etaMins: 0,
  distanceKm: 0,
  image: '',
  products: [],
} as Store

const vadodara = {
  serviceArea: '390001',
  latitude: 22.2973142,
  longitude: 73.1942567,
  label: 'Vadodara, Vadodara Rural Taluka, Gujarat 390001, India',
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  suggestions.mockReset()
  select.mockReset()
  vi.restoreAllMocks()
})

async function chooseVadodara() {
  suggestions.mockResolvedValue([{ id: 'vadodara', label: 'Vadodara', secondaryLabel: 'Gujarat 390001' }])
  select.mockResolvedValue(vadodara)
  fireEvent.change(await screen.findByRole('combobox', { name: 'Address' }), { target: { value: 'Vadodara' } })
  fireEvent.click(await screen.findByRole('option', { name: /Vadodara/ }))
  await waitFor(() => expect(select).toHaveBeenCalledWith('vadodara'))
}

describe('StoreListPage', () => {
  it('starts without shops or a static category list', async () => {
    const shops = vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([])
    const categories = vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([])

    render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Enter your address' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Shops for this address' })).toBeNull()
    expect(screen.queryByText('Choose your address from the suggestions, then click Find shops.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Explore local shops' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'All' })).toBeNull()
    expect(shops).not.toHaveBeenCalled()
    expect(categories).not.toHaveBeenCalled()
  })

  it('loads shops only when Find shops is clicked, and keeps the keyword off the request until then', async () => {
    const shops = vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([shop])
    const categories = vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([
      { id: 7, label: 'Dairy' },
    ])

    render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )

    await chooseVadodara()
    expect(shops).not.toHaveBeenCalled()
    await new Promise((resolve) => window.setTimeout(resolve, 50))
    expect(categories).not.toHaveBeenCalled()
    expect((screen.getByRole('combobox', { name: 'Address' }) as HTMLInputElement).value).toBe('Vadodara')

    fireEvent.change(screen.getByRole('searchbox', { name: 'Category or shop' }), { target: { value: 'srk' } })
    await new Promise((resolve) => window.setTimeout(resolve, 50))
    expect(shops).not.toHaveBeenCalled()
    expect(categories).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: /matching/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Find shops' }))
    await waitFor(() => expect(shops).toHaveBeenCalledTimes(1))
    expect(shops.mock.calls[0]?.[0]).toMatchObject({
      exploreAll: false,
      keyword: 'srk',
      location: vadodara,
    })
    expect(screen.getByRole('heading', { name: 'Shops for srk' })).toBeTruthy()
    await waitFor(() => expect(categories).toHaveBeenCalledTimes(isLiveApi() ? 1 : 0))
    if (isLiveApi()) expect(categories.mock.calls[0]?.[0]).toMatchObject({ serviceArea: '390001' })
    fireEvent.click(screen.getByRole('button', { name: 'Find shops' }))
    await new Promise((resolve) => window.setTimeout(resolve, 50))
    expect(shops).toHaveBeenCalledTimes(1)
    expect(categories).toHaveBeenCalledTimes(isLiveApi() ? 1 : 0)
    expect(screen.queryByText(/Shops near/)).toBeNull()
    expect(screen.queryByText(/“srk”/)).toBeNull()
  })

  it('reloads the shop list for the last Find shops search, including the shop name', async () => {
    const shops = vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([shop])
    const categories = vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([])

    const first = render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )
    await chooseVadodara()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Category or shop' }), { target: { value: 'DXN' } })
    expect(shops).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Find shops' }))
    await waitFor(() => expect(shops).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(categories).toHaveBeenCalledTimes(isLiveApi() ? 1 : 0))
    first.unmount()

    render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )
    await waitFor(() => expect(shops).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(categories).toHaveBeenCalledTimes(isLiveApi() ? 2 : 0))
    expect(shops.mock.calls.at(-1)?.[0]).toMatchObject({ keyword: 'DXN', location: vadodara })
    expect((screen.getByRole('searchbox', { name: 'Category or shop' }) as HTMLInputElement).value).toBe('DXN')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Category or shop' }), { target: { value: 'DXN Manufacturing' } })
    await new Promise((resolve) => window.setTimeout(resolve, 50))
    expect(shops).toHaveBeenCalledTimes(2)
  })

  it('does not list shops or categories for a saved pincode until Find shops', async () => {
    localStorage.setItem('md-delivery-location', JSON.stringify(vadodara))
    const shops = vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([])
    const categories = vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([
      { id: 4, label: 'Grocery' },
    ])

    render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Find shops' })).toBeTruthy()
    await new Promise((resolve) => window.setTimeout(resolve, 50))
    expect(categories).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Grocery' })).toBeNull()
    expect(shops).not.toHaveBeenCalled()
  })

  it('loads the chosen category without requesting categories again', async () => {
    const shops = vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([shop])
    const categories = vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([
      { id: 7, label: 'Dairy' },
    ])

    render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )

    await chooseVadodara()
    fireEvent.click(screen.getByRole('button', { name: 'Find shops' }))
    await waitFor(() => expect(shops).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(categories).toHaveBeenCalledTimes(isLiveApi() ? 1 : 0))
    if (!isLiveApi()) return

    fireEvent.click(await screen.findByRole('button', { name: 'Dairy' }))
    await waitFor(() => expect(shops).toHaveBeenCalledTimes(2))
    expect(shops.mock.calls.at(-1)?.[0]).toMatchObject({ categoryId: 7, location: vadodara })
    expect(categories).toHaveBeenCalledTimes(1)
  })

  it('clears the address, shop name, and results', async () => {
    const shops = vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([])
    vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([])

    render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )

    await chooseVadodara()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Category or shop' }), { target: { value: 'srk' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find shops' }))
    await waitFor(() => expect(shops).toHaveBeenCalledTimes(1))
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort shops' }), { target: { value: 'name' } })
    await waitFor(() => expect(shops).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText('Looking for neighbourhood shops')).toBeNull())
    expect(screen.queryByRole('heading', { name: 'Shops for srk' })).toBeNull()
    expect(screen.queryByText('No shops match srk.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect((screen.getByRole('combobox', { name: 'Address' }) as HTMLInputElement).value).toBe('')
    expect((screen.getByRole('searchbox', { name: 'Category or shop' }) as HTMLInputElement).value).toBe('')
    expect((screen.getByRole('combobox', { name: 'Sort shops' }) as HTMLSelectElement).value).toBe('near')
    expect(shops).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem('md-delivery-location')).toBeNull()
    expect(sessionStorage.getItem('md-market-search')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Enter your address' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Shops' })).toBeNull()
    expect(screen.queryByText('Shops for this address')).toBeNull()
    expect(screen.queryByText('Choose your address from the suggestions, then click Find shops.')).toBeNull()
  })

  it('shows each shop category once, as a tag', async () => {
    vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([shop])
    vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([])

    render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )

    await chooseVadodara()
    fireEvent.click(screen.getByRole('button', { name: 'Find shops' }))
    const card = await screen.findByRole('link', { name: /Mithra Test Store/ })
    expect(card.textContent).toContain('Local owner')
    expect(card.textContent).not.toContain('Taking orders')
    expect(card.textContent).not.toContain('Delivers here')
    expect(card.querySelectorAll('.market-card-tag')).toHaveLength(2)
    expect(card.textContent).toContain('Fresh Milk')
    expect(card.textContent).toContain('Ghee & Butter')
  })

  it('does not read shops when the page opens twice in development', async () => {
    const shops = vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([])
    vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([])

    render(
      <StrictMode>
        <MemoryRouter>
          <StoreListPage />
        </MemoryRouter>
      </StrictMode>,
    )

    expect(await screen.findByRole('heading', { name: 'Enter your address' })).toBeTruthy()
    expect(shops).not.toHaveBeenCalled()
  })

  it('keeps the browser back button on the homepage when the market is the first page', async () => {
    vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([])
    vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([])
    window.history.replaceState({ idx: 0, key: 'default', usr: null }, '', '/stores')

    render(
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<h1>Home</h1>} />
          <Route path="/stores" element={<StoreListPage />} />
        </Routes>
      </BrowserRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Enter your address' })).toBeTruthy()
    expect(window.location.pathname).toBe('/stores')
    expect(window.history.state.idx).toBe(1)

    window.history.back()
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(window.location.pathname).toBe('/')
  })

  it('keeps Taking orders, Delivers here, and sort after the page unmounts', async () => {
    const shops = vi.spyOn(catalogService, 'listNeighbourhoodShops').mockResolvedValue([shop])
    vi.spyOn(catalogService, 'listAreaCategories').mockResolvedValue([])

    const first = render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )
    await chooseVadodara()
    fireEvent.click(screen.getByRole('button', { name: 'Find shops' }))
    await screen.findByRole('link', { name: /Mithra Test Store/ })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Delivers here' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Taking orders' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort shops' }), { target: { value: 'rating' } })
    await waitFor(() => expect(shops.mock.calls.at(-1)?.[0]).toMatchObject({
      takingOrders: false,
      deliversHere: false,
      sort: 'rating',
    }))
    const calls = shops.mock.calls.length
    first.unmount()

    render(
      <MemoryRouter>
        <StoreListPage />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Shops' })).toBeTruthy()
    await waitFor(() => expect(shops).toHaveBeenCalledTimes(calls + 1))
    expect(shops.mock.calls.at(-1)?.[0]).toMatchObject({
      keyword: '',
      location: vadodara,
      exploreAll: false,
    })
    expect((screen.getByRole('checkbox', { name: 'Taking orders' }) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByRole('checkbox', { name: 'Delivers here' }) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByRole('combobox', { name: 'Sort shops' }) as HTMLSelectElement).value).toBe('rating')
  })
})
