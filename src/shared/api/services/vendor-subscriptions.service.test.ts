import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BEARER, installFakeApi, signIn, uninstallFakeApi } from '@/test/fake-api'

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))

const { listVendorSubscriptions } = await import('./vendor-subscriptions.service')

let server: ReturnType<typeof installFakeApi>

beforeEach(() => {
  live = true
  server = installFakeApi()
  signIn()
})

afterEach(() => {
  uninstallFakeApi()
  vi.unstubAllGlobals()
})

describe('listVendorSubscriptions', () => {
  it('returns every demo status through the same mapped page without a request', async () => {
    live = false

    const page = await listVendorSubscriptions('vendor-1')

    expect(new Set(page.subscriptions.map((subscription) => subscription.status))).toEqual(
      new Set(['PENDING', 'ACTIVE', 'DELETED', 'EXPIRED']),
    )
    expect(server.get).not.toHaveBeenCalled()
  })

  it('uses the endpoint paging names and the signed-in vendor id supplied by its caller', async () => {
    server.get.mockResolvedValue({
      data: {
        result: [],
        page_number: 2,
        page_size: 10,
        total_elements: 0,
        total_pages: 0,
        last_page: true,
      },
    })

    await listVendorSubscriptions('vendor-42', { page: 2, status: 'DELETED' })

    expect(server.get).toHaveBeenCalledWith(
      '/v1/vendors/vendor-42/subs?page_number=2&page_size=10&status=DELETED',
    )
    expect(server.requests[0].headers.Authorization).toBe(BEARER)
  })

  it('omits the status filter when there is none', async () => {
    server.get.mockResolvedValue({ data: { result: [] } })

    await listVendorSubscriptions('vendor-42')

    expect(server.get).toHaveBeenCalledWith('/v1/vendors/vendor-42/subs?page_number=0&page_size=10')
  })
})
