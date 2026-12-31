import { marketingFaqs } from '../../modules/marketing/lib/marketing-faqs'
import { formatPlanPrice, starterPlan } from '../../modules/marketing/lib/pricing-plans'
import { absoluteUrl, PREFERRED_SITE_ORIGIN, SITE_NAME, SITE_POSITIONING, SITE_SLOGAN } from './site'

export type JsonLd = Record<string, unknown>

export function organizationJsonLd(origin = PREFERRED_SITE_ORIGIN): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: origin,
    slogan: SITE_SLOGAN,
    description: `${SITE_POSITIONING} MithraDirect helps small businesses in India, especially Telangana, run a branded online store and appear in a local marketplace.`,
    areaServed: [
      { '@type': 'AdministrativeArea', name: 'Telangana' },
      { '@type': 'Country', name: 'India' },
    ],
  }
}

export function websiteJsonLd(origin = PREFERRED_SITE_ORIGIN): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: origin,
    description: SITE_POSITIONING,
    publisher: { '@type': 'Organization', name: SITE_NAME, url: origin },
  }
}

export function breadcrumbJsonLd(
  items: Array<{ name: string; path: string }>,
  origin = PREFERRED_SITE_ORIGIN,
): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path, origin),
    })),
  }
}

export function faqPageJsonLd(): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: marketingFaqs.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  }
}

export function offerCatalogJsonLd(origin = PREFERRED_SITE_ORIGIN): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'Offer',
    name: starterPlan.name,
    price: starterPlan.price,
    priceCurrency: 'INR',
    url: absoluteUrl('/pricing', origin),
    description: `${formatPlanPrice(starterPlan.price)} a month after a ${starterPlan.trialDays}-day free trial, before applicable taxes.`,
  }
}

export type StoreJsonLdInput = {
  name: string
  description?: string
  category?: string
  location?: string
  image?: string
  url: string
}

export function storeJsonLd(input: StoreJsonLdInput): JsonLd | null {
  const name = input.name.trim()
  if (!name) return null
  const data: JsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name,
    url: input.url,
  }
  if (input.description?.trim()) data.description = input.description.trim()
  if (input.image) data.image = input.image
  if (input.category?.trim()) data.category = input.category.trim()
  if (input.location?.trim()) {
    data.address = {
      '@type': 'PostalAddress',
      addressLocality: input.location.trim(),
      addressCountry: 'IN',
    }
  }
  return data
}

export type ProductJsonLdInput = {
  name: string
  description?: string
  image?: string
  category?: string
  url: string
  price?: number
  currency?: string
  availability?: 'InStock' | 'OutOfStock'
  storeName?: string
}

export function productJsonLd(input: ProductJsonLdInput): JsonLd | null {
  const name = input.name.trim()
  if (!name) return null
  const data: JsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    url: input.url,
  }
  if (input.description?.trim()) data.description = input.description.trim()
  if (input.image) data.image = input.image
  if (input.category?.trim()) data.category = input.category.trim()
  if (input.storeName?.trim()) {
    data.brand = { '@type': 'Brand', name: input.storeName.trim() }
  }
  if (input.price != null && Number.isFinite(input.price) && input.price > 0) {
    const offer: JsonLd = {
      '@type': 'Offer',
      price: input.price,
      priceCurrency: input.currency || 'INR',
      url: input.url,
    }
    if (input.availability) {
      offer.availability = `https://schema.org/${input.availability}`
    }
    data.offers = offer
  }
  return data
}
