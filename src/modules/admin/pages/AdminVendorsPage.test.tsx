// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { platformVendorsService, type PlatformPage, type PlatformVendorRow } from '@/shared/api'
import { AdminVendorsPage } from './AdminVendorsPage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function pageOf(items: PlatformVendorRow[], extra: Partial<PlatformPage<PlatformVendorRow>> = {}): PlatformPage<PlatformVendorRow> {
  return { items, page: 0, pageSize: 10, totalElements: items.length, totalPages: 1, ...extra }
}

const PICKLES: PlatformVendorRow = { id: 9001, name: 'Sample Pickle House', phone: '5550000101', vendorStatus: 'ACTIVE', approvalStatus: 'APPROVED', areas: ['560038'] }
const BARE: PlatformVendorRow = { id: 9002, name: 'Sample Spice Corner', phone: null, vendorStatus: null, approvalStatus: null, areas: [] }

function vendorRow(name: string) {
  return screen.findByRole('row', { name: new RegExp(`^${name}`) })
}

function cellsOf(row: HTMLElement) {
  return Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent)
}

let listVendors: MockInstance<typeof platformVendorsService.list>

beforeEach(() => {
  listVendors = vi.spyOn(platformVendorsService, 'list').mockResolvedValue(pageOf([PICKLES, BARE], { totalElements: 14, totalPages: 2 }))
})

function lastQuery() {
  return listVendors.mock.lastCall?.[0]
}

describe('AdminVendorsPage', () => {
  it('lists vendors as store, area and store state, without a vendor total', async () => {
    render(<AdminVendorsPage />)

    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Store', 'Area', 'Store state'])
    expect(cellsOf(await vendorRow('Sample Pickle House'))).toEqual(['Sample Pickle House5550000101', '560038', 'Open'])

    // A field the backend did not send is left out, never guessed.
    expect(cellsOf(await vendorRow('Sample Spice Corner'))).toEqual(['Sample Spice Corner', '', ''])

    expect(screen.queryByText(/\b14\b/)).toBeNull()
    expect(lastQuery()).toEqual({ page: 0, pageSize: 10, searchKey: '' })
  })

  it('reads the store state from the account and approval states, as the vendor side ranks them', async () => {
    const row = (id: number, vendorStatus: string | null, approvalStatus: string | null): PlatformVendorRow =>
      ({ id, name: `Store ${id}`, phone: null, vendorStatus, approvalStatus, areas: [] })
    listVendors.mockResolvedValue(pageOf([
      row(1, 'ACTIVE', 'APPROVED'),
      row(2, 'INACTIVE', 'PENDING'),
      row(3, 'ACTIVE', 'PENDING'),
      row(4, 'SUSPENDED', 'APPROVED'),
      row(5, 'ACTIVE', 'REJECTED'),
      row(6, 'ACTIVE', null),
    ]))
    render(<AdminVendorsPage />)

    const states = await Promise.all([1, 2, 3, 4, 5, 6].map(async (id) => cellsOf(await vendorRow(`Store ${id}`))[2]))
    expect(states).toEqual(['Open', 'Setting up', 'Under review', 'Suspended', 'Rejected', ''])
  })

  it('shows the first area a store serves and how many more', async () => {
    listVendors.mockResolvedValue(pageOf([{ ...PICKLES, areas: ['560001', '560025', '560034'] }]))
    render(<AdminVendorsPage />)
    const area = cellsOf(await vendorRow('Sample Pickle House'))[1]
    expect(area).toBe('560001 +2')
  })

  it('offers nothing that changes a vendor', async () => {
    render(<AdminVendorsPage />)
    const pickles = await vendorRow('Sample Pickle House')
    expect(within(pickles).queryByRole('button')).toBeNull()
    expect(within(pickles).queryByRole('link')).toBeNull()
  })

  it('searches by business name from the first page', async () => {
    render(<AdminVendorsPage />)
    await vendorRow('Sample Pickle House')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastQuery()?.page).toBe(1))

    const search = screen.getByRole('searchbox', { name: 'Search vendors' }) as HTMLInputElement
    // The backend's search matches the business name only, so the box promises no more.
    expect(search.placeholder).toBe('Search by business name…')
    fireEvent.change(search, { target: { value: ' Pickle ' } })

    await waitFor(() => expect(lastQuery()).toEqual({ page: 0, pageSize: 10, searchKey: 'Pickle' }))
  })

  it('pages through and changes how many rows a page shows', async () => {
    render(<AdminVendorsPage />)
    await vendorRow('Sample Pickle House')
    expect(screen.getByText('Page 1 of 2')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 1, pageSize: 10 }))

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '25' } })
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 0, pageSize: 25 }))
  })

  it('says so when no vendor matches', async () => {
    listVendors.mockResolvedValue(pageOf([]))
    render(<AdminVendorsPage />)
    expect(await screen.findByText('No vendors match')).toBeTruthy()
    expect(screen.getByText('Try another business name.')).toBeTruthy()
  })

  it('shows a skeleton while loading, and a retryable error when the list fails', async () => {
    listVendors.mockRejectedValueOnce(new Error('offline'))
    render(<AdminVendorsPage />)
    expect(screen.getByRole('status', { name: 'Loading vendors' })).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await vendorRow('Sample Pickle House')).toBeTruthy()
  })
})
