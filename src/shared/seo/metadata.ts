import { formatPlanPrice, starterPlan } from '../../modules/marketing/lib/pricing-plans'
import { clipText } from './escape'
import {
  breadcrumbJsonLd,
  faqPageJsonLd,
  offerCatalogJsonLd,
  organizationJsonLd,
  productJsonLd,
  storeJsonLd,
  websiteJsonLd,
  type JsonLd,
} from './json-ld'
import { classifyPath, hasDuplicateQuery, normalizePathname, type PathKind } from './paths'
import {
  absoluteUrl,
  DEFAULT_OG_IMAGE_PATH,
  PREFERRED_SITE_ORIGIN,
  SITE_NAME,
  SITE_POSITIONING,
} from './site'

export type SeoRobots = 'index,follow' | 'noindex,follow' | 'noindex,nofollow'

export type SeoDocument = {
  title: string
  description: string
  canonicalPath: string
  robots: SeoRobots
  ogType: 'website' | 'product'
  image?: string
  jsonLd: JsonLd[]
  heading: string
  body: string[]
  links: Array<{ href: string; label: string }>
  status: number
}

export type StoreSeoInput = {
  id: string
  name: string
  category?: string
  location?: string
  description?: string
  tagline?: string
  image?: string
  productNames?: string[]
  indexable?: boolean
}

export type ProductSeoInput = {
  storeId: string
  storeName: string
  productId: string
  name: string
  description?: string
  category?: string
  image?: string
  price?: number
  availability?: 'InStock' | 'OutOfStock'
  indexable?: boolean
}

const HOME_DESCRIPTION =
  'Your own online store and local marketplace for small businesses in Telangana. Create a branded storefront, showcase products, and receive WhatsApp enquiries and orders.'

export function pageMetadata(
  pathname: string,
  search = '',
  origin = PREFERRED_SITE_ORIGIN,
): SeoDocument {
  const path = normalizePathname(pathname)
  const kind = classifyPath(path)
  const duplicate = hasDuplicateQuery(search)
  const base = staticPage(kind, path, origin)
  if (duplicate && (kind === 'marketplace' || kind === 'store' || kind === 'product' || kind === 'demo-stores')) {
    return { ...base, robots: 'noindex,follow', canonicalPath: kind === 'marketplace' ? '/stores' : path }
  }
  return base
}

export function storeMetadata(input: StoreSeoInput, origin = PREFERRED_SITE_ORIGIN): SeoDocument {
  const name = input.name.trim()
  const place = [input.category?.trim(), input.location?.trim()].filter(Boolean).join(' · ')
  const summary =
    input.description?.trim() ||
    input.tagline?.trim() ||
    [name, place && `in ${input.location?.trim()}`, 'online store on MithraDirect'].filter(Boolean).join(' ')
  const products = (input.productNames ?? []).filter(Boolean).slice(0, 8)
  const indexable = input.indexable !== false && Boolean(name)
  const path = `/stores/${input.id}`
  const jsonLd: JsonLd[] = [
    breadcrumbJsonLd(
      [
        { name: 'Home', path: '/' },
        { name: 'Local marketplace', path: '/stores' },
        { name, path },
      ],
      origin,
    ),
  ]
  const storeLd = storeJsonLd({
    name,
    description: summary,
    category: input.category,
    location: input.location,
    image: input.image,
    url: absoluteUrl(path, origin),
  })
  if (storeLd && indexable) jsonLd.push(storeLd)

  return {
    title: `${name} – Products & Online Store | ${SITE_NAME}`,
    description: clipText(summary),
    canonicalPath: path,
    robots: indexable ? 'index,follow' : 'noindex,follow',
    ogType: 'website',
    image: input.image,
    jsonLd,
    heading: name,
    body: [
      place,
      summary,
      products.length ? `Products include ${products.join(', ')}.` : '',
    ].filter(Boolean),
    links: [
      { href: path, label: `${name} store` },
      { href: '/stores', label: 'Local marketplace' },
      { href: '/', label: SITE_NAME },
    ],
    status: 200,
  }
}

