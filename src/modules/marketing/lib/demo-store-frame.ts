import { DEMO_FRAME_API_ORIGIN, DEMO_STORE_ORIGIN, DEMO_STORES } from './demo-stores'

export const DEMO_FRAME_PREFIX = '/demo-frame'

const DEMO_STORE_PATHS = new Set(DEMO_STORES.map((store) => store.path))
const ASSET_PATH = /^\/assets\/[A-Za-z0-9._/-]+$/
const API_PATH = /^\/api\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]*$/

export function demoStoreFramePath(storePath: string): string | null {
  return DEMO_STORE_PATHS.has(storePath) ? `${DEMO_FRAME_PREFIX}${storePath}` : null
}

export function storePathFromDemoFrame(urlPath: string): string | null {
  const path = urlPath.split('?')[0] ?? ''
  if (!path.startsWith(`${DEMO_FRAME_PREFIX}/stores/`)) return null
  const storePath = path.slice(DEMO_FRAME_PREFIX.length)
  return DEMO_STORE_PATHS.has(storePath) ? storePath : null
}

export function rewriteDemoStoreHtml(html: string, storePath: string): string {
  const rewritten = rewriteDemoStoreAsset(html)
    .replaceAll('href="/favicon', `href="${DEMO_STORE_ORIGIN}/favicon`)
    .replaceAll('href="/apple-touch-icon', `href="${DEMO_STORE_ORIGIN}/apple-touch-icon`)
  const boot = `<script>${demoStoreFrameBootScript(storePath)}</script>`
  return rewritten.replace('<div id="root"></div>', `${boot}<div id="root"></div>`)
}

export function rewriteDemoStoreAsset(source: string): string {
  return source
    .replaceAll('"/assets/', `"${DEMO_FRAME_PREFIX}/assets/`)
    .replaceAll("'/assets/", `'${DEMO_FRAME_PREFIX}/assets/`)
    .replaceAll('`/assets/', `\`${DEMO_FRAME_PREFIX}/assets/`)
    .replaceAll('url(/assets/', `url(${DEMO_FRAME_PREFIX}/assets/`)
    .replaceAll('"/images/', `"${DEMO_STORE_ORIGIN}/images/`)
    .replaceAll("'/images/", `'${DEMO_STORE_ORIGIN}/images/`)
    .replaceAll('url(/images/', `url(${DEMO_STORE_ORIGIN}/images/`)
}

export function demoStoreFrameBootScript(storePath: string): string {
  return `(function(){history.replaceState(null,"",${JSON.stringify(storePath)});var abs=${JSON.stringify(DEMO_FRAME_API_ORIGIN)};var proxy=${JSON.stringify(`${DEMO_FRAME_PREFIX}/backend`)};function rewrite(url){if(typeof url!=="string")return url;if(url.indexOf(abs)===0)return proxy+url.slice(abs.length);if(url.indexOf("/api/")===0)return proxy+url;return url}var open=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(method,url){arguments[1]=rewrite(String(url));return open.apply(this,arguments)};var fetchOrig=window.fetch;window.fetch=function(input,init){if(typeof input==="string")input=rewrite(input);else if(input&&typeof input.url==="string")input=new Request(rewrite(input.url),input);return fetchOrig.call(this,input,init)}})();`
}

function unavailable(): Response {
  return new Response('Demo store preview is unavailable.', {
    status: 502,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  })
}

async function proxyUpstream(upstream: Response): Promise<Response> {
  const headers = new Headers()
  const contentType = upstream.headers.get('content-type')
  if (contentType) headers.set('content-type', contentType)
  headers.set('cache-control', 'no-store')
  return new Response(upstream.body, { status: upstream.status, headers })
}

export async function demoFrameResponse(request: Request): Promise<Response | null> {
  const url = new URL(request.url)
  const storePath = storePathFromDemoFrame(url.pathname)
  if (storePath) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return unavailable()
    const upstream = await fetch(`${DEMO_STORE_ORIGIN}${storePath}`, { headers: { accept: 'text/html' } })
    if (!upstream.ok) return unavailable()
    const html = rewriteDemoStoreHtml(await upstream.text(), storePath)
    return new Response(request.method === 'HEAD' ? null : html, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  if (url.pathname.startsWith(`${DEMO_FRAME_PREFIX}/assets/`)) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return unavailable()
    const assetPath = url.pathname.slice(DEMO_FRAME_PREFIX.length)
    if (!ASSET_PATH.test(assetPath) || assetPath.includes('..')) return unavailable()
    const upstream = await fetch(`${DEMO_STORE_ORIGIN}${assetPath}`)
    if (!upstream.ok) return unavailable()
    const contentType = upstream.headers.get('content-type') ?? ''
    if (contentType.includes('javascript') || contentType.includes('css') || assetPath.endsWith('.js') || assetPath.endsWith('.css')) {
      const rewritten = rewriteDemoStoreAsset(await upstream.text())
      return new Response(request.method === 'HEAD' ? null : rewritten, {
        status: 200,
        headers: {
          'content-type': contentType || (assetPath.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8'),
          'cache-control': 'no-store',
        },
      })
    }
    return request.method === 'HEAD'
      ? new Response(null, { status: 200, headers: { 'content-type': contentType || 'application/octet-stream' } })
      : proxyUpstream(upstream)
  }

  if (url.pathname.startsWith(`${DEMO_FRAME_PREFIX}/backend/`)) {
    const apiPath = `${url.pathname.slice(`${DEMO_FRAME_PREFIX}/backend`.length)}${url.search}`
    if (!apiPath.startsWith('/api/') || apiPath.includes('..') || !API_PATH.test(apiPath.split('?')[0] ?? '')) {
      return unavailable()
    }
    const headers = new Headers({
      accept: request.headers.get('accept') ?? 'application/json',
      origin: DEMO_STORE_ORIGIN,
      referer: `${DEMO_STORE_ORIGIN}/`,
    })
    const contentType = request.headers.get('content-type')
    if (contentType) headers.set('content-type', contentType)
    const authorization = request.headers.get('authorization')
    if (authorization) headers.set('authorization', authorization)
    const upstream = await fetch(`${DEMO_FRAME_API_ORIGIN}${apiPath}`, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer(),
    })
    return proxyUpstream(upstream)
  }

  return null
}
