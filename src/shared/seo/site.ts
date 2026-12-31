/** Public MithraDirect origin and brand strings used in metadata. */

export const PREFERRED_SITE_ORIGIN = 'https://mithradirect.com'
export const SITE_NAME = 'MithraDirect'
export const SITE_SLOGAN = 'SHOP LOCAL. SUPPORT LOCAL. GROW TOGETHER!'
export const SITE_POSITIONING = 'Your Own Online Store. Your Local Marketplace.'
export const DEFAULT_OG_IMAGE_PATH = '/images/market/hero-shop.jpg'
export const SITE_LANGUAGE = 'en-IN'
export const SITE_LOCALE = 'en_IN'

export const SAMPLE_STORE_PATHS = [
  '/stores/tulasi_industries',
  '/stores/butcher_cloud_kitchen',
  '/stores/mishi_chocos',
  '/stores/swara_enterprises',
  '/stores/snr_vegetable_cuts',
] as const

export function canonicalOrigin(requestOrigin?: string): string {
  if (!requestOrigin) return PREFERRED_SITE_ORIGIN
  try {
    const url = new URL(requestOrigin)
    if (url.hostname === 'mithradirect.com' || url.hostname === 'www.mithradirect.com') {
      return PREFERRED_SITE_ORIGIN
    }
    return url.origin
  } catch {
    return PREFERRED_SITE_ORIGIN
  }
}

export function absoluteUrl(path: string, origin = PREFERRED_SITE_ORIGIN): string {
  if (/^https?:\/\//i.test(path)) return path
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${origin.replace(/\/+$/, '')}${normalized}`
}
