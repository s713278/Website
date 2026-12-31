import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getHttp } from '@mithra/api-client'
import { resetDemoPlatformVendors } from '../fixtures/platform-vendors'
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
  it('asks for full vendor rows with search, status, subscription status and paging, authenticated', async () => {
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
        created_date: '05-01-2026',
        live_at_date: '08-01-2026',
      }],
      page_number: 1,
      page_size: 20,
      total_elements: 26,
      total_pages: 2,
    }))
    const controller = new AbortController()

    const read = await platformVendorsService.list(
      { page: 1, pageSize: 20, searchKey: '  pickle ', status: 'ACTIVE', subscriptionStatus: 'ACTIVE' },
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
        liveAt: '08-01-2026',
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
        status: 'ACTIVE',
        subscription_status: 'ACTIVE',
      },
      signal: controller.signal,
    }))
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

  it('sends a phone pasted as the list shows it as bare digits, and other search text as typed', async () => {
    const get = vi.spyOn(getHttp(), 'get').mockResolvedValue(envelope({ result: [] }))
    const sent = async (searchKey: string) => {
      await platformVendorsService.list({ page: 0, pageSize: 10, searchKey })
      return (get.mock.lastCall?.[1]?.params as { search_key?: string }).search_key
    }

    for (const phone of ['+91 55500 00101', '+915550000101', '91 55500 00101', '55500 00101', '55500-00101']) {
      expect(await sent(phone), phone).toBe('5550000101')
    }
    // Bare digits are sent as typed: the stored form is unconfirmed, so both must stay searchable.
    for (const other of ['5550000101', '915550000101', '9001', 'Sample Store 24', '55500', '5550000101 Stores', '12 5550000101']) {
      expect(await sent(other), other).toBe(other)
    }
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

  it('finds a sample vendor by the phone number as the list shows it', async () => {
    const { items: [first] } = await platformVendorsService.list({ page: 0, pageSize: 50 })
    const digits = first.phone ?? ''

    const read = await platformVendorsService.list({
      page: 0,
      pageSize: 50,
      searchKey: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
    })

    expect(read.items).toEqual([first])
  })

  it('filters sample vendors by status and subscription status, individually and combined', async () => {
    for (const status of ['ACTIVE', 'INACTIVE', 'SUSPENDED']) {
      const read = await platformVendorsService.list({ page: 0, pageSize: 50, status })
      expect(read.items.length, `expected sample vendors with status ${status}`).toBeGreaterThan(0)
      expect(read.items.every((v) => v.vendorStatus === status)).toBe(true)
    }

    for (const subscriptionStatus of ['ACTIVE', 'TRIAL_ACTIVE', 'EXPIRED', 'HALTED', 'CANCELLED', 'TRIAL_EXPIRED', 'NONE']) {
      const read = await platformVendorsService.list({ page: 0, pageSize: 50, subscriptionStatus })
      expect(read.items.length, `expected sample vendors with subscription status ${subscriptionStatus}`).toBeGreaterThan(0)
      if (subscriptionStatus === 'NONE') {
        expect(read.items.every((v) => v.subscriptionStatus === null)).toBe(true)
      } else {
        expect(read.items.every((v) => v.subscriptionStatus === subscriptionStatus)).toBe(true)
      }
    }

    const openPaid = await platformVendorsService.list({
      page: 0,
      pageSize: 50,
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    })
    expect(openPaid.items.length).toBeGreaterThan(0)
    expect(openPaid.items.every((v) => v.vendorStatus === 'ACTIVE' && v.subscriptionStatus === 'ACTIVE')).toBe(true)
  })
})

const CREATE_BODY = {
  business_name: 'SVADA Traditional Foods',
  business_type: 'Traditional Foods',
  owner_name: 'Lakshmi Devi',
  contact_person: 'Lakshmi Devi',
  contact_number: '9912149001',
  fulfillment_type: 'HOME_DELIVERY',
}

describe('platform vendor create', () => {
  afterEach(() => resetDemoPlatformVendors())

  it('posts the profile to /v1/vendors/ and reads the created id', async () => {
    live = true
    const post = vi.spyOn(getHttp(), 'post').mockResolvedValue({
      data: { success: true, status: 201, data: { id: 647, message: 'Vendor profile created successfully.' } },
    })

    await expect(platformVendorsService.create(CREATE_BODY)).resolves.toEqual({
      id: 647,
      message: 'Vendor profile created successfully.',
    })
    expect(post).toHaveBeenCalledWith('/v1/vendors/', CREATE_BODY, expect.anything())
  })

  it('adds a demo vendor and refuses a second profile for the same mobile', async () => {
    live = false
    const post = vi.spyOn(getHttp(), 'post')
    const created = await platformVendorsService.create(CREATE_BODY)
    const listed = await platformVendorsService.list({ page: 0, pageSize: 10, searchKey: String(created.id) })

    expect(post).not.toHaveBeenCalled()
    expect(created.message).toBe('Vendor profile created successfully.')
    expect(listed.items).toEqual([expect.objectContaining({
      id: created.id,
      name: 'SVADA Traditional Foods',
      phone: '9912149001',
    })])

    await expect(platformVendorsService.create(CREATE_BODY)).rejects.toMatchObject({
      status: 400,
      body: {
        failure_reason: `Vendor profile already existed for this mobile #9912149001 with profile ID #${created.id}`,
        user_message: 'Please check the input request and try again.',
      },
    })
    const again = await platformVendorsService.list({ page: 0, pageSize: 50, searchKey: '9912149001' })
    expect(again.items).toHaveLength(1)
  })
})
