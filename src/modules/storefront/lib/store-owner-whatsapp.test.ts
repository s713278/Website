import { describe, expect, it, vi } from 'vitest'
import {
  STORE_OWNER_ENQUIRIES,
  formatStoreOwnerWhatsAppDisplay,
  storeOwnerEnquiry,
  storeOwnerWhatsAppDigits,
  storeOwnerWhatsAppHref,
  storeOwnerWhatsAppDockClearance,
  storeOwnerWhatsAppNeedsChromeClearance,
  storeOwnerWhatsAppShouldLiftOnNarrow,
} from './store-owner-whatsapp'

describe('storeOwnerWhatsAppDigits', () => {
  it('uses order_whatsapp_number only and drops numbers that are too short', () => {
    expect(
      storeOwnerWhatsAppDigits({ phone: '9888888888' }),
    ).toBe('919888888888')
    expect(storeOwnerWhatsAppDigits({ phone: '+91 98888 88888' })).toBe('919888888888')
    expect(storeOwnerWhatsAppDigits({ phone: '+91 91111 11111' })).toBe('919111111111')
    expect(storeOwnerWhatsAppDigits({ phone: '' })).toBeNull()
    expect(storeOwnerWhatsAppDigits({ phone: undefined })).toBeNull()
    expect(storeOwnerWhatsAppDigits({ phone: '12345' })).toBeNull()
    expect(storeOwnerWhatsAppDigits(null)).toBeNull()
  })
})

describe('STORE_OWNER_ENQUIRIES', () => {
  it('keeps the four product messages', () => {
    expect(STORE_OWNER_ENQUIRIES.map((item) => item.message)).toEqual([
      'Hi, I would like to know more about your products.',
      'Hi, I have a question about my order.',
      'Hi, can you please provide delivery details?',
      'Hi, I would like to contact you regarding your store.',
    ])
    expect(storeOwnerEnquiry('delivery').label).toBe('Delivery Enquiry')
  })
})

describe('formatStoreOwnerWhatsAppDisplay', () => {
  it('shows an Indian mobile in a readable form', () => {
    expect(formatStoreOwnerWhatsAppDisplay('919111111111')).toBe('+91 91111 11111')
    expect(formatStoreOwnerWhatsAppDisplay('9111111111')).toBe('+91 91111 11111')
  })
})

describe('storeOwnerWhatsAppHref', () => {
  it('opens WhatsApp Web on desktop and the app handoff on a phone', () => {
    const desktop = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Windows')
    const deskHref = storeOwnerWhatsAppHref('919111111111', 'Hi, I have a question about my order.')
    expect(deskHref.startsWith('https://web.whatsapp.com/send?')).toBe(true)
    expect(deskHref).toContain('phone=919111111111')
    expect(new URL(deskHref).searchParams.get('text')).toBe('Hi, I have a question about my order.')
    desktop.mockRestore()

    const mobile = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('iPhone')
    const mobileHref = storeOwnerWhatsAppHref('919111111111', 'Hi')
    expect(mobileHref.startsWith('https://api.whatsapp.com/send?')).toBe(true)
    mobile.mockRestore()
  })
})

describe('storeOwnerWhatsAppDockClearance', () => {
  it('uses a taller lift for sticky Total/CTA bars than for Go to Cart', () => {
    expect(storeOwnerWhatsAppNeedsChromeClearance('/stores/273')).toBe(false)
    expect(storeOwnerWhatsAppNeedsChromeClearance('/stores/273/contact')).toBe(false)
    expect(storeOwnerWhatsAppNeedsChromeClearance('/stores/273/cart')).toBe(true)
    expect(storeOwnerWhatsAppNeedsChromeClearance('/stores/273/checkout')).toBe(true)
    expect(storeOwnerWhatsAppNeedsChromeClearance('/stores/273/orders/12')).toBe(true)
    expect(storeOwnerWhatsAppNeedsChromeClearance('/stores/273/orders/12/success')).toBe(false)

    expect(storeOwnerWhatsAppDockClearance({ pathname: '/stores/273', cartBarVisible: false })).toBe('rest')
    expect(storeOwnerWhatsAppDockClearance({ pathname: '/stores/273', cartBarVisible: true })).toBe('cart-bar')
    expect(storeOwnerWhatsAppDockClearance({ pathname: '/stores/273/cart', cartBarVisible: false })).toBe(
      'action-bar',
    )
    expect(storeOwnerWhatsAppDockClearance({ pathname: '/stores/273/checkout', cartBarVisible: false })).toBe(
      'action-bar',
    )
    expect(storeOwnerWhatsAppShouldLiftOnNarrow({ pathname: '/stores/273/cart', cartBarVisible: false })).toBe(
      true,
    )
  })
})
