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

const PICKLES: PlatformVendorRow = { id: 9001, name: 'Sample Pickle House', phone: '5550000101', vendorStatus: 'ACTIVE', approvalStatus: 'APPROVED' }
const BARE: PlatformVendorRow = { id: 9002, name: 'Sample Spice Corner', phone: null, vendorStatus: null, approvalStatus: null }

let listVendors: MockInstance<typeof platformVendorsService.list>

beforeEach(() => {
  listVendors = vi.spyOn(platformVendorsService, 'list').mockResolvedValue(pageOf([PICKLES, BARE], { totalElements: 14, totalPages: 2 }))
})

function lastQuery() {
  return listVendors.mock.lastCall?.[0]
}

describe('AdminVendorsPage', () => {
  it('lists vendors with their id, phone and store state, and how many there are', async () => {
    render(<AdminVendorsPage />)

    const pickles = await screen.findByRole('listitem', { name: 'Sample Pickle House' })
    expect(within(pickles).getByText('ID 9001')).toBeTruthy()
    expect(within(pickles).getByText('5550000101')).toBeTruthy()
    expect(within(pickles).getByText('Active')).toBeTruthy()
    expect(within(pickles).getByText('Approved')).toBeTruthy()

    // A field the backend did not send is left out, never guessed.
    const bare = screen.getByRole('listitem', { name: 'Sample Spice Corner' })
    expect(bare.textContent).toBe('Sample Spice CornerID 9002')

    expect(screen.getByText('14').parentElement?.textContent).toMatch(/^14\s*vendors$/)
    expect(lastQuery()).toEqual({ page: 0, pageSize: 10, searchKey: '' })
  })

  it('offers nothing that changes a vendor', async () => {
    render(<AdminVendorsPage />)
    const pickles = await screen.findByRole('listitem', { name: 'Sample Pickle House' })
    expect(within(pickles).queryByRole('button')).toBeNull()
    expect(within(pickles).queryByRole('link')).toBeNull()
  })

  it('searches by business name from the first page', async () => {
    render(<AdminVendorsPage />)
    await screen.findByRole('listitem', { name: 'Sample Pickle House' })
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
    await screen.findByRole('listitem', { name: 'Sample Pickle House' })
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

    expect(await screen.findByRole('listitem', { name: 'Sample Pickle House' })).toBeTruthy()
  })
})
