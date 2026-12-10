// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { MarketingFooter } from './MarketingFooter'
import { VendorSupport } from './VendorSupport'
import {
  VENDOR_SUPPORT_DEMO_URL,
  VENDOR_SUPPORT_DISPLAY,
  vendorSupportMessage,
  vendorSupportWhatsAppHref,
} from '@/modules/marketing/lib/vendor-support'

function HomepageSupport() {
  const openSupport = useRef<(opener: HTMLElement) => void>(() => {})
  return (
    <MemoryRouter>
      <MarketingFooter onOpenSupport={(opener) => openSupport.current(opener)} />
      <VendorSupport openSupport={openSupport} />
    </MemoryRouter>
  )
}

function openPanel() {
  render(<HomepageSupport />)
  fireEvent.click(screen.getByRole('button', { name: /Vendor support/ }))
}

afterEach(cleanup)

describe('homepage vendor support', () => {
  it('shows the support number on the floating button', () => {
    render(<HomepageSupport />)
    const fab = screen.getByRole('button', { name: /Vendor support/ })
    expect(fab.textContent).toContain(VENDOR_SUPPORT_DISPLAY)
    expect(fab.getAttribute('aria-expanded')).toBe('false')
  })

  it('opens the four topics from the floating button and from footer Support', () => {
    openPanel()
    expect(screen.getByRole('dialog', { name: 'Support' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Vendor onboarding/ }).textContent).toContain('Get help with vendor registration')
    expect(screen.getByRole('button', { name: /Browse a live sample store/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Ask other queries/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Request custom changes/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Billing/ })).toBeNull()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Support' }))
    expect(screen.getByRole('dialog', { name: 'Support' })).toBeTruthy()
    expect(screen.getByRole('link', { name: `WhatsApp ${VENDOR_SUPPORT_DISPLAY}` }).getAttribute('href')).toBe(vendorSupportWhatsAppHref())
  })

  it('opens the demo store and a WhatsApp chat whose reason line is the topic', () => {
    openPanel()
    fireEvent.click(screen.getByRole('button', { name: /Browse a live sample store/ }))

    const draft = screen.getByText(/Reason for contacting: Demo/)
    expect(draft.textContent).toBe(vendorSupportMessage('Demo'))

    const demo = screen.getByRole('link', { name: 'Open the demo' })
    expect(demo.getAttribute('href')).toBe(VENDOR_SUPPORT_DEMO_URL)
    expect(demo.getAttribute('target')).toBe('_blank')

    const chat = screen.getByRole('link', { name: 'Continue on WhatsApp' })
    expect(chat.getAttribute('href')).toBe(vendorSupportWhatsAppHref('Demo'))
    expect(chat.getAttribute('target')).toBe('_blank')
    expect(screen.getByText(`Opens a chat with ${VENDOR_SUPPORT_DISPLAY}.`)).toBeTruthy()
  })

  it('sends onboarding to setup and leaves Others with only the WhatsApp chat', () => {
    openPanel()
    fireEvent.click(screen.getByRole('button', { name: /Vendor onboarding/ }))
    const setup = screen.getByRole('link', { name: 'Start setup' })
    expect(setup.getAttribute('href')).toBe('/onboarding')
    expect(setup.getAttribute('target')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'All topics' }))
    fireEvent.click(screen.getByRole('button', { name: /Ask other queries/ }))
    expect(screen.queryByRole('link', { name: 'Start setup' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Open the demo' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Continue on WhatsApp' }).getAttribute('href')).toBe(vendorSupportWhatsAppHref('Others'))
    expect(screen.getByText(/Reason for contacting: Others/)?.textContent).toBe(vendorSupportMessage('Others'))
  })

  it('returns focus to whichever control opened the panel', () => {
    render(<HomepageSupport />)
    const fab = screen.getByRole('button', { name: /Vendor support/ })
    fireEvent.click(fab)
    expect(document.activeElement?.id).toBe('vendor-support-close')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.activeElement).toBe(fab)

    const footer = screen.getByRole('button', { name: 'Support' })
    fireEvent.click(footer)
    expect(document.activeElement?.id).toBe('vendor-support-close')
    fireEvent.click(footer)
    expect(document.activeElement?.id).toBe('vendor-support-close')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.activeElement).toBe(footer)
  })
})
