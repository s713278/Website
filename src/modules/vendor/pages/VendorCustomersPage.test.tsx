// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { VendorAccountContext, type VendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import {
  vendorCustomersService,
  type VendorCustomerPage,
  type VendorCustomerRow,
} from '@/shared/api'
import { VendorCustomersPage } from './VendorCustomersPage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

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
      businessName: 'Sample Pickle House',
      storeIdentifier: 'sample-pickle-house',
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

function pageOf(
  items: VendorCustomerRow[],
  extra: Partial<VendorCustomerPage> = {},
): VendorCustomerPage {
  return {
    items,
    page: 0,
    pageSize: 20,
    totalElements: items.length,
    totalPages: 1,
    ...extra,
  }
}

const ANANYA: VendorCustomerRow = { id: '7001', name: 'Ananya Rao', mobile: '5550000201' }
const KARTHIK: VendorCustomerRow = { id: '7002', name: 'Karthik Menon', mobile: '5550000202' }
const NO_NAME: VendorCustomerRow = { id: '7003', name: null, mobile: '5550000203' }
const NO_PHONE: VendorCustomerRow = { id: '7004', name: 'Quiet Customer', mobile: null }

function renderPage(overrides: Partial<Pick<VendorAccount, 'vendorId' | 'mode' | 'basePath'>> = {}) {
  return render(
    <MemoryRouter>
      <VendorAccountContext.Provider value={account(overrides)}>
        <VendorCustomersPage />
      </VendorAccountContext.Provider>
    </MemoryRouter>,
  )
}

let listCustomers: MockInstance<typeof vendorCustomersService.list>

beforeEach(() => {
  listCustomers = vi
    .spyOn(vendorCustomersService, 'list')
    .mockResolvedValue(pageOf([ANANYA, KARTHIK], { totalElements: 24, totalPages: 2 }))
})

