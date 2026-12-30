import { vendorsService } from '@mithra/api-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BEARER, installFakeApi, signIn, uninstallFakeApi } from '@/test/fake-api'

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))

const { listVendorSizes, updateSizePrice } = await import('./vendor-products.service')

let server: ReturnType<typeof installFakeApi>

beforeEach(() => {
  live = true
  server = installFakeApi()
  signIn()
})

afterEach(() => {
  uninstallFakeApi()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function page(number: number, ids: number[], last: boolean) {
  return { data: {
    result: ids.map((id) => ({
      sku_id: id, vendor_product_id: 42, price_id: id + 100,
      sku_name: 'Test Rice', sku_size: `${id} kg`, list_price: 100, sale_price: 90,
    })),
    page_number: number, last_page: last,
  } }
}

describe('listVendorSizes pagination', () => {
  it('includes prices on later pages even if the server returns fewer rows than requested', async () => {
    server.get.mockResolvedValueOnce(page(0, [1, 2], false)).mockResolvedValueOnce(page(1, [3], true))

    const sizes = await listVendorSizes('vendor-42')

    expect(sizes.map(({ skuId, priceId }) => ({ skuId, priceId }))).toEqual([
      { skuId: '1', priceId: '101' }, { skuId: '2', priceId: '102' }, { skuId: '3', priceId: '103' },
    ])
    const urls = server.get.mock.calls.map(([url]) => new URL(url, 'https://example.test'))
    expect(urls.map((url) => url.pathname)).toEqual([
      '/v1/vendors/vendor-42/products/skus', '/v1/vendors/vendor-42/products/skus',
    ])
    expect(urls.map((url) => url.searchParams.get('page_number'))).toEqual(['0', '1'])
    expect(server.get.mock.calls[0]).toEqual(['/v1/vendors/vendor-42/products/skus?page_number=0&page_size=50'])
    // The vendor's own catalog read is authenticated, unlike the public storefront one.
    expect(server.requests.map((request) => request.headers.Authorization)).toEqual([BEARER, BEARER])
  })

  it('rejects a later-page failure instead of presenting an incomplete catalog as complete', async () => {
    server.get.mockResolvedValueOnce(page(0, [1], false)).mockRejectedValueOnce(new Error('Network down'))
    await expect(listVendorSizes('vendor-42')).rejects.toThrow('Network down')
  })

  it('stops with an error if the backend keeps returning the first page', async () => {
    server.get.mockResolvedValue(page(0, [1], false))
    await expect(listVendorSizes('vendor-42')).rejects.toThrow(/products/)
    expect(server.get).toHaveBeenCalledTimes(2)
  })

  it('accepts an empty final page', async () => {
    server.get.mockResolvedValue(page(0, [], true))
    await expect(listVendorSizes('vendor-42')).resolves.toEqual([])
    expect(server.get).toHaveBeenCalledTimes(1)
  })

  it('stops paging when the Products view is abandoned', async () => {
    const controller = new AbortController()
    // Stubbed at the wrapper: the transport would reject an aborted request itself, and this
    // covers the abort that lands after a page has already arrived.
    const read = vi.spyOn(vendorsService, 'getProductSkus').mockImplementationOnce(async () => {
      controller.abort()
      return page(0, [1], false)
    })

    await expect(listVendorSizes('vendor-42', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('passes the abort signal to the request', async () => {
    const { signal } = new AbortController()
    server.get.mockResolvedValue(page(0, [], true))

    await listVendorSizes('vendor-42', signal)

    expect(server.requests[0].signal).toBe(signal)
  })

  it('rejects missing pagination evidence instead of inventing a final page', async () => {
    server.get.mockResolvedValue({ data: { result: [{ sku_id: 1 }] } })
    await expect(listVendorSizes('vendor-42')).rejects.toThrow(/products/)
    expect(server.get).toHaveBeenCalledTimes(1)
  })

  it('keeps the complete demo catalog available without HTTP', async () => {
    live = false
    expect((await listVendorSizes('vendor-42')).length).toBeGreaterThan(0)
    expect(server.get).not.toHaveBeenCalled()
  })
})

describe('updateSizePrice', () => {
  it('writes the price record with exactly the three accepted fields', async () => {
    await updateSizePrice('101', { skuId: '1', listPrice: 100, salePrice: 90 })

    expect(server.put).toHaveBeenCalledWith('/v1/sku/price/101', { sku_id: 1, list_price: 100, sale_price: 90 })
    expect(server.requests[0].headers.Authorization).toBe(BEARER)
  })
})
