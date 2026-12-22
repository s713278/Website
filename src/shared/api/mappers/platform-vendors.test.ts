import { describe, expect, it } from 'vitest'
import { mapPlatformTotal } from './platform-catalog'
import {
  classifyPlatformVendorBillingState,
  derivePlatformVendorStoreState,
  mapPlatformVendorPage,
} from './platform-vendors'

const REQUESTED = { page: 0, pageSize: 10 }

describe('platform vendor list mapping', () => {
  it('maps a paged vendor list in the vendor list’s field names', () => {
    const read = mapPlatformVendorPage({
      success: true,
      data: {
        result: [{
          vendor_id: 9001,
          business_name: 'Sample Pickle House',
          owner_name: 'Meera Nair',
          business_type: 'Traditional Foods',
          contact_number: '5550000101',
          status: 'ACTIVE',
          approval_status: 'APPROVED',
          subscription_status: 'ACTIVE',
          created_date: '15-01-2026',
          live_at_date: '2026-01-16T10:00:00',
          zip_codes: ['560038', '560025'],
        }],
        page_number: 2,
        page_size: 10,
        total_elements: 41,
        total_pages: 5,
      },
    }, REQUESTED)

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
        createdAt: '15-01-2026',
        liveAt: '2026-01-16T10:00:00',
        areas: ['560038', '560025'],
      }],
      page: 2,
      pageSize: 10,
      totalElements: 41,
      totalPages: 5,
    })
  })

  it('leaves missing row fields empty and drops a row without an id or name', () => {
    const read = mapPlatformVendorPage({
      data: {
        result: [
          { id: 9002, business_name: '  Sample Spice Corner ' },
          {
            vendor_id: 9003,
            business_name: 'Sample Dairy',
            owner_name: '  Ravi Kumar  ',
            business_type: { name: 'Dairy' },
            contact_number: 5550000103,
            status: '',
            subscription: { status: 'TRIAL_ACTIVE' },
            created_at: '2026-02-04T09:15:00Z',
            live_at: '2026-02-05T11:00:00Z',
            zip_codes: '560043, 560076',
          },
          { vendor_id: 9007, business_name: 'Sample Oils', zip_codes: [560011, ' ', null] },
          { business_name: 'No id' },
          { vendor_id: 9004 },
          'not a row',
        ],
      },
    }, REQUESTED)

    expect(read.items).toEqual([
      {
        id: 9002,
        name: 'Sample Spice Corner',
        phone: null,
        ownerName: null,
        businessType: null,
        vendorStatus: null,
        approvalStatus: null,
        subscriptionStatus: null,
        createdAt: null,
        liveAt: null,
        areas: [],
      },
      {
        id: 9003,
        name: 'Sample Dairy',
        phone: '5550000103',
        ownerName: 'Ravi Kumar',
        businessType: 'Dairy',
        vendorStatus: null,
        approvalStatus: null,
        subscriptionStatus: 'TRIAL_ACTIVE',
        createdAt: '2026-02-04T09:15:00Z',
        liveAt: '2026-02-05T11:00:00Z',
        areas: ['560043', '560076'],
      },
      {
        id: 9007,
        name: 'Sample Oils',
        phone: null,
        ownerName: null,
        businessType: null,
        vendorStatus: null,
        approvalStatus: null,
        subscriptionStatus: null,
        createdAt: null,
        liveAt: null,
        areas: ['560011'],
      },
    ])
    expect(read).toMatchObject({ page: 0, pageSize: 10, totalElements: 3, totalPages: 1 })
  })

  it('derives store state with suspension and rejection taking precedence', () => {
    expect(derivePlatformVendorStoreState({ vendorStatus: 'ACTIVE', approvalStatus: 'APPROVED' })).toBe('OPEN')
    expect(derivePlatformVendorStoreState({ vendorStatus: 'ACTIVE', approvalStatus: 'ACTIVE' })).toBe('OPEN')
    expect(derivePlatformVendorStoreState({ vendorStatus: 'INACTIVE', approvalStatus: 'PENDING' })).toBe('SETTING_UP')
    expect(derivePlatformVendorStoreState({ vendorStatus: 'ACTIVE', approvalStatus: 'PENDING' })).toBe('UNDER_REVIEW')
    expect(derivePlatformVendorStoreState({ vendorStatus: 'ACTIVE', approvalStatus: 'REJECTED' })).toBe('REJECTED')
    expect(derivePlatformVendorStoreState({ vendorStatus: 'SUSPENDED', approvalStatus: 'REJECTED' })).toBe('SUSPENDED')
    expect(derivePlatformVendorStoreState({ vendorStatus: 'ACTIVE', approvalStatus: null })).toBeNull()
    expect(derivePlatformVendorStoreState({ vendorStatus: null, approvalStatus: null })).toBeNull()
  })

  it('classifies billing statuses into paid, trialling, or lapsed', () => {
    expect(classifyPlatformVendorBillingState('ACTIVE')).toBe('PAID')
    expect(classifyPlatformVendorBillingState('Paid')).toBe('PAID')
    expect(classifyPlatformVendorBillingState('TRIAL_ACTIVE')).toBe('TRIALLING')
    expect(classifyPlatformVendorBillingState('trial')).toBe('TRIALLING')
    expect(classifyPlatformVendorBillingState('EXPIRED')).toBe('LAPSED')
    expect(classifyPlatformVendorBillingState('TRIAL_EXPIRED')).toBe('LAPSED')
    expect(classifyPlatformVendorBillingState('HALTED')).toBe('LAPSED')
    expect(classifyPlatformVendorBillingState('CANCELLED')).toBe('LAPSED')
    expect(classifyPlatformVendorBillingState('INACTIVE')).toBe('LAPSED')
    expect(classifyPlatformVendorBillingState('LAPSED')).toBe('LAPSED')
    expect(classifyPlatformVendorBillingState(null)).toBeNull()
    expect(classifyPlatformVendorBillingState('UNKNOWN_FUTURE')).toBeNull()
  })

  it('prefers created_date over the older create_date key and leaves a missing live_at_date empty', () => {
    const read = mapPlatformVendorPage({
      data: {
        result: [{
          vendor_id: 9008,
          business_name: 'Sample Coffee',
          created_date: '2026-12-10T21:57:40.167855',
          create_date: '10-12-2026',
        }],
      },
    }, REQUESTED)
    expect(read.items[0]).toMatchObject({
      createdAt: '2026-12-10T21:57:40.167855',
      liveAt: null,
    })
  })

  it('reads a bare list of vendors as a single page', () => {
    const read = mapPlatformVendorPage({ data: [{ vendor_id: 9005, business_name: 'Sample Bakery' }] }, REQUESTED)
    expect(read.items.map((vendor) => vendor.id)).toEqual([9005])
    expect(read.totalElements).toBe(1)
  })

  it('reads no rows from a response without a list', () => {
    expect(mapPlatformVendorPage({ data: null }, REQUESTED).items).toEqual([])
    expect(mapPlatformVendorPage(undefined, REQUESTED).items).toEqual([])
  })

  it('reads the total vendor count only when the response states it', () => {
    expect(mapPlatformTotal({ data: { result: [], total_elements: 41 } })).toBe(41)
    expect(mapPlatformTotal({ data: { result: [{ vendor_id: 1, business_name: 'A' }] } })).toBeNull()
    expect(mapPlatformTotal({ data: [{ vendor_id: 1, business_name: 'A' }] })).toBeNull()
    expect(mapPlatformTotal({ data: { total_elements: 'many' } })).toBeNull()
  })
})