describe('VendorCustomersPage', () => {
  it('shows loading placeholders, then renders Customer and Mobile columns with Call and WhatsApp actions', async () => {
    const first = deferred<VendorCustomerPage>()
    listCustomers.mockReturnValueOnce(first.promise)

    renderPage({ vendorId: '9001', mode: 'managed', basePath: '/admin/stores/9001' })

    expect(screen.getByRole('status', { name: 'Loading customers' })).toBeTruthy()
    expect(listCustomers).toHaveBeenCalledWith(
      '9001',
      { page: 0, pageSize: 20, mobile: '' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )

    await act(async () => {
      first.resolve(pageOf([ANANYA, NO_NAME, NO_PHONE]))
    })

    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Customer',
      'Mobile',
    ])

    const ananyaRow = screen.getByRole('row', { name: /Ananya Rao/ })
    expect(within(ananyaRow).getByText('55500 00201')).toBeTruthy()
    expect(within(ananyaRow).getByRole('link', { name: 'Call' }).getAttribute('href')).toBe(
      'tel:+915550000201',
    )
    const waLink = within(ananyaRow).getByRole('link', { name: 'WhatsApp' })
    expect(waLink.getAttribute('href')).toBe('https://wa.me/915550000201')
    expect(waLink.getAttribute('target')).toBe('_blank')
    expect(waLink.getAttribute('rel')).toBe('noreferrer')

    // Missing name shows a quiet dash instead of repeating the phone number; missing mobile omits actions.
    const noNameRow = screen.getByRole('row', { name: /55500 00203/ })
    expect(noNameRow.querySelector('th')?.textContent).toBe('—')
    expect(within(noNameRow).getByRole('link', { name: 'Call' })).toBeTruthy()

    const noPhoneRow = screen.getByRole('row', { name: /Quiet Customer/ })
    expect(noPhoneRow.querySelector('td')?.textContent).toBe('—')
    expect(within(noPhoneRow).queryByRole('link', { name: 'Call' })).toBeNull()
    expect(within(noPhoneRow).queryByRole('link', { name: 'WhatsApp' })).toBeNull()
  })

  it('runs mobile search only on explicit submit, shows Clear when active, and resets to page 1', async () => {
    renderPage()
    await screen.findByText('Ananya Rao')
    expect(listCustomers).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()

    // Move to page 2 first so we verify Search resets to page 1.
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() =>
      expect(listCustomers.mock.lastCall?.[1]).toEqual({ page: 1, pageSize: 20, mobile: '' }),
    )
    expect(listCustomers).toHaveBeenCalledTimes(2)

    // Typing does NOT trigger a fetch.
    const input = screen.getByRole('searchbox', { name: 'Search by mobile number' })
    fireEvent.change(input, { target: { value: '55500 00202' } })
    expect(listCustomers).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()

    // Submitting sends digits and resets page to 0.
    listCustomers.mockResolvedValueOnce(pageOf([KARTHIK], { totalElements: 1, totalPages: 1 }))
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() =>
      expect(listCustomers.mock.lastCall?.[1]).toEqual({
        page: 0,
        pageSize: 20,
        mobile: '5550000202',
      }),
    )
    expect(await screen.findByText('Karthik Menon')).toBeTruthy()
    expect(screen.queryByText('Ananya Rao')).toBeNull()

    // Clear restores the unfiltered list and hides itself.
    const clearButton = screen.getByRole('button', { name: 'Clear' })
    fireEvent.click(clearButton)

    await waitFor(() =>
      expect(listCustomers.mock.lastCall?.[1]).toEqual({ page: 0, pageSize: 20, mobile: '' }),
    )
    expect((input as HTMLInputElement).value).toBe('')
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
  })

  it('offers 5 and 20 rows per page (default 20) and resets to page 1 on page-size change', async () => {
    renderPage()
    await screen.findByText('Ananya Rao')

    const picker = screen.getByLabelText('Rows per page') as HTMLSelectElement
    expect(Array.from(picker.options, (option) => option.value)).toEqual(['5', '20'])
    expect(picker.value).toBe('20')

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() =>
      expect(listCustomers.mock.lastCall?.[1]).toEqual({ page: 1, pageSize: 20, mobile: '' }),
    )

    fireEvent.change(picker, { target: { value: '5' } })
    await waitFor(() =>
      expect(listCustomers.mock.lastCall?.[1]).toEqual({ page: 0, pageSize: 5, mobile: '' }),
    )
    expect(screen.getByText('Page 1 of 2')).toBeTruthy()
  })

  it('shows tailored empty states for unfiltered and filtered empty lists', async () => {
    listCustomers.mockResolvedValueOnce(pageOf([]))
    renderPage()

    expect(await screen.findByText('No customers yet.')).toBeTruthy()

    listCustomers.mockResolvedValueOnce(pageOf([]))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search by mobile number' }), {
      target: { value: '5559999999' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    expect(await screen.findByText('No customers match')).toBeTruthy()
  })

  it('renders LoadError on failure and recovers when retried', async () => {
    listCustomers
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(pageOf([ANANYA]))

    renderPage()

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Network down')

    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText('Ananya Rao')).toBeTruthy()
    expect(listCustomers).toHaveBeenCalledTimes(2)
  })

  it('aborts the superseded request and ignores late stale responses', async () => {
    const first = deferred<VendorCustomerPage>()
    const second = deferred<VendorCustomerPage>()
    listCustomers
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)

    renderPage()

    const firstSignal = listCustomers.mock.calls[0][2]?.signal
    expect(firstSignal?.aborted).toBe(false)

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search by mobile number' }), {
      target: { value: '5550000202' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(2))
    expect(firstSignal?.aborted).toBe(true)

    await act(async () => {
      second.resolve(pageOf([KARTHIK], { totalElements: 1, totalPages: 1 }))
    })
    expect(await screen.findByText('Karthik Menon')).toBeTruthy()

    // Late arrival of the superseded request must not overwrite the newer search result.
    await act(async () => {
      first.resolve(pageOf([ANANYA], { totalElements: 1, totalPages: 1 }))
    })
    expect(screen.getByText('Karthik Menon')).toBeTruthy()
    expect(screen.queryByText('Ananya Rao')).toBeNull()
  })
})
