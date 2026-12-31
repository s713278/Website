import { demoFrameResponse } from './modules/marketing/lib/demo-store-frame'
import { withSecurityHeaders } from './shared/lib/security-headers'
import { DEFAULT_API_BASE, productCrawlerHtml } from './shared/lib/share-crawler'
import {
  injectPublicSeoHtml,
  preferredHostRedirect,
  seoFileResponse,
  sitemapResponse,
} from './shared/seo/crawler'

type AssetBinding = {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
}

type Env = {
  ASSETS: AssetBinding
  API_BASE_URL?: string
}

async function respond(request: Request, env: Env): Promise<Response> {
  const redirect = preferredHostRedirect(request)
  if (redirect) return redirect

  const seoFile = seoFileResponse(request)
  if (seoFile) return seoFile

  const apiBase = env.API_BASE_URL || DEFAULT_API_BASE
  const sitemap = await sitemapResponse(request, apiBase)
  if (sitemap) return sitemap

  if (new URL(request.url).pathname.startsWith('/demo-frame/')) {
    try {
      const framed = await demoFrameResponse(request)
      if (framed) return framed
    } catch {
      return new Response('Demo store preview is unavailable.', { status: 502 })
    }
  }
  if (request.method === 'GET' || request.method === 'HEAD') {
    try {
      const html = await productCrawlerHtml(request, apiBase)
      if (html) {
        return new Response(request.method === 'HEAD' ? null : html, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'public, max-age=300',
          },
        })
      }
    } catch {
      // A preview miss still serves the shop.
    }
  }

  const asset = await env.ASSETS.fetch(request)
  const type = asset.headers.get('content-type') ?? ''
  if ((request.method === 'GET' || request.method === 'HEAD') && type.includes('text/html')) {
    const html = await asset.text()
    try {
      const injected = await injectPublicSeoHtml(request, html, apiBase)
      if (injected) {
        return new Response(request.method === 'HEAD' ? null : injected.html, {
          status: injected.status,
          headers: { 'content-type': type || 'text/html; charset=utf-8' },
        })
      }
    } catch {
      return new Response(request.method === 'HEAD' ? null : html, {
        status: asset.status,
        headers: { 'content-type': type || 'text/html; charset=utf-8' },
      })
    }
    return new Response(request.method === 'HEAD' ? null : html, {
      status: asset.status,
      headers: { 'content-type': type || 'text/html; charset=utf-8' },
    })
  }
  return asset
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return withSecurityHeaders(await respond(request, env), env.API_BASE_URL)
  },
}
