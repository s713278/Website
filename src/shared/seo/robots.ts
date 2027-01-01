import { PREFERRED_SITE_ORIGIN } from './site'

export function robotsTxt(origin = PREFERRED_SITE_ORIGIN) {
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /vendor
Disallow: /login
Disallow: /register
Disallow: /onboarding
Disallow: /cart
Disallow: /checkout
Disallow: /orders
Disallow: /dev
Disallow: /demo-frame
Disallow: /stores/*/cart
Disallow: /stores/*/checkout
Disallow: /stores/*/orders
Disallow: /stores/*/location

Sitemap: ${origin.replace(/\/+$/, '')}/sitemap.xml
`
}
