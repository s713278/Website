// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  platformCategoriesService,
  platformProductsService,
  type PlatformCategory,
  type PlatformPage,
  type PlatformProductRow,
  type PlatformProductStats,
} from '@/shared/api'
import { AdminProductsPage } from './AdminProductsPage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const CATEGORIES: PlatformCategory[] = [
  { id: 12, name: 'Dairy', businessType: 'Grocery', businessTypeId: 3, imageUrl: null, description: null },
  { id: 14, name: 'Spices', businessType: 'Grocery', businessTypeId: 3, imageUrl: null, description: null },
]

function row(id: number, name: string, extra: Partial<PlatformProductRow> = {}): PlatformProductRow {
  return { id, name, categoryName: 'Dairy', imageUrl: null, needsPhoto: false, needsFeatures: false, ...extra }
}

function pageOf(items: PlatformProductRow[], extra: Partial<PlatformPage<PlatformProductRow>> = {}): PlatformPage<PlatformProductRow> {
  return { items, page: 0, pageSize: 10, totalElements: items.length, totalPages: 1, ...extra }
}

const STATS: PlatformProductStats = { total: 18, needsPhoto: 6, needsFeatures: 5 }

let listProducts: MockInstance<typeof platformProductsService.list>
let getStats: MockInstance<typeof platformProductsService.getStats>

beforeEach(() => {
  vi.spyOn(platformCategoriesService, 'listAll').mockResolvedValue(CATEGORIES)
  listProducts = vi.spyOn(platformProductsService, 'list').mockResolvedValue(pageOf([
    row(1003, 'Whole Milk 1L', { imageUrl: 'https://cdn.example.test/milk.webp' }),
    row(1004, 'A2 Ghee 500ml', { needsPhoto: true, needsFeatures: true }),
  ], { totalElements: 18, totalPages: 2 }))
  getStats = vi.spyOn(platformProductsService, 'getStats').mockResolvedValue(STATS)
})

function renderPage(path = '/admin/products') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminProductsPage />
    </MemoryRouter>,
  )
}

function lastListQuery() {
  return listProducts.mock.lastCall?.[0]
}

describe('AdminProductsPage', () => {
  it('lists the first category’s products with their photo, category and need marks, and its counts', async () => {
    renderPage()

    const milk = await screen.findByRole('listitem', { name: 'Whole Milk 1L' })
    expect(within(milk).getByText('Dairy')).toBeTruthy()
    // Decorative: the row is already named by the product.
    expect(milk.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example.test/milk.webp')
    expect(within(milk).queryByText('Needs photo')).toBeNull()

    const ghee = screen.getByRole('listitem', { name: 'A2 Ghee 500ml' })
    expect(within(ghee).getByText('Needs photo')).toBeTruthy()
    expect(within(ghee).getByText('Needs features')).toBeTruthy()

    expect(lastListQuery()).toEqual({ categoryId: 12, page: 0, pageSize: 10, keyword: '', needsPhoto: false, needsFeatures: false })
    expect(getStats).toHaveBeenLastCalledWith({ categoryId: 12 }, expect.anything())

    const counts = await screen.findByRole('list', { name: 'Dairy counts' })
    expect(within(counts).getByText('18').parentElement?.textContent).toMatch(/18\s*products/)
    expect(within(counts).getByText('6').parentElement?.textContent).toMatch(/6\s*need a photo/)
    expect(within(counts).getByText('5').parentElement?.textContent).toMatch(/5\s*need features/)
  })

  it('follows the chosen category with the list and the counts, from the first page', async () => {
    renderPage()
    await screen.findByRole('listitem', { name: 'Whole Milk 1L' })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastListQuery()?.page).toBe(1))

    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '14' } })

    await waitFor(() => expect(lastListQuery()).toMatchObject({ categoryId: 14, page: 0 }))
    expect(getStats).toHaveBeenLastCalledWith({ categoryId: 14 }, expect.anything())
  })

  it('opens on the category named in the address', async () => {
    renderPage('/admin/products?category=14')
    await waitFor(() => expect(lastListQuery()).toMatchObject({ categoryId: 14 }))
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('14')
  })

  it('searches names and filters to products that need a photo or features', async () => {
    renderPage()
    await screen.findByRole('listitem', { name: 'Whole Milk 1L' })

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search products' }), { target: { value: 'ghee' } })
    await waitFor(() => expect(lastListQuery()).toMatchObject({ keyword: 'ghee', page: 0 }))

    fireEvent.click(screen.getByRole('button', { name: 'Needs photo' }))
    await waitFor(() => expect(lastListQuery()).toMatchObject({ needsPhoto: true, needsFeatures: false }))
    expect(screen.getByRole('button', { name: 'Needs photo' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Needs features' }))
    await waitFor(() => expect(lastListQuery()).toMatchObject({ keyword: 'ghee', needsPhoto: true, needsFeatures: true }))
    // The counts describe the category, not the filtered list.
    expect(getStats).toHaveBeenLastCalledWith({ categoryId: 12 }, expect.anything())
  })

  it('pages through and changes how many rows a page shows', async () => {
    renderPage()
    await screen.findByRole('listitem', { name: 'Whole Milk 1L' })
    expect(screen.getByText('Page 1 of 2')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastListQuery()).toMatchObject({ page: 1, pageSize: 10 }))

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '25' } })
    await waitFor(() => expect(lastListQuery()).toMatchObject({ page: 0, pageSize: 25 }))
  })

  it('says so when nothing matches', async () => {
    listProducts.mockResolvedValue(pageOf([]))
    renderPage()
    expect(await screen.findByText('No products match')).toBeTruthy()
  })

  it('shows a skeleton while loading, and a retryable error when the list fails', async () => {
    listProducts.mockRejectedValueOnce(new Error('offline'))
    renderPage()
    expect(screen.getByRole('status', { name: 'Loading products' })).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('listitem', { name: 'Whole Milk 1L' })).toBeTruthy()
  })

  it('shows a retryable error when the categories cannot be read', async () => {
    vi.mocked(platformCategoriesService.listAll).mockRejectedValueOnce(new Error('offline'))
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('listitem', { name: 'Whole Milk 1L' })).toBeTruthy()
  })

  it('keeps the list when the counts fail', async () => {
    getStats.mockRejectedValue(new Error('offline'))
    renderPage()
    expect(await screen.findByRole('listitem', { name: 'Whole Milk 1L' })).toBeTruthy()
    expect(await screen.findByText('Counts unavailable')).toBeTruthy()
  })
})
