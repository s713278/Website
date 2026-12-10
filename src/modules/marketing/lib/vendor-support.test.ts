import { describe, expect, it } from 'vitest'
import {
  VENDOR_SUPPORT_DEMO_URL,
  VENDOR_SUPPORT_DISPLAY,
  VENDOR_SUPPORT_TOPICS,
  vendorSupportMessage,
  vendorSupportWhatsAppHref,
} from './vendor-support'

describe('vendor support message', () => {
  it('leaves every line blank except the topic on the reason line', () => {
    expect(vendorSupportMessage('Demo')).toBe(
      'Business Name:\nPhone number:\nAddress:\nReason for contacting: Demo',
    )
  })

  it('keeps the reason line empty when no topic was chosen', () => {
    expect(vendorSupportMessage()).toBe('Business Name:\nPhone number:\nAddress:\nReason for contacting: ')
  })

  it('opens WhatsApp on the vendor support number with that message', () => {
    const href = vendorSupportWhatsAppHref('Vendor onboarding')
    const url = new URL(href)
    expect(url.origin + url.pathname).toBe('https://wa.me/917207200863')
    expect(url.searchParams.get('text')).toBe(vendorSupportMessage('Vendor onboarding'))
  })

  it('offers only the four homepage topics, and the demo opens the sample store', () => {
    expect(VENDOR_SUPPORT_TOPICS.map((topic) => topic.label)).toEqual([
      'Vendor onboarding',
      'Demo',
      'Others',
      'Customization',
    ])
    expect(VENDOR_SUPPORT_TOPICS.find((topic) => topic.id === 'demo')?.link).toEqual({
      href: VENDOR_SUPPORT_DEMO_URL,
      label: 'Open the demo',
      external: true,
    })
    expect(VENDOR_SUPPORT_DISPLAY).toBe('+91 72072 00863')
  })
})
