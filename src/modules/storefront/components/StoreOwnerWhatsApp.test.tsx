// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StoreOwnerWhatsApp } from './StoreOwnerWhatsApp'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderDock(path = '/stores/273') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <StoreOwnerWhatsApp phoneDigits="919111111111" storeName="SRK Traditional Foods" storeId="273" />
    </MemoryRouter>,
  )
}

describe('StoreOwnerWhatsApp', () => {
  it('opens enquiry options, lets the customer edit the prefill, and builds a WhatsApp link', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Windows')

    renderDock()

    const fab = screen.getByRole('button', { name: /Chat with SRK Traditional Foods on WhatsApp/ })
    expect(fab.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(fab)

    expect(screen.getByRole('dialog', { name: 'Chat with owner' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Product Enquiry/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Order Enquiry/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Delivery Enquiry/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Other Enquiry/ })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Order Enquiry/ }))
    const draft = screen.getByLabelText('WhatsApp message')
    expect((draft as HTMLTextAreaElement).value).toBe('Hi, I have a question about my order.')

    fireEvent.change(draft, { target: { value: 'Hi, order 1935 is late today.' } })
    const chat = screen.getByRole('link', { name: 'Continue on WhatsApp' })
    const href = chat.getAttribute('href') ?? ''
    expect(href.startsWith('https://web.whatsapp.com/send?')).toBe(true)
    const params = new URL(href).searchParams
    expect(params.get('phone')).toBe('919111111111')
    expect(params.get('text')).toBe('Hi, order 1935 is late today.')
    expect(chat.getAttribute('target')).toBe('_blank')
    expect(screen.getByText('Opens a chat with +91 91111 11111.')).toBeTruthy()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('lifts the checkout dock and keeps the label for wide screens', () => {
    const { container } = renderDock('/stores/273/checkout')
    const dock = container.querySelector('.fixed.z-\\[45\\]')
    expect(dock?.className).toContain('max-lg:bottom-[max(11.25rem,calc(env(safe-area-inset-bottom,0px)+10.25rem))]')
    expect(dock?.className).toContain('lg:bottom-20')
    expect(screen.getByText('WhatsApp').parentElement?.className).toContain('xl:grid')
  })
})
