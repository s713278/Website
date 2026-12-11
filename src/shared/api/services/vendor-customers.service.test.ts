import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getHttp } from '@mithra/api-client'
import { vendorCustomersService } from './vendor-customers.service'

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))
vi.mock('./demo-delay', () => ({ demoDelay: () => Promise.resolve() }))
beforeEach(() => {
  live = true
})
afterEach(() => vi.restoreAllMocks())

function envelope(data: unknown) {
  return { data: { success: true, data } }
}

describe('vendor customers service (live)', () => {
  it('calls GET /v1/vendors/{vendor_id}/customers with mobile, page_number, page_size, and signal, authenticated', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(
      envelope({
        result: [
          {
            customer_id: 701,
            first_name: 'Meera',
            last_name: 'Nair',
            mobile_number: 5550000201,
          },
        ],
        page_number: 1,
        page_size: 5,
        total_elements: 12,
        total_pages: 3,
      }),
    )
    const controller = new AbortController()

    const read = await vendorCustomersService.list(
      9001,
      { page: 1, pageSize: 5, mobile: ' 55500 00201 ' },
      { signal: controller.signal },
    )

    expect(read).toEqual({
      items: [{ id: '701', name: 'Meera Nair', mobile: '5550000201' }],
      page: 1,
      pageSize: 5,
      totalElements: 12,
      totalPages: 3,
    })
    expect(get).toHaveBeenCalledWith(
      '/v1/vendors/9001/customers',
      expect.objectContaining({
        params: {
          page_number: 1,
          page_size: 5,
          mobile: '5550000201',
        },
        signal: controller.signal,
      }),
    )
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('defaults to page 0 and pageSize 20 and omits mobile when blank', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(envelope({ result: [] }))

    await vendorCustomersService.list('9001', { mobile: '   ' })

    expect(get).toHaveBeenCalledWith(
      '/v1/vendors/9001/customers',
      expect.objectContaining({
        params: {
          page_number: 0,
          page_size: 20,
        },
      }),
    )
  })
})

describe('vendor customers service (demo)', () => {
  beforeEach(() => {
    live = false
  })

  it('provides more than 5 sample customers and supports 5/20 paging without touching the network', async () => {
    const get = vi.spyOn(getHttp(), 'get')

    const pageOf20 = await vendorCustomersService.list('9001', { page: 0, pageSize: 20 })
    const firstFive = await vendorCustomersService.list('9001', { page: 0, pageSize: 5 })
    const secondFive = await vendorCustomersService.list('9001', { page: 1, pageSize: 5 })

    expect(get).not.toHaveBeenCalled()
    expect(pageOf20.totalElements).toBeGreaterThan(5)
    expect(pageOf20.items.length).toBeLessThanOrEqual(20)
    expect(firstFive.items).toHaveLength(5)
    expect(firstFive.totalPages).toBeGreaterThan(1)
    expect(firstFive.items).toEqual(pageOf20.items.slice(0, 5))
    expect(secondFive.items).toEqual(pageOf20.items.slice(5, 10))
  })

  it('filters sample customers by mobile digits and returns empty results when unmatched', async () => {
    const { items: [first] } = await vendorCustomersService.list('9001', { page: 0, pageSize: 20 })
    expect(first.mobile).toBeTruthy()
    const formatted = `${first.mobile!.slice(0, 5)} ${first.mobile!.slice(5)}`

    const exact = await vendorCustomersService.list('9001', { page: 0, pageSize: 20, mobile: formatted })
    expect(exact.items).toEqual([first])
    expect(exact.totalElements).toBe(1)

    const partial = await vendorCustomersService.list('9001', {
      page: 0,
      pageSize: 20,
      mobile: first.mobile!.slice(-4),
    })
    expect(partial.items).toContainEqual(first)

    const none = await vendorCustomersService.list('9001', { page: 0, pageSize: 20, mobile: '9999999999' })
    expect(none).toMatchObject({ items: [], totalElements: 0, totalPages: 1 })
  })
})