export function productMetadata(input: ProductSeoInput, origin = PREFERRED_SITE_ORIGIN): SeoDocument {
  const name = input.name.trim()
  const storeName = input.storeName.trim() || 'Shop'
  const path = `/stores/${input.storeId}/products/${input.productId}`
  const priceLine =
    input.price != null && Number.isFinite(input.price) && input.price > 0
      ? `₹${input.price.toLocaleString('en-IN')}`
      : ''
  const summary = clipText(
    [name, priceLine, input.description?.trim(), `from ${storeName}`].filter(Boolean).join('. '),
  )
  const indexable = input.indexable !== false && Boolean(name) && name !== 'Item'
  const jsonLd: JsonLd[] = [
    breadcrumbJsonLd(
      [
        { name: 'Home', path: '/' },
        { name: storeName, path: `/stores/${input.storeId}` },
        { name, path },
      ],
      origin,
    ),
  ]
  const productLd = productJsonLd({
    name,
    description: input.description,
    image: input.image,
    category: input.category,
    url: absoluteUrl(path, origin),
    price: input.price,
    availability: input.availability,
    storeName,
  })
  if (productLd && indexable) jsonLd.push(productLd)

  return {
    title: `${name} – ${storeName} | ${SITE_NAME}`,
    description: summary,
    canonicalPath: path,
    robots: indexable ? 'index,follow' : 'noindex,follow',
    ogType: 'product',
    image: input.image,
    jsonLd,
    heading: name,
    body: [priceLine, input.description?.trim() ?? '', storeName].filter(Boolean),
    links: [
      { href: `/stores/${input.storeId}`, label: storeName },
      { href: '/stores', label: 'Local marketplace' },
    ],
    status: 200,
  }
}

export function notFoundMetadata(): SeoDocument {
  return {
    title: `Page not found | ${SITE_NAME}`,
    description: 'That route does not exist on MithraDirect.',
    canonicalPath: '/',
    robots: 'noindex,nofollow',
    ogType: 'website',
    jsonLd: [],
    heading: 'Page not found',
    body: ['That route does not exist on MithraDirect.'],
    links: [{ href: '/', label: 'Go home' }],
    status: 404,
  }
}

