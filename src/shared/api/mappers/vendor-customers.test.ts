import { describe, expect, it } from 'vitest'
import { mapVendorCustomerPage, mapVendorCustomerRow } from './vendor-customers'

const REQUESTED = { page: 0, pageSize: 20 }

describe('vendor customers mapping', () => {
  it('maps a paged customer list with first_name/last_name and numeric mobile_number', () => {
    const read = mapVendorCustomerPage(
      {
        success: true,
        data: {
          result: [
            {
              customer_id: 501,
              first_name: 'Ananya',
              last_name: 'Rao',
              country_code: '+91',
              mobile_number: 5550000201,
            },
            {
              user_id: 502,
              full_name: '  Karthik Menon  ',
              mobile_no: '5550000202',
            },
          ],
          page_number: 1,
          page_size: 20,
          total_elements: 24,
          total_pages: 2,
        },
      },
      REQUESTED,
    )

    expect(read).toEqual({
      items: [
        { id: '501', name: 'Ananya Rao', mobile: '5550000201' },
        { id: '502', name: 'Karthik Menon', mobile: '5550000202' },
      ],
      page: 1,
      pageSize: 20,
      totalElements: 24,
      totalPages: 2,
    })
  })

  it('handles alternate field names, missing name/mobile, non-91 country codes, and drops unusable rows', () => {
    const read = mapVendorCustomerPage(
      {
        data: {
          result: [
            { id: 'c-1', customer_name: 'Meera Nair', mobile: '5550000203' },
            { id: 'c-2', firstName: 'Ravi', lastName: '  ', phone: '5550000204' },
            { id: 'c-3', name: 'Sam Patel', country_code: '+1', mobile_number: '5550000205' },
            { customer_id: 504, first_name: ' ', last_name: null, mobile_number: '5550000206' },
            { customer_id: 505, full_name: 'No Phone Customer' },
            { mobile_number: '5550000207', full_name: 'Id From Mobile' },
            {},
            'not a row',
          ],
        },
      },
      REQUESTED,
    )

    expect(read.items).toEqual([
      { id: 'c-1', name: 'Meera Nair', mobile: '5550000203' },
      { id: 'c-2', name: 'Ravi', mobile: '5550000204' },
      { id: 'c-3', name: 'Sam Patel', mobile: '+15550000205' },
      { id: '504', name: null, mobile: '5550000206' },
      { id: '505', name: 'No Phone Customer', mobile: null },
      { id: '5550000207', name: 'Id From Mobile', mobile: '5550000207' },
    ])
    expect(read).toMatchObject({ page: 0, pageSize: 20, totalElements: 6, totalPages: 1 })
  })

  it('tolerates Spring-style content/customers paging and bare arrays', () => {
    const springPage = mapVendorCustomerPage(
      {
        data: {
          content: [{ id: 10, name: 'Divya Iyer', phone_number: '5550000210' }],
          page: 2,
          size: 5,
          totalElements: 11,
          totalPages: 3,
        },
      },
      { page: 0, pageSize: 5 },
    )
    expect(springPage).toEqual({
      items: [{ id: '10', name: 'Divya Iyer', mobile: '5550000210' }],
      page: 2,
      pageSize: 5,
      totalElements: 11,
      totalPages: 3,
    })

    const customersKey = mapVendorCustomerPage(
      { data: { customers: [{ customer_id: 11, name: 'Vikram Das', mobile: '5550000211' }] } },
      REQUESTED,
    )
    expect(customersKey.items).toEqual([{ id: '11', name: 'Vikram Das', mobile: '5550000211' }])

    const bare = mapVendorCustomerPage(
      { data: [{ customer_id: 12, name: 'Priya Verma', mobile: '5550000212' }] },
      REQUESTED,
    )
    expect(bare.items).toEqual([{ id: '12', name: 'Priya Verma', mobile: '5550000212' }])
    expect(bare.totalElements).toBe(1)
  })

  it('returns an empty page for missing or malformed payloads', () => {
    expect(mapVendorCustomerPage(null, REQUESTED)).toEqual({
      items: [],
      page: 0,
      pageSize: 20,
      totalElements: 0,
      totalPages: 1,
    })
    expect(mapVendorCustomerPage({ data: null }, REQUESTED).items).toEqual([])
    expect(mapVendorCustomerRow({})).toBeNull()
  })
})
