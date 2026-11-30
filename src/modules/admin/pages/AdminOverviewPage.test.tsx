// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { platformCategoriesService, platformProductsService, platformVendorsService } from '@/shared/api'
import { AdminOverviewPage } from './AdminOverviewPage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

beforeEach(() => {
  vi.spyOn(platformVendorsService, 'getTotal').mockResolvedValue(42)
  vi.spyOn(platformCategoriesService, 'getTotal').mockResolvedValue(9)
  vi.spyOn(platformProductsService, 'getStats').mockResolvedValue({ total: 310, needsPhoto: 57, needsFeatures: 120 })
})

function ProductsProbe() {
  const { search } = useLocation()
  return <h1>Products {search}</h1>
}

function renderOverview() {
  render(
    <MemoryRouter initialEntries={['/admin/overview']}>
      <Routes>
        <Route path="/admin/overview" element={<AdminOverviewPage />} />
        <Route path="/admin/products" element={<ProductsProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** The tile whose label is `label`, by the label's text. */
async function tile(label: string) {
  const text = await screen.findByText(label)
  const found = text.closest('[data-tile]')
  if (!(found instanceof HTMLElement)) throw new Error(`No tile for ${label}`)
  return found
}

describe('AdminOverviewPage', () => {
  it('shows the platform counts that have a backing read', async () => {
    renderOverview()

    await within(await tile('Vendors')).findByText('42')
    await within(await tile('Categories')).findByText('9')
    await within(await tile('Products')).findByText('310')
    await within(await tile('Need a photo')).findByText('57')
    await within(await tile('Need features')).findByText('120')
    expect(platformProductsService.getStats).toHaveBeenCalledWith({}, expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('offers no tiles without a backing read', async () => {
    renderOverview()
    await within(await tile('Vendors')).findByText('42')
    for (const absent of [/orders today/i, /plan/i, /live stores/i, /under review/i]) {
      expect(screen.queryByText(absent)).toBeNull()
    }
  })

  it('opens Products filtered to the products that need a photo', async () => {
    renderOverview()
    const link = await screen.findByRole('link', { name: /Need a photo/ })
    link.click()
    expect(await screen.findByRole('heading', { name: 'Products ?needsPhoto=1' })).toBeTruthy()
  })

  it('opens Products filtered to the products that need features', async () => {
    renderOverview()
    const link = await screen.findByRole('link', { name: /Need features/ })
    link.click()
    expect(await screen.findByRole('heading', { name: 'Products ?needsFeatures=1' })).toBeTruthy()
  })

  it('marks only a failed count unavailable and keeps the others', async () => {
    vi.mocked(platformVendorsService.getTotal).mockRejectedValue(new Error('Network down'))
    renderOverview()

    await within(await tile('Vendors')).findByText('Unavailable')
    await within(await tile('Categories')).findByText('9')
    await within(await tile('Products')).findByText('310')
    await within(await tile('Need a photo')).findByText('57')
  })

  it('marks every product figure unavailable when the stats read fails', async () => {
    vi.mocked(platformProductsService.getStats).mockRejectedValue(new Error('Network down'))
    renderOverview()

    await within(await tile('Products')).findByText('Unavailable')
    await within(await tile('Need a photo')).findByText('Unavailable')
    await within(await tile('Need features')).findByText('Unavailable')
    await within(await tile('Vendors')).findByText('42')
  })

  it('retries a failed count from its tile', async () => {
    vi.mocked(platformVendorsService.getTotal).mockRejectedValueOnce(new Error('Network down'))
    renderOverview()

    const vendors = await tile('Vendors')
    fireEvent.click(await within(vendors).findByRole('button', { name: 'Retry the vendor count' }))

    await within(vendors).findByText('42')
    expect(platformVendorsService.getTotal).toHaveBeenCalledTimes(2)
    expect(platformCategoriesService.getTotal).toHaveBeenCalledTimes(1)
  })

  it('retries the product counts once, from the Products tile', async () => {
    vi.mocked(platformProductsService.getStats).mockRejectedValueOnce(new Error('Network down'))
    renderOverview()

    await within(await tile('Need a photo')).findByText('Unavailable')
    expect(screen.getAllByRole('button', { name: /^Retry/ })).toHaveLength(1)
    fireEvent.click(within(await tile('Products')).getByRole('button', { name: 'Retry the product counts' }))

    await within(await tile('Need a photo')).findByText('57')
  })

  it('offers no retry for a count the backend did not send', async () => {
    vi.mocked(platformVendorsService.getTotal).mockResolvedValue(null)
    renderOverview()

    await within(await tile('Vendors')).findByText('Unavailable')
    expect(screen.queryByRole('button', { name: /^Retry/ })).toBeNull()
  })

  it('shows a count the backend did not send as unavailable, never as 0', async () => {
    vi.mocked(platformVendorsService.getTotal).mockResolvedValue(null)
    vi.mocked(platformCategoriesService.getTotal).mockResolvedValue(null)
    vi.mocked(platformProductsService.getStats).mockResolvedValue({ total: 310, needsPhoto: null, needsFeatures: 0 })
    renderOverview()

    await within(await tile('Vendors')).findByText('Unavailable')
    await within(await tile('Categories')).findByText('Unavailable')
    await within(await tile('Need a photo')).findByText('Unavailable')
    await within(await tile('Need features')).findByText('0')
    await within(await tile('Products')).findByText('310')
  })

  it('announces each count while it loads', async () => {
    vi.mocked(platformVendorsService.getTotal).mockReturnValue(new Promise(() => {}))
    renderOverview()

    expect(await screen.findByRole('status', { name: 'Loading the vendor count' })).toBeTruthy()
    await within(await tile('Categories')).findByText('9')
  })
})
