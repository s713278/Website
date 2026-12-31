// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { platformVendorsService, type PlatformPage, type PlatformVendorRow } from '@/shared/api'
import { AdminVendorsPage } from './AdminVendorsPage'
import { deferred } from '@/test/deferred'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function pageOf(items: PlatformVendorRow[], extra: Partial<PlatformPage<PlatformVendorRow>> = {}): PlatformPage<PlatformVendorRow> {
  return { items, page: 0, pageSize: 10, totalElements: items.length, totalPages: 1, ...extra }
}

const PICKLES: PlatformVendorRow = {
  id: 9001,
  name: 'Sample Pickle House',
  phone: '5550000101',
  ownerName: 'Meera Nair',
  businessType: 'Traditional Foods',
  vendorStatus: 'ACTIVE',
  approvalStatus: 'APPROVED',
  subscriptionStatus: 'ACTIVE',
  createdAt: '05-01-2026',
  liveAt: '08-01-2026',
  areas: ['560038'],
}

const BARE: PlatformVendorRow = {
  id: 9002,
  name: 'Sample Spice Corner',
  phone: null,
  ownerName: null,
  businessType: null,
  vendorStatus: null,
  approvalStatus: null,
  subscriptionStatus: null,
  createdAt: null,
  liveAt: null,
  areas: [],
}

