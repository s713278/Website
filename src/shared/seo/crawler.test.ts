import { afterEach, describe, expect, it, vi } from 'vitest'
import { injectPublicSeoHtml, publicSeoDocument, seoFileResponse, sitemapResponse } from './crawler'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SEO crawler documents', () => {
  it('serves robots.txt', async () => {
    const response = seoFileResponse(new Request('https://mithradirect.com/robots.txt'))
    expect(response?.headers.get('content-type')).toContain('text/plain')
    expect(await response?.text()).toContain('Disallow: /admin')
  })

  it('builds a sitemap from public listing data when the API answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/storefront/products')) {
          return Response.json({ data: { result: [{ vendor_product_id: 9, product_name: 'Plate' }], last_page: true } })
        }
        if (String(url).includes('/v1/vendors/shops')) {
          return Response.json({ data: [{ store_identifier: 'tulasi_industries', business_name: 'Tulasi Industries' }] })
        }
        return Response.json({ data: { new_vendors: [] } })
      }),
    )

    const response = await sitemapResponse(new Request('https://mithradirect.com/sitemap.xml'), 'https://api.test/api')
    const xml = await response?.text()
    expect(xml).toContain('/stores/tulasi_industries')
    expect(xml).toContain('/stores/tulasi_industries/products/9')
  })

  it('uses live storefront fields for a public store URL', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: {
            business_name: 'Tulasi Industries',
            business_location: 'Hyderabad, Telangana',
            category: 'Eco products',
            description: 'Areca plates.',
            banner_image: 'https://cdn.example.test/banner.jpg',
          },
        }),
      ),
    )

    const resolved = await publicSeoDocument(
      new Request('https://mithradirect.com/stores/tulasi_industries'),
      'https://api.test/api',
    )
    expect(resolved?.doc.title).toBe('Tulasi Industries – Products & Online Store | MithraDirect')
    expect(resolved?.doc.description).toContain('Areca plates')
    expect(resolved?.status).toBe(200)
  })

  it('returns 404 metadata for an unknown path', async () => {
    const resolved = await publicSeoDocument(new Request('https://mithradirect.com/no-such-page'), 'https://api.test/api')
    expect(resolved?.status).toBe(404)
    expect(resolved?.doc.robots).toBe('noindex,nofollow')
  })

  it('injects homepage metadata into the SPA shell', async () => {
    const injected = await injectPublicSeoHtml(
      new Request('https://mithradirect.com/'),
      '<!doctype html><html><head><title>Old</title></head><body><div id="root"></div></body></html>',
      'https://api.test/api',
    )
    expect(injected?.html).toContain('Your Own Online Store')
    expect(injected?.html).toContain('https://mithradirect.com/')
  })
})
