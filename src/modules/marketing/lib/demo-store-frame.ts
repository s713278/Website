import { DEMO_FRAME_API_ORIGIN, DEMO_STORE_ORIGIN, DEMO_STORES } from './demo-stores'

export const DEMO_FRAME_PREFIX = '/demo-frame'

const DEMO_STORE_PATHS = new Set(DEMO_STORES.map((store) => store.path))
const ASSET_PATH = /^\/assets\/[A-Za-z0-9._/-]+$/
const API_PATH = /^\/api\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]*$/
const BOOT_PATH = `${DEMO_FRAME_PREFIX}/boot.js`
const UPSTREAM_TIMEOUT_MS = 10_000
/** Cloudflare adds this to the live store's HTML; off that zone it only 404s or trips the CSP. */
const ANALYTICS_BEACON = /<script\b[^>]*\ssrc="https:\/\/static\.cloudflareinsights\.com\/[^"]*"[^>]*><\/script>/g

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
    .replace(ANALYTICS_BEACON, '')
    .replaceAll('href="/favicon', `href="${DEMO_STORE_ORIGIN}/favicon`)
    .replaceAll('href="/apple-touch-icon', `href="${DEMO_STORE_ORIGIN}/apple-touch-icon`)
  // Served from its own URL so the CSP needs no 'unsafe-inline' for scripts.
  const boot = `<script src="${BOOT_PATH}?store=${encodeURIComponent(storePath)}"></script>`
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

/** The preview only ever reads: nothing a visitor does in it may write to a live store. */
function methodNotAllowed(): Response {
  return new Response('Method not allowed.', {
    status: 405,
    headers: { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' },
  })
}

function isRead(request: Request): boolean {
  return request.method === 'GET' || request.method === 'HEAD'
}

/** The path as the upstream would read it, or `null` when it is malformed or could climb out. */
function decodedSafePath(path: string): string | null {
  try {
    const decoded = decodeURIComponent(path)
    return decoded.includes('..') || decoded.includes('\\') ? null : decoded
  } catch {
    return null
  }
}

function fetchUpstream(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) })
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
  if (url.pathname === BOOT_PATH) {
    if (!isRead(request)) return methodNotAllowed()
    const store = url.searchParams.get('store') ?? ''
    if (!DEMO_STORE_PATHS.has(store)) return new Response('Unknown demo store.', { status: 400 })
    return new Response(request.method === 'HEAD' ? null : demoStoreFrameBootScript(store), {
      headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  const storePath = storePathFromDemoFrame(url.pathname)
  if (storePath) {
    if (!isRead(request)) return methodNotAllowed()
    const upstream = await fetchUpstream(`${DEMO_STORE_ORIGIN}${storePath}`, { headers: { accept: 'text/html' } })
    if (!upstream.ok) return unavailable()
    const html = rewriteDemoStoreHtml(await upstream.text(), storePath)
    return new Response(request.method === 'HEAD' ? null : html, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  if (url.pathname.startsWith(`${DEMO_FRAME_PREFIX}/assets/`)) {
    if (!isRead(request)) return methodNotAllowed()
    const assetPath = url.pathname.slice(DEMO_FRAME_PREFIX.length)
    if (decodedSafePath(assetPath) === null || !ASSET_PATH.test(assetPath)) return unavailable()
    const upstream = await fetchUpstream(`${DEMO_STORE_ORIGIN}${assetPath}`)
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
    if (!isRead(request)) return methodNotAllowed()
    const pathname = url.pathname.slice(`${DEMO_FRAME_PREFIX}/backend`.length)
    const apiPath = `${pathname}${url.search}`
    if (!decodedSafePath(pathname)?.startsWith('/api/') || apiPath.includes('..') || !API_PATH.test(pathname)) {
      return unavailable()
    }
    // Built from nothing, so the caller's Authorization and Cookie headers are never forwarded.
    const headers = new Headers({
      accept: request.headers.get('accept') ?? 'application/json',
      origin: DEMO_STORE_ORIGIN,
      referer: `${DEMO_STORE_ORIGIN}/`,
    })
    const upstream = await fetchUpstream(`${DEMO_FRAME_API_ORIGIN}${apiPath}`, { method: request.method, headers })
    return proxyUpstream(upstream)
  }

  return null
}