function vendorRow(name: string) {
  return screen.findByRole('row', { name: new RegExp(name) })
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

function renderPage(initialEntry: string | { pathname: string; state?: unknown } = '/admin/vendors') {
  function ManagedTarget() {
    const location = useLocation()
    return (
      <div>
        <output aria-label="Target path">{location.pathname}</output>
        <output aria-label="Target state">{JSON.stringify(location.state)}</output>
      </div>
    )
  }

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/admin/vendors" element={<AdminVendorsPage />} />
        <Route path="/admin/vendors/catalog" element={<ManagedTarget />} />
        <Route path="/admin/vendors/catalog/:vendorId" element={<ManagedTarget />} />
        <Route path="/admin/vendors/new" element={<ManagedTarget />} />
        <Route path="/admin/stores/:vendorId/overview" element={<ManagedTarget />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AdminVendorsPage', () => {
  it('lists vendors with id beside the name, created and live dates, and quiet dashes for omitted fields', async () => {
    renderPage()

    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Store',
      'Status',
      'Approval',
      'Created',
      'Live at',
      'Subscription status',
      'Contact',
      'Actions',
    ])
    expect(cellsOf(await vendorRow('Sample Pickle House'))).toEqual([
      '9001Sample Pickle House',
      'Active',
      'Approved',
      '5 Jan 2026',
      '8 Jan 2026',
      'Paid',
      '+91 55500 00101',
      'Catalog',
    ])

    // Fields omitted by the Live API show a quiet dash, never guessed values.
    expect(cellsOf(await vendorRow('Sample Spice Corner'))).toEqual([
      '9002Sample Spice Corner',
      '—',
      '—',
      '—',
      '—',
      '—',
      '—',
      'Catalog',
    ])

    expect(lastQuery()).toEqual({ page: 0, pageSize: 10, searchKey: '', status: '', subscriptionStatus: '' })
  })

  it('shows account status and approval status as separate columns', async () => {
    const row = (id: number, vendorStatus: string | null, approvalStatus: string | null): PlatformVendorRow => ({
      ...BARE,
      id,
      name: `Store ${id}`,
      vendorStatus,
      approvalStatus,
    })
    listVendors.mockResolvedValue(pageOf([
      row(1, 'ACTIVE', 'APPROVED'),
      row(2, 'INACTIVE', 'PENDING'),
      row(3, 'ACTIVE', 'PENDING'),
      row(4, 'SUSPENDED', 'APPROVED'),
      row(5, 'ACTIVE', 'REJECTED'),
      row(6, 'ACTIVE', null),
    ]))
    renderPage()

    const cells = await Promise.all([1, 2, 3, 4, 5, 6].map(async (id) => cellsOf(await vendorRow(`Store ${id}`))))
    expect(cells.map((rowCells) => rowCells[1])).toEqual(['Active', 'Inactive', 'Active', 'Suspended', 'Active', 'Active'])
    expect(cells.map((rowCells) => rowCells[2])).toEqual(['Approved', 'Pending', 'Pending', 'Approved', 'Rejected', '—'])
  })

  it('links to Import catalog and Add vendor with active list state, and keeps rows free of mutating controls', async () => {
    renderPage()
    const pickles = await vendorRow('Sample Pickle House')
    expect(within(pickles).queryByRole('button')).toBeNull()
    expect(within(pickles).getByRole('link', { name: 'Sample Pickle House' }).getAttribute('href')).toBe(
      '/admin/stores/9001/overview',
    )
    expect(within(pickles).getByRole('link', { name: 'Catalog' }).getAttribute('href')).toBe(
      '/admin/vendors/catalog/9001',
    )

    const addLink = screen.getByRole('link', { name: 'Add vendor' })
    expect(addLink.getAttribute('href')).toBe('/admin/vendors/new')

    const importLink = screen.getByRole('link', { name: 'Import catalog' })
    expect(importLink.getAttribute('href')).toBe('/admin/vendors/catalog')

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search vendors' }), { target: { value: 'Pickle' } })
    fireEvent.change(screen.getByLabelText('Store status'), { target: { value: 'ACTIVE' } })
    fireEvent.change(screen.getByLabelText('Subscription status'), { target: { value: 'ACTIVE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(lastQuery()).toMatchObject({
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
      page: 0,
      pageSize: 10,
    }))

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '20' } })
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 0, pageSize: 20 }))

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 1, pageSize: 20 }))

    fireEvent.click(importLink)

    expect((await screen.findByLabelText('Target path')).textContent).toBe('/admin/vendors/catalog')
    expect(JSON.parse(screen.getByLabelText('Target state').textContent ?? 'null')).toEqual({
      vendorsList: {
        searchKey: 'Pickle',
        status: 'ACTIVE',
        subscriptionStatus: 'ACTIVE',
        page: 1,
        pageSize: 20,
      },
    })
  })

  it('links each row Catalog action to /admin/vendors/catalog/:vendorId carrying vendorsList and catalogVendor', async () => {
    renderPage()
    await vendorRow('Sample Pickle House')

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search vendors' }), { target: { value: 'Pickle' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(lastQuery()).toMatchObject({ searchKey: 'Pickle', page: 0 }))

    const pickles = await vendorRow('Sample Pickle House')
    fireEvent.click(within(pickles).getByRole('link', { name: 'Catalog' }))

    expect((await screen.findByLabelText('Target path')).textContent).toBe('/admin/vendors/catalog/9001')
    expect(JSON.parse(screen.getByLabelText('Target state').textContent ?? 'null')).toEqual({
      vendorsList: {
        searchKey: 'Pickle',
        status: '',
        subscriptionStatus: '',
        page: 0,
        pageSize: 10,
      },
      catalogVendor: {
        id: 9001,
        name: 'Sample Pickle House',
        mobile: '5550000101',
      },
    })
  })

  it('links each store name to its managed overview carrying active search, filters, page, and page size', async () => {
    renderPage()
    await vendorRow('Sample Pickle House')

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search vendors' }), { target: { value: 'Pickle' } })
    fireEvent.change(screen.getByLabelText('Store status'), { target: { value: 'ACTIVE' } })
    fireEvent.change(screen.getByLabelText('Subscription status'), { target: { value: 'ACTIVE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(lastQuery()).toMatchObject({
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
      page: 0,
      pageSize: 10,
    }))

    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '20' } })
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 0, pageSize: 20 }))

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 1, pageSize: 20 }))

    fireEvent.click(screen.getByRole('link', { name: 'Sample Pickle House' }))

    expect((await screen.findByLabelText('Target path')).textContent).toBe('/admin/stores/9001/overview')
    expect(JSON.parse(screen.getByLabelText('Target state').textContent ?? 'null')).toEqual({
      vendorsList: {
        searchKey: 'Pickle',
        status: 'ACTIVE',
        subscriptionStatus: 'ACTIVE',
        page: 1,
        pageSize: 20,
      },
    })
  })

  it('restores search, filters, page, and page size when returning with router state', async () => {
    renderPage({
      pathname: '/admin/vendors',
      state: {
        vendorsList: {
          searchKey: 'Dairy',
          status: 'INACTIVE',
          subscriptionStatus: 'TRIAL_ACTIVE',
          page: 1,
          pageSize: 20,
        },
      },
    })

    await vendorRow('Sample Pickle House')

    expect(lastQuery()).toEqual({
      page: 1,
      pageSize: 20,
      searchKey: 'Dairy',
      status: 'INACTIVE',
      subscriptionStatus: 'TRIAL_ACTIVE',
    })
    expect((screen.getByRole('searchbox', { name: 'Search vendors' }) as HTMLInputElement).value).toBe('Dairy')
    expect((screen.getByLabelText('Store status') as HTMLSelectElement).value).toBe('INACTIVE')
    expect((screen.getByLabelText('Subscription status') as HTMLSelectElement).value).toBe('TRIAL_ACTIVE')
    expect((screen.getByLabelText('Rows per page') as HTMLSelectElement).value).toBe('20')
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy()
  })

  it('runs queries only on explicit Search submit, resets to page 1, and clears active filters', async () => {
    renderPage()
    await vendorRow('Sample Pickle House')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastQuery()?.page).toBe(1))
    const callsBeforeEdits = listVendors.mock.calls.length

    const search = screen.getByRole('searchbox', { name: 'Search vendors' }) as HTMLInputElement
    const storeState = screen.getByLabelText('Store status') as HTMLSelectElement
    const billingState = screen.getByLabelText('Subscription status') as HTMLSelectElement

    // Typing or changing dropdowns must not refetch until Search is submitted.
    fireEvent.change(search, { target: { value: ' Pickle ' } })
    fireEvent.change(storeState, { target: { value: 'ACTIVE' } })
    fireEvent.change(billingState, { target: { value: 'ACTIVE' } })
    expect(listVendors).toHaveBeenCalledTimes(callsBeforeEdits)

    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(lastQuery()).toEqual({
      page: 0,
      pageSize: 10,
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    }))

    const clearButton = await screen.findByRole('button', { name: 'Clear filters' })
    fireEvent.click(clearButton)

    await waitFor(() => expect(lastQuery()).toEqual({
      page: 0,
      pageSize: 10,
      searchKey: '',
      status: '',
      subscriptionStatus: '',
    }))
    expect(search.value).toBe('')
    expect(storeState.value).toBe('')
    expect(billingState.value).toBe('')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })

  it('offers 10 and 20 rows per page (default 10) and resets to page 1 on page-size change', async () => {
    renderPage()
    await vendorRow('Sample Pickle House')
    expect(screen.getByText('Page 1 of 2')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true)

    const sizeSelect = screen.getByLabelText('Rows per page') as HTMLSelectElement
    expect(Array.from(sizeSelect.options, (option) => option.value)).toEqual(['10', '20'])
    expect(sizeSelect.value).toBe('10')

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 1, pageSize: 10 }))

    fireEvent.change(sizeSelect, { target: { value: '20' } })
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 0, pageSize: 20 }))
  })

  it('aborts prior in-flight queries and ignores stale responses on rapid searches', async () => {
    const firstSearch = deferred<PlatformPage<PlatformVendorRow>>()
    const secondSearch = deferred<PlatformPage<PlatformVendorRow>>()

    renderPage()
    await vendorRow('Sample Pickle House')

    listVendors
      .mockReturnValueOnce(firstSearch.promise)
      .mockReturnValueOnce(secondSearch.promise)

    const search = screen.getByRole('searchbox', { name: 'Search vendors' })
    fireEvent.change(search, { target: { value: 'Old' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const firstSignal = listVendors.mock.lastCall?.[1]?.signal
    expect(firstSignal?.aborted).toBe(false)

    fireEvent.change(search, { target: { value: 'Fresh' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(firstSignal?.aborted).toBe(true)

    secondSearch.resolve(pageOf([{ ...PICKLES, id: 9102, name: 'Fresh Match Store' }]))
    expect(await vendorRow('Fresh Match Store')).toBeTruthy()

    // Stale earlier response resolves later and must not overwrite the current list.
    firstSearch.resolve(pageOf([{ ...PICKLES, id: 9101, name: 'Stale Match Store' }]))
    await waitFor(() => expect(screen.queryByText('Stale Match Store')).toBeNull())
    expect(screen.getByText('Fresh Match Store')).toBeTruthy()
  })

  it('says so when no vendor matches', async () => {
    listVendors.mockResolvedValue(pageOf([]))
    renderPage()
    expect(await screen.findByText('No vendors match')).toBeTruthy()
  })

  it('promises only store-name search, the one match the Live API has shown', async () => {
    renderPage()
    const search = await screen.findByRole('searchbox', { name: 'Search vendors' })
    expect(search.getAttribute('placeholder')).toBe('Search by store name…')
  })

  // jsdom has no layout, so this pins the classes that stop the filters overflowing beside the side rail.
  it('lets the filter row wrap and the search column shrink', async () => {
    renderPage()
    await vendorRow('Sample Pickle House')

    const form = screen.getByRole('search')
    expect(form.className).toContain('md:flex-wrap')
    expect(form.className).not.toContain('flex-nowrap')

    const searchBox = within(form).getByRole('searchbox', { name: 'Search vendors' })
    // The SearchField root is a grid item: without min-w-0 the input's own width widens the column.
    expect(searchBox.closest('div')?.classList.contains('min-w-0')).toBe(true)
  })

  it('shows a skeleton while loading, and a retryable error when the list fails', async () => {
    listVendors.mockRejectedValueOnce(new Error('offline'))
    renderPage()
    expect(screen.getByRole('status', { name: 'Loading vendors' })).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await vendorRow('Sample Pickle House')).toBeTruthy()
  })
})
