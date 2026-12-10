/** Homepage vendor support. Four topics, one WhatsApp number, no separate support page. */

export const VENDOR_SUPPORT_PHONE = '917207200863'
export const VENDOR_SUPPORT_DISPLAY = '+91 72072 00863'
export const VENDOR_SUPPORT_DEMO_URL = 'https://dev.mithradirect.com/stores/srk_store'

export type VendorSupportTopic = {
  id: 'onboarding' | 'demo' | 'others' | 'custom'
  label: string
  /** Short line on the topic list. */
  summary: string
  /** Longer note on the topic itself. */
  answer: string
  reason: string
  link?: { href: string; label: string; external?: boolean }
}

export const VENDOR_SUPPORT_TOPICS: readonly VendorSupportTopic[] = [
  {
    id: 'onboarding',
    label: 'Vendor onboarding',
    summary: 'Get help with vendor registration & setup',
    answer:
      'Setup is a guided flow: your phone, the store, what you sell, and how you deliver. Start it here. If a step will not continue, message us with the step you are on.',
    link: { href: '/onboarding', label: 'Start setup' },
    reason: 'Vendor onboarding',
  },
  {
    id: 'demo',
    label: 'Demo',
    summary: 'Browse a live sample store',
    answer: 'Open the live sample store and browse it as a customer. It is SRK Traditional Foods and Pickles.',
    link: { href: VENDOR_SUPPORT_DEMO_URL, label: 'Open the demo', external: true },
    reason: 'Demo',
  },
  {
    id: 'others',
    label: 'Others',
    summary: 'Ask other queries',
    answer: 'Others is for a business that is not one of the listed types. Tell us what you sell and we will place the store.',
    reason: 'Others',
  },
  {
    id: 'custom',
    label: 'Customization',
    summary: 'Request custom changes',
    answer: 'Use this when you want your own photos, colours, or a product the catalog does not list yet. Tell us what should change.',
    reason: 'Customization',
  },
]

/** Blank lines stay blank. The reason line is the topic, or empty when the chat is opened from the header number. */
export function vendorSupportMessage(reason = ''): string {
  return `Business Name:\nPhone number:\nAddress:\nReason for contacting: ${reason}`
}

export function vendorSupportWhatsAppHref(reason = ''): string {
  return `https://wa.me/${VENDOR_SUPPORT_PHONE}?text=${encodeURIComponent(vendorSupportMessage(reason))}`
}
