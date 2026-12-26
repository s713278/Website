// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DemoStoresPage } from './DemoStoresPage'

function renderPage(path = '/demo-stores') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <DemoStoresPage />
    </MemoryRouter>,
  )
}

function cardNames() {
  return [...document.querySelectorAll('[data-demo-card] h3')].map((heading) => heading.textContent)
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('DemoStoresPage', () => {
  it('shows the seven live demo stores with preview, open, copy, and 60-second notes', () => {
    renderPage()

    expect(screen.getByRole('heading', { level: 1, name: /See a store like yours/ })).toBeTruthy()
    const cards = [...document.querySelectorAll<HTMLElement>('[data-demo-card]')]
    expect(cards).toHaveLength(7)
    for (const card of cards) {
      expect(within(card).getByRole('link', { name: /Open store/ }).getAttribute('href')).toMatch(
        /^https:\/\/mithradirect\.com\/stores\//,
      )
      expect(within(card).getByRole('button', { name: /Copy link/ })).toBeTruthy()
      expect(within(card).getByText('What to look at in 60 seconds')).toBeTruthy()
      expect(card.querySelector('iframe')?.getAttribute('src')).toMatch(/^\/demo-frame\/stores\//)
    }
    expect(screen.getByText('7 live demo stores')).toBeTruthy()
    expect(screen.getAllByRole('list', { name: 'Selling models' })).toHaveLength(7)
    expect(screen.getAllByRole('link', { name: 'Start Your Store Free' }).length).toBeGreaterThan(0)
    expect(screen.getByText('Start your own store. 14-day free trial. Your customers, zero commission.')).toBeTruthy()
    expect(screen.getByRole('navigation', { name: 'Products' })).toBeTruthy()
    expect(screen.getByText('Made for India’s local businesses')).toBeTruthy()
  })

  it('filters cards with business-type and selling-model chips', () => {
    renderPage()
    const types = screen.getByRole('group', { name: 'Business type' })
    fireEvent.click(within(types).getByRole('button', { name: 'Dairy' }))
    expect(cardNames()).toEqual(['Raj Store (Demo)'])
    expect(within(types).getByRole('button', { name: 'Dairy' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(within(types).getByRole('button', { name: 'All' }))
    const models = screen.getByRole('group', { name: 'Selling model' })
    fireEvent.click(within(models).getByRole('button', { name: 'Home delivery' }))
    expect(cardNames()).toHaveLength(7)

    fireEvent.click(within(models).getByRole('button', { name: 'Store pickup' }))
    expect(cardNames()).toHaveLength(0)
    expect(screen.getByText('No live demo currently offers store pickup.')).toBeTruthy()
  })

  it('reads the initial filter from the address', () => {
    renderPage('/demo-stores?type=organic')
    expect(cardNames()).toEqual(['SRK Organics (Demo)'])
  })

  it('shows WhatsApp help when a search matches nothing', () => {
    renderPage()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search demo stores' }), { target: { value: 'flowers' } })

    expect(screen.getByText('No demo for this search yet.')).toBeTruthy()
    const status = screen.getByText('No demo for this search yet.').closest('[role="status"]') as HTMLElement
    const whatsapp = within(status).getByRole('link', { name: 'WhatsApp us' })
    expect(whatsapp.getAttribute('href')).toContain('https://wa.me/917207200863')
  })

  it('copies the live store link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: 'Copy link for Mishi Chocos (Demo)' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://mithradirect.com/stores/mishi_chocos'))
    expect(await screen.findByText('Store link copied')).toBeTruthy()
  })

  it('opens and closes the phone preview', () => {
    renderPage()
    fireEvent.click(screen.getAllByRole('button', { name: 'Preview on phone' })[0])

    const dialog = screen.getByRole('dialog', { name: 'The Butchers Pot Cloud Kitchen (Demo)' })
    expect(dialog.querySelector('iframe')?.getAttribute('src')).toBe(
      '/demo-frame/stores/butcher_cloud_kitchen',
    )
    expect(dialog.querySelector('iframe')?.className).toContain('w-full')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
