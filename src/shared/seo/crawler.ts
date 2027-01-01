import { isShareCrawler } from '../lib/share-preview'
import { injectSeoIntoHtml, standaloneSeoDocument } from './html'
import {
  notFoundMetadata,
  pageMetadata,
  productMetadata,
  storeMetadata,
  type SeoDocument,
} from './metadata'
import { classifyPath, isKnownAppPath, normalizePathname, productTargetFromPath, storeIdFromPublicPath } from './paths'
import { robotsTxt } from './robots'
import { collectSitemapPaths, sitemapXml, STATIC_SITEMAP_PATHS } from './sitemap'
import { canonicalOrigin } from './site'
import { productSeoFromPayload, storeSeoFromPayload } from './storefront-payload'

const SEARCH_CRAWLER =
  /Googlebot|Google-InspectionTool|bingbot|BingPreview|Slurp|DuckDuckBot|Baiduspider|Yandex|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Applebot|GPTBot|ChatGPT-User|ClaudeBot|anthropic-ai|PerplexityBot|Bytespider|CCBot|Amazonbot/i

export function isSearchCrawler(userAgent: string) {
  return SEARCH_CRAWLER.test(userAgent) || isShareCrawler(userAgent)
}

export function seoFileResponse(request: Request): Response | null {
  const url = new URL(request.url)
  const origin = canonicalOrigin(url.origin)
  if (url.pathname === '/robots.txt') {
    return new Response(request.method === 'HEAD' ? null : robotsTxt(origin), {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' },
    })
  }
  return null
}

export async function sitemapResponse(request: Request, apiBase: string): Promise<Response | null> {
  const url = new URL(request.url)
  if (url.pathname !== '/sitemap.xml') return null
  const origin = canonicalOrigin(url.origin)
  let paths: string[] = [...STATIC_SITEMAP_PATHS]
  try {
    paths = await collectSitemapPaths(apiBase)
  } catch {
    // Static public URLs still belong in the sitemap when the listing API is unavailable.
  }
  return new Response(request.method === 'HEAD' ? null : sitemapXml(paths, origin), {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=1800' },
  })
}

export function preferredHostRedirect(request: Request): Response | null {
  const url = new URL(request.url)
  if (url.hostname === 'www.mithradirect.com') {
    url.hostname = 'mithradirect.com'
    url.protocol = 'https:'
    return Response.redirect(url.toString(), 301)
  }
  if (url.pathname === '/home') {
    url.pathname = '/'
    return Response.redirect(url.toString(), 301)
  }
  return null
}

export async function publicSeoDocument(
  request: Request,
  apiBase: string,
): Promise<{ doc: SeoDocument; status: number } | null> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  const url = new URL(request.url)
  const path = normalizePathname(url.pathname)
  if (path === '/robots.txt' || path === '/sitemap.xml') return null
  if (!isKnownAppPath(path) && classifyPath(path) === 'unknown') {
    return { doc: notFoundMetadata(), status: 404 }
  }

  const kind = classifyPath(path)
  if (kind === 'store' || kind === 'store-contact') {
    const storeId = storeIdFromPublicPath(path)
    if (!storeId) return { doc: notFoundMetadata(), status: 404 }
    const shop = await readData(`${apiBase.replace(/\/+$/, '')}/v1/vendors/${encodeURIComponent(storeId)}/storefront`)
    const input = storeSeoFromPayload(storeId, shop)
    if (!input) return { doc: { ...notFoundMetadata(), title: 'Store not found | MithraDirect' }, status: 404 }
    const doc = storeMetadata(input, canonicalOrigin(url.origin))
    if (kind === 'store-contact') {
      return {
        doc: {
          ...doc,
          title: `Contact ${input.name} | MithraDirect`,
          canonicalPath: `/stores/${storeId}/contact`,
          robots: 'noindex,follow',
        },
        status: 200,
      }
    }
    return { doc, status: 200 }
  }

  if (kind === 'product') {
    const target = productTargetFromPath(path)
    if (!target) return { doc: notFoundMetadata(), status: 404 }
    const base = apiBase.replace(/\/+$/, '')
    const [product, shop] = await Promise.all([
      readData(
        `${base}/v1/vendors/${encodeURIComponent(target.storeId)}/storefront/products/${encodeURIComponent(target.productId)}`,
      ),
      readData(`${base}/v1/vendors/${encodeURIComponent(target.storeId)}/storefront`).catch(() => null),
    ])
    const input = productSeoFromPayload(target.storeId, target.productId, product, shop)
    if (!input) return { doc: { ...notFoundMetadata(), title: 'Product unavailable | MithraDirect' }, status: 404 }
    return { doc: productMetadata(input, canonicalOrigin(url.origin)), status: 200 }
  }

  return { doc: pageMetadata(path, url.search, canonicalOrigin(url.origin)), status: classifyPath(path) === 'unknown' ? 404 : 200 }
}

export async function injectPublicSeoHtml(
  request: Request,
  html: string,
  apiBase: string,
): Promise<{ html: string; status: number } | null> {
  const resolved = await publicSeoDocument(request, apiBase)
  if (!resolved) return null
  const origin = canonicalOrigin(new URL(request.url).origin)
  return { html: injectSeoIntoHtml(html, resolved.doc, origin), status: resolved.status }
}

export async function crawlerHtmlDocument(request: Request, apiBase: string): Promise<Response | null> {
  const agent = request.headers.get('user-agent') ?? ''
  if (!isSearchCrawler(agent) || isShareCrawler(agent)) return null
  const resolved = await publicSeoDocument(request, apiBase)
  if (!resolved) return null
  const origin = canonicalOrigin(new URL(request.url).origin)
  return new Response(request.method === 'HEAD' ? null : standaloneSeoDocument(resolved.doc, origin), {
    status: resolved.status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  })
}

async function readData(url: string): Promise<Record<string, unknown> | null> {
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) return null
  const body: unknown = await response.json()
  if (!body || typeof body !== 'object') return null
  const record = body as Record<string, unknown>
  const data = record.data
  if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>
  return record
}
