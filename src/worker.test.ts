import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import vercel from '../vercel.json'
import worker from './worker'

afterEach(() => {
  vi.unstubAllGlobals()
})

const ORIGIN = 'https://mithra.test'

/** Asset responses arrive with immutable headers, as a Response from `fetch` does. */
function env(apiBase?: string) {
  const asset = new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } })
  Object.defineProperty(asset.headers, 'set', { value: () => { throw new TypeError('immutable') } })
  return { ASSETS: { fetch: vi.fn(async () => asset) }, API_BASE_URL: apiBase }
}

function directives(policy: string): Record<string, string[]> {
  return Object.fromEntries(policy.split(';').map((part) => {
    const [name, ...values] = part.trim().split(/\s+/)
    return [name, values]
  }))
}

function expectSecurityHeaders(response: Response) {
  const policy = directives(response.headers.get('content-security-policy') ?? '')
  expect(policy['default-src']).toEqual(["'self'"])
  expect(policy['script-src']).toEqual(["'self'", 'https://checkout.razorpay.com', 'https://maps.googleapis.com'])
  expect(policy['frame-ancestors']).toEqual(["'self'"])
  expect(policy['object-src']).toEqual(["'none'"])
  expect(policy['base-uri']).toEqual(["'self'"])
  expect(policy['form-action']).toEqual(["'self'"])
  expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
  expect(response.headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=(self)')
}

describe('worker security headers', () => {
  it('covers an asset response and keeps its status and type', async () => {
    const response = await worker.fetch(new Request(`${ORIGIN}/stores`), env())

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html')
    expectSecurityHeaders(response)
    expect(await response.text()).toContain('Local marketplace')
  })

  it('serves robots.txt and keeps security headers', async () => {
    const response = await worker.fetch(new Request(`${ORIGIN}/robots.txt`), env())
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Disallow: /vendor')
    expectSecurityHeaders(response)
  })

  it('covers a link-preview crawler response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { product_name: 'Pickle' } })))

    const response = await worker.fetch(
      new Request(`${ORIGIN}/stores/16/products/3`, { headers: { 'user-agent': 'WhatsApp/2.0' } }),
      env(),
    )

    expect(await response.text()).toContain('Pickle')
    expectSecurityHeaders(response)
  })

  it('covers demo-frame responses, refusals and failures', async () => {
    const boot = await worker.fetch(new Request(`${ORIGIN}/demo-frame/boot.js?store=%2Fstores%2Fdemo-store`), env())
    expect(boot.status).toBe(200)
    expectSecurityHeaders(boot)

    const refused = await worker.fetch(new Request(`${ORIGIN}/demo-frame/backend/api/v1/x`, { method: 'POST' }), env())
    expect(refused.status).toBe(405)
    expectSecurityHeaders(refused)

    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('timed out', 'TimeoutError') }))
    const failed = await worker.fetch(new Request(`${ORIGIN}/demo-frame/stores/demo-store`), env())
    expect(failed.status).toBe(502)
    expectSecurityHeaders(failed)
  })

  it('lets the app reach a configured API origin and ignores an unusable one', async () => {
    const connect = async (apiBase?: string) => {
      const response = await worker.fetch(new Request(`${ORIGIN}/`), env(apiBase))
      return directives(response.headers.get('content-security-policy') ?? '')['connect-src']
    }
    const standard = await connect()

    expect(await connect('https://api.other.test/api')).toEqual([...standard, 'https://api.other.test'])
    expect(await connect('https://qa-api.mithradirect.com/api')).toEqual(standard)
    expect(await connect('not a url')).toEqual(standard)
  })
})

describe('static hosting headers match the worker', () => {
  async function workerHeaders(): Promise<Array<[string, string]>> {
    const response = await worker.fetch(new Request(`${ORIGIN}/`), env())
    return [...response.headers].filter(([name]) => name !== 'content-type')
  }
  const sorted = (entries: Array<[string, string]>) =>
    entries.map(([name, value]) => [name.toLowerCase(), value]).sort(([a], [b]) => a.localeCompare(b))

  it('in vercel.json', async () => {
    const rule = vercel.headers.find((entry) => entry.source === '/(.*)')

    expect(sorted(rule!.headers.map((header) => [header.key, header.value]))).toEqual(sorted(await workerHeaders()))
  })

  // Cloudflare serves pages and static files without running the worker.
  it('in public/_headers', async () => {
    const [path, ...lines] = readFileSync('public/_headers', 'utf8').trim().split('\n')

    expect(path).toBe('/*')
    expect(sorted(lines.map((line) => {
      const [name, ...value] = line.trim().split(': ')
      return [name, value.join(': ')]
    }))).toEqual(sorted(await workerHeaders()))
  })
})
