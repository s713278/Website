import { describe, expect, it } from 'vitest'
import { starterPlan } from '@/modules/marketing/lib/pricing-plans'
import { injectSeoIntoHtml } from './html'
import { pageMetadata, productMetadata, storeMetadata } from './metadata'
import { classifyPath, isPrivatePath } from './paths'
import { robotsTxt } from './robots'
import { sitemapXml, STATIC_SITEMAP_PATHS } from './sitemap'

describe('SEO metadata', () => {
  it('gives public marketing pages unique titles and the verified platform fee', () => {
    const home = pageMetadata('/')
    const about = pageMetadata('/about')
    const pricing = pageMetadata('/pricing')
    const faq = pageMetadata('/faq')

    expect(home.title).toContain('Your Own Online Store')
    expect(about.title).not.toBe(home.title)
    expect(pricing.title).not.toBe(about.title)
    expect(faq.title).not.toBe(pricing.title)
    expect(pricing.description).toContain(`₹${starterPlan.price}`)
    expect(pricing.description).toContain(`${starterPlan.trialDays}-day`)
    expect(pricing.description).not.toContain('₹400')
    expect(pricing.description).not.toContain('30-day')
    expect(home.jsonLd.some((block) => block['@type'] === 'Organization')).toBe(true)
    expect(home.jsonLd.some((block) => block['@type'] === 'WebSite')).toBe(true)
    expect(faq.jsonLd.some((block) => block['@type'] === 'FAQPage')).toBe(true)
  })

  it('marks private and duplicate URLs noindex', () => {
    expect(pageMetadata('/login').robots).toBe('noindex,nofollow')
    expect(pageMetadata('/vendor/orders').robots).toBe('noindex,nofollow')
    expect(pageMetadata('/admin').robots).toBe('noindex,nofollow')
    expect(pageMetadata('/stores/tulasi_industries/cart').robots).toBe('noindex,nofollow')
    expect(pageMetadata('/stores', '?keyword=milk').robots).toBe('noindex,follow')
    expect(isPrivatePath('/checkout')).toBe(true)
    expect(classifyPath('/stores/tulasi_industries/products/12')).toBe('product')
  })

  it('builds store and product documents from real names and prices only', () => {
    const store = storeMetadata({
      id: 'tulasi_industries',
      name: 'Tulasi Industries',
      category: 'Eco products',
      location: 'Hyderabad, Telangana',
      description: 'Areca plates in pack sizes.',
    })
    const product = productMetadata({
      storeId: 'tulasi_industries',
      storeName: 'Tulasi Industries',
      productId: '12',
      name: 'Areca Plate',
      price: 250,
      description: 'Compostable plates.',
    })

    expect(store.title).toBe('Tulasi Industries – Products & Online Store | MithraDirect')
    expect(store.jsonLd.some((block) => block['@type'] === 'Store')).toBe(true)
    expect(JSON.stringify(store.jsonLd)).not.toContain('aggregateRating')
    expect(product.title).toBe('Areca Plate – Tulasi Industries | MithraDirect')
    expect(product.jsonLd.some((block) => block['@type'] === 'Product')).toBe(true)
    expect(JSON.stringify(product.jsonLd)).toContain('"price":250')
    expect(JSON.stringify(product.jsonLd)).toContain('"priceCurrency":"INR"')
  })
})

describe('robots, sitemap and HTML injection', () => {
  it('keeps private areas out of robots.txt and lists the sitemap', () => {
    const robots = robotsTxt()
    expect(robots).toContain('Disallow: /admin')
    expect(robots).toContain('Disallow: /vendor')
    expect(robots).toContain('Disallow: /login')
    expect(robots).toContain('Sitemap: https://mithradirect.com/sitemap.xml')
  })

  it('emits a sitemap of public marketing and sample store URLs', () => {
    const xml = sitemapXml([...STATIC_SITEMAP_PATHS])
    expect(xml).toContain('https://mithradirect.com/about')
    expect(xml).toContain('https://mithradirect.com/stores/tulasi_industries')
    expect(xml).not.toContain('/vendor')
  })

  it('injects canonical tags and JSON-LD into the SPA shell', () => {
    const html = injectSeoIntoHtml(
      '<!doctype html><html><head><title>Old</title><meta name="description" content="Old"></head><body><div id="root"></div></body></html>',
      pageMetadata('/about'),
    )
    expect(html).toContain('About MithraDirect')
    expect(html).toContain('rel="canonical" href="https://mithradirect.com/about"')
    expect(html).toContain('application/ld+json')
    expect(html).toContain('data-seo-fallback="true"')
  })
})
