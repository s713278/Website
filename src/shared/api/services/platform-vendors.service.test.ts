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
  it('offers the store and billing state filters in Demo only', () => {
    live = true
    expect(platformVendorsService.supportsStateFilters()).toBe(false)
    live = false
    expect(platformVendorsService.supportsStateFilters()).toBe(true)
  })

  it('asks for full vendor rows with the search key and paging only, authenticated, never sending the unshipped state filters', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(envelope({
      result: [{
        vendor_id: 9001,
        business_name: 'Sample Pickle House',
        owner_name: 'Meera Nair',
        business_type: 'Traditional Foods',
        contact_number: '5550000101',
        status: 'ACTIVE',
        approval_status: 'APPROVED',
        subscription_status: 'ACTIVE',
        create_date: '05-01-2026',
      }],
      page_number: 1,
      page_size: 20,
      total_elements: 26,
      total_pages: 2,
    }))
    const controller = new AbortController()

    const read = await platformVendorsService.list(
      { page: 1, pageSize: 20, searchKey: '  pickle ', status: 'OPEN', subscriptionStatus: 'ACTIVE' },
      { signal: controller.signal },
    )

    expect(read).toEqual({
      items: [{
        id: 9001,
        name: 'Sample Pickle House',
        phone: '5550000101',
        ownerName: 'Meera Nair',
        businessType: 'Traditional Foods',
        vendorStatus: 'ACTIVE',
        approvalStatus: 'APPROVED',
        subscriptionStatus: 'ACTIVE',
        createdAt: '05-01-2026',
        areas: [],
      }],
      page: 1,
      pageSize: 20,
      totalElements: 26,
      totalPages: 2,
    })
    expect(get).toHaveBeenCalledWith('/v1/vendors/', expect.objectContaining({
      params: {
        pageNumber: 1,
        pageSize: 20,
        name_only: false,
        search_key: 'pickle',
      },
      signal: controller.signal,
    }))
    expect(get.mock.calls[0][1]?.params).not.toHaveProperty('status')
    expect(get.mock.calls[0][1]?.params).not.toHaveProperty('subscription_status')
    expect(get.mock.calls[0][1]).not.toHaveProperty('skipAuth', true)
  })

  it('leaves out empty search key and filter parameters', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(envelope({ result: [] }))
    await platformVendorsService.list({
      page: 0,
      pageSize: 10,
      searchKey: '   ',
      status: ' ',
      subscriptionStatus: '',
    })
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

  it('pages the sample vendors across 10 and 20 rows per page without the network', async () => {
    const get = vi.spyOn(getHttp(), 'get')
    const all = await platformVendorsService.list({ page: 0, pageSize: 20 })
    const firstTen = await platformVendorsService.list({ page: 0, pageSize: 10 })
    const secondPage = await platformVendorsService.list({ page: 1, pageSize: 10 })

    expect(get).not.toHaveBeenCalled()
    expect(all.items.length).toBeGreaterThan(10)
    expect(all.totalElements).toBe(all.items.length)
    expect(all.totalPages).toBe(1)
    expect(firstTen.items).toEqual(all.items.slice(0, 10))
    expect(firstTen.totalPages).toBe(2)
    expect(secondPage.items).toEqual(all.items.slice(10))
    await expect(platformVendorsService.getTotal()).resolves.toBe(all.items.length)
  })

  it('searches the sample vendors by business name, owner name, phone number or ID', async () => {
    const { items: [first] } = await platformVendorsService.list({ page: 0, pageSize: 50 })

    const byName = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: first.name.slice(0, 6).toUpperCase() })
    expect(byName.items).toContainEqual(first)

    expect(first.ownerName).toBeTruthy()
    const byOwner = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: first.ownerName!.toLowerCase() })
    expect(byOwner.items).toContainEqual(first)

    const byPhone = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: first.phone ?? '' })
    expect(byPhone.items).toEqual([first])

    const byId = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: String(first.id) })
    expect(byId.items).toEqual([first])

    const none = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: 'no such vendor' })
    expect(none).toMatchObject({ items: [], totalElements: 0 })
  })

  it('filters sample vendors by store state and billing state, individually and combined', async () => {
    for (const status of ['OPEN', 'SETTING_UP', 'UNDER_REVIEW', 'REJECTED', 'SUSPENDED']) {
      const read = await platformVendorsService.list({ page: 0, pageSize: 50, status })
      expect(read.items.length, `expected sample vendors in store state ${status}`).toBeGreaterThan(0)
    }

    for (const subscriptionStatus of ['ACTIVE', 'TRIAL_ACTIVE', 'LAPSED']) {
      const read = await platformVendorsService.list({ page: 0, pageSize: 50, subscriptionStatus })
      expect(read.items.length, `expected sample vendors in billing state ${subscriptionStatus}`).toBeGreaterThan(0)
    }

    const openPaid = await platformVendorsService.list({
      page: 0,
      pageSize: 50,
      status: 'OPEN',
      subscriptionStatus: 'ACTIVE',
    })
    expect(openPaid.items.length).toBeGreaterThan(0)
    expect(openPaid.items.every((v) => v.vendorStatus === 'ACTIVE' && v.approvalStatus === 'APPROVED' && v.subscriptionStatus === 'ACTIVE')).toBe(true)
  })
})
