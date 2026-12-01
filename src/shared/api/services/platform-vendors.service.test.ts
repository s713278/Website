import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getHttp } from '@mithra/api-client'
import { platformVendorsService } from './platform-vendors.service'

let live = true
vi.mock('../mode', () => ({ isLiveApi: () => live }))
vi.mock('./demo-delay', () => ({ demoDelay: () => Promise.resolve() }))
beforeEach(() => { live = true })
afterEach(() => vi.restoreAllMocks())

function envelope(data: unknown) {
  return { data: { success: true, data } }
}

describe('platform vendors (live)', () => {
  it('asks for full vendor rows with the search key and paging, authenticated', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(envelope({
      result: [{ vendor_id: 9001, business_name: 'Sample Pickle House', contact_number: '5550000101', status: 'ACTIVE' }],
      page_number: 1,
      page_size: 25,
      total_elements: 26,
      total_pages: 2,
    }))
    const controller = new AbortController()

    const read = await platformVendorsService.list({ page: 1, pageSize: 25, searchKey: '  pickle ' }, { signal: controller.signal })

    expect(read).toEqual({
      items: [{ id: 9001, name: 'Sample Pickle House', phone: '5550000101', vendorStatus: 'ACTIVE', approvalStatus: null, areas: [] }],
      page: 1,
      pageSize: 25,
      totalElements: 26,
      totalPages: 2,
    })
    expect(get).toHaveBeenCalledWith('/v1/vendors/', expect.objectContaining({
      params: { pageNumber: 1, pageSize: 25, name_only: false, search_key: 'pickle' },
      signal: controller.signal,
    }))
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('leaves out an empty search key', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(envelope({ result: [] }))
    await platformVendorsService.list({ page: 0, pageSize: 10, searchKey: '   ' })
    expect(get.mock.calls[0][1]?.params).toEqual({ pageNumber: 0, pageSize: 10, name_only: false })
  })

  it('reads the vendor total from a one-row page, or null when the response does not state it', async () => {
    const get = vi.spyOn(getHttp(), 'get')
      .mockResolvedValueOnce(envelope({ result: [{ vendor_id: 9001, business_name: 'Sample' }], total_elements: 41 }))
      .mockResolvedValueOnce(envelope([{ vendor_id: 9001, business_name: 'Sample' }]))

    await expect(platformVendorsService.getTotal()).resolves.toBe(41)
    await expect(platformVendorsService.getTotal()).resolves.toBeNull()
    expect(get.mock.calls[0][1]?.params).toMatchObject({ pageNumber: 0, pageSize: 1 })
  })
})

describe('platform vendors (demo)', () => {
  beforeEach(() => { live = false })

  it('pages the sample vendors without the network', async () => {
    const get = vi.spyOn(getHttp(), 'get')
    const all = await platformVendorsService.list({ page: 0, pageSize: 50 })
    const second = await platformVendorsService.list({ page: 1, pageSize: 2 })

    expect(get).not.toHaveBeenCalled()
    expect(all.items.length).toBeGreaterThan(2)
    expect(all.totalElements).toBe(all.items.length)
    expect(second.items).toEqual(all.items.slice(2, 4))
    expect(second.totalPages).toBe(Math.ceil(all.items.length / 2))
    await expect(platformVendorsService.getTotal()).resolves.toBe(all.items.length)
  })

  it('searches the sample vendors by business name, phone number or ID', async () => {
    const { items: [first] } = await platformVendorsService.list({ page: 0, pageSize: 50 })

    const byName = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: first.name.slice(0, 6).toUpperCase() })
    expect(byName.items).toContainEqual(first)

    const byPhone = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: first.phone ?? '' })
    expect(byPhone.items).toEqual([first])

    const byId = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: String(first.id) })
    expect(byId.items).toEqual([first])

    const none = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: 'no such vendor' })
    expect(none).toMatchObject({ items: [], totalElements: 0 })
  })
})
