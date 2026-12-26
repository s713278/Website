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
    expect(html).toContain('history.replaceState(null,"","/stores/butcher_cloud_kitchen")')
    expect(html).toContain(DEMO_FRAME_API_ORIGIN)
    expect(html).toContain('/demo-frame/backend')
  })

  it('keeps store images and scripts on reachable preview URLs', () => {
    expect(rewriteDemoStoreAsset('Mx="/assets/logo.png";src:"/images/auth/phone.png"')).toBe(
      'Mx="/demo-frame/assets/logo.png";src:"https://mithradirect.com/images/auth/phone.png"',
    )
  })

  it('forwards the signed-in cart Authorization header to the live API', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('{"success":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    const response = await demoFrameResponse(new Request(
      'http://127.0.0.1:5173/demo-frame/backend/api/v1/vendors/16/cart',
      {
        method: 'POST',
        headers: {
          accept: 'application/json',
          authorization: 'Bearer signed-in-token',
          'content-type': 'application/json',
        },
        body: '{}',
      },
    ))

    expect(response?.status).toBe(200)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${DEMO_FRAME_API_ORIGIN}/api/v1/vendors/16/cart`)
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(
      'Bearer signed-in-token',
    )
  })
})
