import { describe, expect, it } from 'vitest'
import { mapVendorStorefrontSettings } from './vendor-storefront-settings'

const saved = {
  vendor_id: 91, business_name: 'Test Store', tagline: '', business_location: 'Test City',
  instagram_url: 'teststore', order_whatsapp_number: '+919876543210', support_whatsapp_number: '+919000000001',
  welcome_message: 'Welcome back', announcement_bar: 'Saved announcement', hero_badges: [], trust_strip: [],
  theme: { primary_color: '#123', accent_color: '#456789', background_color: '#ffffff', text_color: '#222222',
    font_family: 'Poppins', button_shape: 'SQUARE', card_style: 'BORDER', theme_preset: null },
}

describe('mapVendorStorefrontSettings', () => {
  it('restores editable settings from either response shape without customer-display fallbacks', () => {
    const settings = mapVendorStorefrontSettings(saved, '91')
    expect(mapVendorStorefrontSettings({ data: saved }, 91)).toEqual(settings)
    expect(settings).toEqual({
      storeName: 'Test Store', tagline: '', businessLocation: 'Test City', instagram: 'teststore',
      orderWhatsapp: '+919876543210', supportWhatsapp: '+919000000001', welcomeMessage: 'Welcome back',
      announcementBar: 'Saved announcement', heroBadges: [], trustStrip: [],
      theme: { primaryColor: '#112233', accentColor: '#456789', backgroundColor: '#ffffff', textColor: '#222222',
        fontFamily: 'Poppins', buttonShape: 'SQUARE', cardStyle: 'BORDER', themePreset: null },
    })
  })

  it('shows the Instagram link customers see when the settings no longer name one', () => {
    const social_links = [
      { id: 10, platform: 'FACEBOOK', url: 'https://facebook.com/teststore' },
      { id: 11, platform: 'INSTAGRAM', url: 'https://instagram.com/linked' },
    ]
    const instagram = (instagram_url?: string) =>
      mapVendorStorefrontSettings({ ...saved, instagram_url, social_links }, 91).instagram
    expect(instagram()).toBe('https://instagram.com/linked')
    expect(instagram('teststore')).toBe('teststore')
    expect(mapVendorStorefrontSettings({ ...saved, instagram_url: undefined, social_links: [social_links[0]] }, 91).instagram).toBe('')
  })

  it('keeps every saved trust badge and supplies no invented badge content', () => {
    expect(mapVendorStorefrontSettings({ ...saved, trust_strip: [{ icon: 'leaf', title: 'Fresh', subtitle: '' }] }, 91).trustStrip)
      .toEqual([{ icon: 'leaf', title: 'Fresh', subtitle: '', enabled: true }])
  })

  it.each([
    null, {}, { ...saved, vendor_id: 92 }, { ...saved, business_name: '' },
    { ...saved, theme: [] }, { ...saved, hero_badges: {} }, { ...saved, trust_strip: 'Fresh' },
  ])('rejects unusable or foreign settings before they can overwrite a store: %j', (payload) => {
    expect(() => mapVendorStorefrontSettings(payload, 91)).toThrow('Saved storefront settings could not be read')
  })
})

describe('mapVendorStorefrontSettings — newer backend values', () => {
  it('reads theme enums in any case and drops unknown ones to the defaults', () => {
    const lower = mapVendorStorefrontSettings({ ...saved, theme: { button_shape: ' pill ', card_style: 'shadow', theme_preset: 'warm' } }, 91)
    expect(lower.theme).toEqual({ buttonShape: 'PILL', cardStyle: 'SHADOW', themePreset: 'WARM' })
    const unknown = mapVendorStorefrontSettings({ ...saved, theme: { button_shape: 'HEXAGON', card_style: 'GLASS', theme_preset: 'NEON', font_family: 7, primary_color: {} } }, 91)
    expect(unknown.theme).toEqual({ themePreset: null })
  })

  it('blanks non-string text and skips badges it cannot read', () => {
    const settings = mapVendorStorefrontSettings({
      ...saved, tagline: 5, welcome_message: { en: 'hi' }, order_whatsapp_number: 9876543210,
      hero_badges: ['Fresh', 3, null, 'Local'], trust_strip: [null, 'x', { icon: 2, title: 'Fast', subtitle: null }],
    }, 91)
    expect(settings).toMatchObject({ tagline: '', welcomeMessage: '', orderWhatsapp: '', heroBadges: ['Fresh', 'Local'] })
    expect(settings.trustStrip).toEqual([{ icon: '', title: 'Fast', subtitle: '', enabled: true }])
  })

  it('still refuses another vendor’s settings', () => {
    expect(() => mapVendorStorefrontSettings(saved, 92)).toThrow('could not be read')
  })
})