function staticPage(kind: PathKind, path: string, origin: string): SeoDocument {
  const image = absoluteUrl(DEFAULT_OG_IMAGE_PATH, origin)
  switch (kind) {
    case 'home':
      return {
        title: `${SITE_NAME} — ${SITE_POSITIONING}`,
        description: HOME_DESCRIPTION,
        canonicalPath: '/',
        robots: 'index,follow',
        ogType: 'website',
        image,
        jsonLd: [
          organizationJsonLd(origin),
          websiteJsonLd(origin),
          breadcrumbJsonLd([{ name: 'Home', path: '/' }], origin),
          faqPageJsonLd(),
        ],
        heading: SITE_POSITIONING,
        body: [
          HOME_DESCRIPTION,
          'A vendor storefront is the business’s own branded shop. The local marketplace helps nearby customers find those shops by location and category.',
          `Vendors can start with a ${starterPlan.trialDays}-day free trial, then ${formatPlanPrice(starterPlan.price)} a month before applicable taxes.`,
        ],
        links: [
          { href: '/about', label: 'About MithraDirect' },
          { href: '/features', label: 'Features' },
          { href: '/pricing', label: 'Pricing' },
          { href: '/faq', label: 'FAQ' },
          { href: '/stores', label: 'Local marketplace' },
          { href: '/contact', label: 'Contact' },
        ],
        status: 200,
      }
    case 'about':
      return infoPage(
        'About MithraDirect',
        `About ${SITE_NAME} | Online store builder and local marketplace`,
        'MithraDirect is an online store builder and local marketplace for small businesses in India, especially Telangana. Vendors get a branded storefront; nearby customers can discover local shops.',
        '/about',
        origin,
        image,
        [
          'MithraDirect helps a local business publish its own online store with products, prices and a shareable link.',
          'The same business can appear in the MithraDirect local marketplace, where customers search by location and category.',
          'SHOP LOCAL. SUPPORT LOCAL. GROW TOGETHER!',
        ],
      )
    case 'features':
      return infoPage(
        'MithraDirect features',
        `Online store features | ${SITE_NAME}`,
        'Branded storefront, product catalogue, WhatsApp enquiries and orders, store QR code, and local marketplace discovery for neighbourhood businesses.',
        '/features',
        origin,
        image,
        [
          'Vendors can publish a branded storefront, manage a product catalogue with photos, descriptions, prices and sizes, and share store or product links.',
          'Customers can send WhatsApp enquiries and orders. Delivery and pickup appear where the store supports them.',
        ],
      )
    case 'pricing':
      return {
        ...infoPage(
          'MithraDirect pricing',
          `Pricing | ${formatPlanPrice(starterPlan.price)}/month after ${starterPlan.trialDays}-day trial | ${SITE_NAME}`,
          `Start with a ${starterPlan.trialDays}-day free trial. After that the MithraDirect platform fee is ${formatPlanPrice(starterPlan.price)} a month, before applicable taxes. No sales commission.`,
          '/pricing',
          origin,
          image,
          [
            `${starterPlan.name} is ${formatPlanPrice(starterPlan.price)} a month after a ${starterPlan.trialDays}-day free trial, before applicable taxes.`,
            'MithraDirect charges no sales commission.',
          ],
        ),
        jsonLd: [
          breadcrumbJsonLd(
            [
              { name: 'Home', path: '/' },
              { name: 'Pricing', path: '/pricing' },
            ],
            origin,
          ),
          offerCatalogJsonLd(origin),
        ],
      }
    case 'contact':
      return infoPage(
        'Contact MithraDirect',
        `Contact | ${SITE_NAME}`,
        'Contact MithraDirect for vendor support, partnerships, privacy questions and store setup help.',
        '/contact',
        origin,
        image,
        [
          'Email mithradirect@gmail.com for support, partnerships, privacy and terms questions.',
          'Vendors can also start store setup from the MithraDirect homepage.',
        ],
      )
    case 'faq':
      return {
        ...infoPage(
          'MithraDirect FAQ',
          `FAQ | Online store and local marketplace | ${SITE_NAME}`,
          'Answers about creating a MithraDirect store, WhatsApp ordering, the local marketplace, supported businesses, subscriptions and platform charges.',
          '/faq',
          origin,
          image,
          ['Factual answers for local business owners who want their own online store and a local marketplace listing.'],
        ),
        jsonLd: [
          breadcrumbJsonLd(
            [
              { name: 'Home', path: '/' },
              { name: 'FAQ', path: '/faq' },
            ],
            origin,
          ),
          faqPageJsonLd(),
        ],
      }
    case 'marketplace':
      return infoPage(
        'Local marketplace',
        `Local marketplace | Find neighbourhood stores | ${SITE_NAME}`,
        'Search MithraDirect’s local marketplace by location and category to find nearby independent stores in Telangana and India.',
        '/stores',
        origin,
        image,
        [
          'The local marketplace lists public MithraDirect stores that customers can open by location and category.',
          'Each listing opens that vendor’s own storefront.',
        ],
      )
    case 'demo-stores':
      return infoPage(
        'Sample MithraDirect stores',
        `Sample stores | ${SITE_NAME}`,
        'Open public sample MithraDirect stores to see branded storefronts, product catalogues and WhatsApp ordering.',
        '/demo-stores',
        origin,
        image,
        ['These public sample stores show how a MithraDirect storefront looks for different local businesses.'],
      )
    case 'store':
    case 'store-contact':
    case 'product':
      return {
        title: `${SITE_NAME} store`,
        description: HOME_DESCRIPTION,
        canonicalPath: path,
        robots: 'index,follow',
        ogType: kind === 'product' ? 'product' : 'website',
        image,
        jsonLd: [],
        heading: SITE_NAME,
        body: [HOME_DESCRIPTION],
        links: [{ href: '/stores', label: 'Local marketplace' }],
        status: 200,
      }
    case 'private':
      return {
        title: SITE_NAME,
        description: HOME_DESCRIPTION,
        canonicalPath: path,
        robots: 'noindex,nofollow',
        ogType: 'website',
        jsonLd: [],
        heading: SITE_NAME,
        body: [],
        links: [],
        status: 200,
      }
    default:
      return notFoundMetadata()
  }
}

function infoPage(
  heading: string,
  title: string,
  description: string,
  path: string,
  origin: string,
  image: string,
  body: string[],
): SeoDocument {
  return {
    title,
    description,
    canonicalPath: path,
    robots: 'index,follow',
    ogType: 'website',
    image,
    jsonLd: [
      breadcrumbJsonLd(
        [
          { name: 'Home', path: '/' },
          { name: heading, path },
        ],
        origin,
      ),
    ],
    heading,
    body,
    links: [
      { href: '/', label: 'Home' },
      { href: '/about', label: 'About' },
      { href: '/faq', label: 'FAQ' },
      { href: '/pricing', label: 'Pricing' },
      { href: '/stores', label: 'Local marketplace' },
    ],
    status: 200,
  }
}
