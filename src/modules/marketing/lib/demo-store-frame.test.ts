import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEMO_FRAME_API_ORIGIN } from './demo-stores'
import {
  demoFrameResponse,
  demoStoreFramePath,
  rewriteDemoStoreAsset,
  rewriteDemoStoreHtml,
  storePathFromDemoFrame,
} from './demo-store-frame'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('demo store frame', () => {
  it('builds a same-origin preview path for a live demo store', () => {
    expect(demoStoreFramePath('/stores/butcher_cloud_kitchen')).toBe(
      '/demo-frame/stores/butcher_cloud_kitchen',
    )
    expect(storePathFromDemoFrame('/demo-frame/stores/butcher_cloud_kitchen')).toBe(
      '/stores/butcher_cloud_kitchen',
    )
    expect(storePathFromDemoFrame('/stores/butcher_cloud_kitchen')).toBeNull()
    expect(demoStoreFramePath('/stores/not-a-demo')).toBeNull()
  })

  it('rewrites the live store shell onto this origin and restores the store path', () => {
    const html = rewriteDemoStoreHtml(
      '<link href="/assets/index.css"><script src="/assets/index.js"></script><div id="root"></div>',
      '/stores/butcher_cloud_kitchen',
    )
    expect(html).toContain('href="/demo-frame/assets/index.css"')
    expect(html).toContain('src="/demo-frame/assets/index.js"')
    expect(html).toContain(
      '<script src="/demo-frame/boot.js?store=%2Fstores%2Fbutcher_cloud_kitchen"></script><div id="root">',
    )
    expect(html).not.toContain('history.replaceState')
  })

  it('drops the Cloudflare analytics beacon the live edge injects into the store shell', () => {
    const beacon = '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/vce70" integrity="sha512-abc==" data-cf-beacon=\'{"version":"2024.11.0","token":"t","r":1}\' crossorigin="anonymous"></script>'

    const html = rewriteDemoStoreHtml(
      `<script type="module" src="/assets/index.js"></script><div id="root"></div>\n${beacon}\n</body>`,
      '/stores/butcher_cloud_kitchen',
    )

    expect(html).not.toContain('cloudflareinsights')
    expect(html).not.toContain('data-cf-beacon')
    expect(html).toContain('<script type="module" src="/demo-frame/assets/index.js"></script>')
    expect(html).toContain('<script src="/demo-frame/boot.js?store=%2Fstores%2Fbutcher_cloud_kitchen"></script><div id="root"></div>')
    expect(html).toContain('</body>')
  })

  it('keeps store images and scripts on reachable preview URLs', () => {
    expect(rewriteDemoStoreAsset('Mx="/assets/logo.png";src:"/images/auth/phone.png"')).toBe(
      'Mx="/demo-frame/assets/logo.png";src:"https://mithradirect.com/images/auth/phone.png"',
    )
  })

  const proxy = 'http://127.0.0.1:5173/demo-frame/backend'
  const stubUpstream = () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('{"success":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('refuses %s through the backend proxy', async (method) => {
    const fetchMock = stubUpstream()

    const response = await demoFrameResponse(new Request(`${proxy}/api/v1/vendors/16/cart`, {
      method,
      headers: { authorization: 'Bearer signed-in-token' },
    }))

    expect(response?.status).toBe(405)
    expect(response?.headers.get('allow')).toBe('GET, HEAD')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads through the proxy without any credential, under a timeout', async () => {
    const fetchMock = stubUpstream()

    const response = await demoFrameResponse(new Request(`${proxy}/api/v1/vendors/16/storefront?q=a.b%20c`, {
      headers: { authorization: 'Bearer signed-in-token', cookie: 'session=1' },
    }))

    expect(response?.status).toBe(200)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${DEMO_FRAME_API_ORIGIN}/api/v1/vendors/16/storefront?q=a.b%20c`)
    const sent = new Headers(fetchMock.mock.calls[0]?.[1]?.headers)
    expect(sent.get('authorization')).toBeNull()
    expect(sent.get('cookie')).toBeNull()
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([
    '/api/%2e%2e/%2e%2e/admin',
    '/api/..%2fadmin',
    '/api/%2e%2e%2fadmin',
    '/api/v1%5c..%5cadmin',
    '/api/%E0%A4%A',
  ])('never fetches upstream for the backend path %s', async (path) => {
    const fetchMock = stubUpstream()

    await demoFrameResponse(new Request(`${proxy}${path}`))

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['..%2findex.js', '%2e%2e%2findex.js', 'x%5c..%5cy.js', '%E0%A4%A.js'])(
    'never fetches upstream for the asset path %s',
    async (path) => {
      const fetchMock = stubUpstream()

      const response = await demoFrameResponse(new Request(`http://127.0.0.1:5173/demo-frame/assets/${path}`))

      expect(response?.status).toBe(502)
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it('puts a timeout on the store page and asset reads', async () => {
    const fetchMock = stubUpstream()

    await demoFrameResponse(new Request('http://127.0.0.1:5173/demo-frame/stores/butcher_cloud_kitchen'))
    await demoFrameResponse(new Request('http://127.0.0.1:5173/demo-frame/assets/index.js'))

    expect(fetchMock.mock.calls.map((call) => call[1]?.signal instanceof AbortSignal)).toEqual([true, true])
  })

  it('serves the boot script for a demo store only', async () => {
    const boot = (query: string) => demoFrameResponse(new Request(`http://127.0.0.1:5173/demo-frame/boot.js${query}`))

    const served = await boot(`?store=${encodeURIComponent('/stores/butcher_cloud_kitchen')}`)
    expect(served?.status).toBe(200)
    expect(served?.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(served?.headers.get('cache-control')).toBe('no-store')
    const script = await served?.text()
    expect(script).toContain('history.replaceState(null,"","/stores/butcher_cloud_kitchen")')
    expect(script).toContain(DEMO_FRAME_API_ORIGIN)
    expect(script).toContain('/demo-frame/backend')

    for (const query of ['', '?store=%2Fstores%2Fnot-a-demo', '?store=%22%3Balert(1)']) {
      expect((await boot(query))?.status).toBe(400)
    }
  })
})
