// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ApiError, platformCategoriesService, platformVendorsService } from '@/shared/api'
import { AdminVendorCreatePage } from './AdminVendorCreatePage'

vi.mock('@/modules/admin/components/AdminVendorAddressPicker', () => ({
  AdminVendorAddressPicker: ({
    addressId,
    address1,
    onAddress1,
  }: {
    addressId: string
    address1: string
    onAddress1: (value: string) => void
  }) => (
    <input id={addressId} value={address1} onChange={(event) => onAddress1(event.target.value)} />
  ),
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

let createVendor: MockInstance<typeof platformVendorsService.create>

beforeEach(() => {
  vi.spyOn(platformCategoriesService, 'listBusinessTypes').mockResolvedValue([
    { id: 1, name: 'Traditional Foods' },
  ])
  createVendor = vi.spyOn(platformVendorsService, 'create').mockResolvedValue({
    id: 647,
    message: 'Vendor profile created successfully.',
  })
})

function renderPage(state?: unknown) {
  function Target() {
    const location = useLocation()
    return (
      <div>
        <output aria-label="Target path">{location.pathname}</output>
        <output aria-label="Target state">{JSON.stringify(location.state)}</output>
      </div>
    )
  }

  return render(
    <MemoryRouter initialEntries={[{ pathname: '/admin/vendors/new', state }]}>
      <Routes>
        <Route path="/admin/vendors/new" element={<AdminVendorCreatePage />} />
        <Route path="/admin/vendors" element={<Target />} />
        <Route path="/admin/vendors/catalog" element={<Target />} />
        <Route path="/admin/vendors/catalog/:vendorId" element={<Target />} />
      </Routes>
    </MemoryRouter>,
  )
}

async function fillRequired() {
  await screen.findByRole('option', { name: 'Traditional Foods' })
  fireEvent.change(screen.getByLabelText(/Business name/), { target: { value: 'SVADA Traditional Foods' } })
  fireEvent.change(screen.getByLabelText(/Business type/), { target: { value: 'Traditional Foods' } })
  fireEvent.change(screen.getByLabelText(/Owner name/), { target: { value: 'Lakshmi Devi' } })
  fireEvent.change(screen.getByLabelText(/Contact person/), { target: { value: 'Lakshmi Devi' } })
  fireEvent.change(screen.getByLabelText(/Contact number/), { target: { value: '9912149002' } })
  fireEvent.change(screen.getByLabelText(/Fulfilment/), { target: { value: 'HOME_DELIVERY' } })
}

describe('AdminVendorCreatePage', () => {
  it('opens a profile form with no CSV controls and marks the required fields', async () => {
    renderPage()
    await screen.findByRole('option', { name: 'Traditional Foods' })

    expect(screen.getByRole('button', { name: 'Create vendor' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Add vendor' })).toBeNull()
    expect(screen.queryByLabelText(/csv/i)).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()
    for (const label of ['Business name', 'Business type', 'Owner name', 'Contact person', 'Contact number', 'Fulfilment']) {
      expect(screen.getByText(label).textContent).toContain('*')
    }
  })

  it('keeps invalid fields editable and names the problem', async () => {
    renderPage()
    await screen.findByRole('option', { name: 'Traditional Foods' })
    fireEvent.change(screen.getByLabelText(/Contact number/), { target: { value: '12345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create vendor' }))

    expect(await screen.findByText('Enter a 10-digit mobile number starting with 6, 7, 8, or 9.')).toBeTruthy()
    expect(screen.getByText('Business name is required.')).toBeTruthy()
    const phone = screen.getByLabelText(/Contact number/) as HTMLInputElement
    expect(phone.disabled).toBe(false)
    fireEvent.change(phone, { target: { value: '9912149002' } })
    expect(phone.value).toBe('9912149002')
    expect(createVendor).not.toHaveBeenCalled()
  })

  it('shows the created id and message, then opens import with those values', async () => {
    renderPage({ vendorsList: { searchKey: '', status: '', subscriptionStatus: '', page: 0, pageSize: 10 } })
    await fillRequired()
    fireEvent.click(screen.getByRole('button', { name: 'Create vendor' }))

    expect(await screen.findByText('Vendor profile created successfully.')).toBeTruthy()
    expect(screen.getAllByText(/id 647/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/9912149002/).length).toBeGreaterThan(0)
    expect(createVendor).toHaveBeenCalledWith(expect.objectContaining({
      business_name: 'SVADA Traditional Foods',
      contact_number: '9912149002',
      fulfillment_type: 'HOME_DELIVERY',
    }), expect.anything())

    fireEvent.click(screen.getByRole('link', { name: 'Import catalog' }))
    expect((await screen.findByLabelText('Target path')).textContent).toBe('/admin/vendors/catalog/647')
    expect(JSON.parse(screen.getByLabelText('Target state').textContent ?? 'null')).toMatchObject({
      catalogVendor: { id: 647, name: 'SVADA Traditional Foods', mobile: '9912149002' },
    })
  })

  it('shows the duplicate-profile envelope and keeps the form editable', async () => {
    createVendor.mockRejectedValue(new ApiError(
      'Please check the input request and try again.',
      400,
      {
        failure_reason: 'Vendor profile already existed for this mobile #9912149001 with profile ID #647',
        user_message: 'Please check the input request and try again.',
      },
      '/v1/vendors/',
      'validation',
    ))
    renderPage()
    await fillRequired()
    fireEvent.change(screen.getByLabelText(/Contact number/), { target: { value: '9912149001' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create vendor' }))

    expect(await screen.findByText('This mobile number is already registered. Please use another number.')).toBeTruthy()
    expect(screen.queryByText(/already existed for this mobile/)).toBeNull()
    expect((screen.getByLabelText(/Business name/) as HTMLInputElement).value).toBe('SVADA Traditional Foods')
    expect((screen.getByLabelText(/Contact number/) as HTMLInputElement).disabled).toBe(false)
    expect(screen.queryByRole('link', { name: 'Import catalog' })).toBeNull()
  })

  it('shows the registered-number message for a 417 duplicate mobile and hides the SQL reason', async () => {
    createVendor.mockRejectedValue(new ApiError(
      'Unable to save vendor profile.',
      417,
      {
        success: false,
        status: '417',
        failure_reason: 'ERROR: duplicate key value violates unique constraint "uk_mobile_number" Detail: Key (mobile)=(9876543210) already exists.',
        user_message: 'Unable to save vendor profile.',
      },
      '/v1/vendors/',
      'validation',
    ))
    renderPage()
    await fillRequired()
    fireEvent.click(screen.getByRole('button', { name: 'Create vendor' }))

    expect(await screen.findByText('This mobile number is already registered. Please use another number.')).toBeTruthy()
    expect(screen.queryByText(/uk_mobile_number/)).toBeNull()
    expect(screen.queryByText('Unable to save vendor profile.')).toBeNull()
    expect((screen.getByLabelText(/Contact number/) as HTMLInputElement).disabled).toBe(false)
  })

  it('keeps business, contact, and address fields on one form', async () => {
    renderPage()
    await screen.findByRole('option', { name: 'Traditional Foods' })

    expect(screen.queryByRole('button', { name: 'Business' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Contact' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Address' })).toBeNull()
    expect(screen.getByLabelText(/Business name/)).toBeTruthy()
    expect(screen.getByLabelText(/Owner name/)).toBeTruthy()
    expect(screen.getByLabelText(/Address line/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Create vendor' })).toBeTruthy()
  })

  it('returns to the vendor list from Cancel and All vendors without saving', async () => {
    renderPage()
    await screen.findByRole('option', { name: 'Traditional Foods' })
    fireEvent.click(screen.getByRole('link', { name: 'Cancel' }))
    expect((await screen.findByLabelText('Target path')).textContent).toBe('/admin/vendors')
    expect(createVendor).not.toHaveBeenCalled()

    cleanup()
    renderPage()
    await screen.findByRole('option', { name: 'Traditional Foods' })
    fireEvent.click(screen.getByRole('link', { name: 'All vendors' }))
    await waitFor(() => expect(screen.getByLabelText('Target path').textContent).toBe('/admin/vendors'))
    expect(createVendor).not.toHaveBeenCalled()
  })
})
