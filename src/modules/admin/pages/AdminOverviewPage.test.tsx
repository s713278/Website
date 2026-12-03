// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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

function renderOverview() {
  render(<AdminOverviewPage />)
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
    expect(screen.getAllByText(/^\d+$/)).toHaveLength(3)
    expect(platformProductsService.getStats).toHaveBeenCalledWith({}, expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('offers no tiles without a backing read, and no product need counts', async () => {
    renderOverview()
    await within(await tile('Vendors')).findByText('42')
    for (const absent of [/orders today/i, /plan/i, /open/i, /setting up/i, /under review/i, /suspended/i, /need/i]) {
      expect(screen.queryByText(absent)).toBeNull()
    }
  })

  it('marks only a failed count unavailable and keeps the others', async () => {
    vi.mocked(platformVendorsService.getTotal).mockRejectedValue(new Error('Network down'))
    renderOverview()

    await within(await tile('Vendors')).findByText('Unavailable')
    await within(await tile('Categories')).findByText('9')
    await within(await tile('Products')).findByText('310')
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

  it('retries the product count from the Products tile', async () => {
    vi.mocked(platformProductsService.getStats).mockRejectedValueOnce(new Error('Network down'))
    renderOverview()

    const products = await tile('Products')
    await within(products).findByText('Unavailable')
    expect(screen.getAllByRole('button', { name: /^Retry/ })).toHaveLength(1)
    fireEvent.click(within(products).getByRole('button', { name: 'Retry the product count' }))

    await within(products).findByText('310')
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
    vi.mocked(platformProductsService.getStats).mockResolvedValue({ total: 0, needsPhoto: null, needsFeatures: null })
    renderOverview()

    await within(await tile('Vendors')).findByText('Unavailable')
    await within(await tile('Categories')).findByText('Unavailable')
    await within(await tile('Products')).findByText('0')
  })

  it('announces each count while it loads', async () => {
    vi.mocked(platformVendorsService.getTotal).mockReturnValue(new Promise(() => {}))
    renderOverview()

    expect(await screen.findByRole('status', { name: 'Loading the vendor count' })).toBeTruthy()
    await within(await tile('Categories')).findByText('9')
  })
})
