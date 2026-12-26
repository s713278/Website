// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ApiError, catalogService } from '@/shared/api'
import { StoreDetailPage } from './StoreDetailPage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderStore(storeId: string) {
  return render(
    <MemoryRouter initialEntries={[`/stores/${storeId}`]}>
      <Routes>
        <Route path="/stores/:storeId" element={<StoreDetailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('StoreDetailPage', () => {
  it('shows the inactive status card from STORE_INACTIVE instead of the generic load error', async () => {
    vi.spyOn(catalogService, 'getStore').mockRejectedValue(new ApiError(
      'This store is not accepting orders today. Please check back later. We look forward to serving you again!',
      404,
      {
        success: false,
        status: '404',
        failure_reason: 'Vendor storefront is inactive (status=INACTIVE, approval=APPROVED) for: 394',
        user_message: 'This store is not accepting orders today. Please check back later. We look forward to serving you again!',
        reason_code: 'STORE_INACTIVE',
      },
      '/v1/vendors/394/storefront',
      'not_found',
    ))

    renderStore('status-inactive')

    expect(await screen.findByRole('heading', { name: 'Store not taking orders today' })).toBeTruthy()
    expect(screen.getByText(/not accepting orders today/i)).toBeTruthy()
    expect(screen.queryByText('Could not load this page')).toBeNull()
    expect(screen.queryByText(/No data found/i)).toBeNull()
    expect(screen.getByRole('link', { name: 'Explore Demo Store' }).getAttribute('href')).toBe('/demo-stores')
  })

  it('shows the pending-approval card from STORE_PENDING_APPROVAL', async () => {
    vi.spyOn(catalogService, 'getStore').mockRejectedValue(new ApiError(
      'This business has registered with MithraDirect and is currently awaiting approval. The store will be available to customers once the verification process is complete.',
      404,
      {
        success: false,
        status: '404',
        user_message: 'This business has registered with MithraDirect and is currently awaiting approval. The store will be available to customers once the verification process is complete.',
        reason_code: 'STORE_PENDING_APPROVAL',
      },
      '/v1/vendors/395/storefront',
      'not_found',
    ))

    renderStore('status-pending')

    expect(await screen.findByRole('heading', { name: 'Coming soon' })).toBeTruthy()
    expect(screen.getByText(/currently awaiting approval/i)).toBeTruthy()
  })
})
