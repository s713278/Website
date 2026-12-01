import { describe, expect, it } from 'vitest'
import { mapPlatformTotal } from './platform-catalog'
import { mapPlatformVendorPage } from './platform-vendors'

const REQUESTED = { page: 0, pageSize: 10 }

describe('platform vendor list mapping', () => {
  it('maps a paged vendor list in the vendor list’s field names', () => {
    const read = mapPlatformVendorPage({
      success: true,
      data: {
        result: [{
          vendor_id: 9001,
          business_name: 'Sample Pickle House',
          contact_number: '5550000101',
          status: 'ACTIVE',
          approval_status: 'APPROVED',
          zip_codes: ['560038', '560025'],
        }],
        page_number: 2,
        page_size: 10,
        total_elements: 41,
        total_pages: 5,
      },
    }, REQUESTED)

    expect(read).toEqual({
      items: [{ id: 9001, name: 'Sample Pickle House', phone: '5550000101', vendorStatus: 'ACTIVE', approvalStatus: 'APPROVED', areas: ['560038', '560025'] }],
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
          { vendor_id: 9003, business_name: 'Sample Dairy', contact_number: 5550000103, status: '', zip_codes: '560043, 560076' },
          { vendor_id: 9007, business_name: 'Sample Oils', zip_codes: [560011, ' ', null] },
          { business_name: 'No id' },
          { vendor_id: 9004 },
          'not a row',
        ],
      },
    }, REQUESTED)

    expect(read.items).toEqual([
      { id: 9002, name: 'Sample Spice Corner', phone: null, vendorStatus: null, approvalStatus: null, areas: [] },
      { id: 9003, name: 'Sample Dairy', phone: '5550000103', vendorStatus: null, approvalStatus: null, areas: ['560043', '560076'] },
      { id: 9007, name: 'Sample Oils', phone: null, vendorStatus: null, approvalStatus: null, areas: ['560011'] },
    ])
    expect(read).toMatchObject({ page: 0, pageSize: 10, totalElements: 3, totalPages: 1 })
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
