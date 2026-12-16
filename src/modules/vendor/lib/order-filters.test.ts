import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ORDER_PAGE_SIZE,
  hasActiveOrderFilters,
  hasDeliveryRange,
  normalizeOrderMobile,
  ORDER_PAGE_SIZES,
  ORDER_STATUS_FILTERS,
  parseOrderPageSize,
  parseStatusFilter,
  rangeError,
  readOrdersQuery,
  todayRange,
  writeOrdersQuery,
} from './order-filters'

describe('todayRange', () => {
  it('reads today from local calendar fields, not from UTC', () => {
    // `toISOString()` would hand a vendor in IST yesterday's date before 05:30.
    const beforeDawn = new Date(2026, 8, 9, 2, 0)

    expect(todayRange(beforeDawn)).toEqual({
      startDate: '2026-09-09',
      endDate: '2026-09-09',
    })
  })
})

describe('normalizeOrderMobile', () => {
  it('strips spaces and punctuation to leave digits only', () => {
    expect(normalizeOrderMobile('90000 00001')).toBe('9000000001')
    expect(normalizeOrderMobile('+91-90000-00001')).toBe('919000000001')
  })

  it('returns an empty string for blank or non-digit input', () => {
    expect(normalizeOrderMobile('   ')).toBe('')
    expect(normalizeOrderMobile('abc')).toBe('')
    expect(normalizeOrderMobile(null)).toBe('')
  })
})

describe('parseOrderPageSize', () => {
  it('supports 3, 5, and 10 rows per page, defaulting to 5', () => {
    expect(ORDER_PAGE_SIZES).toEqual([3, 5, 10])
    expect(DEFAULT_ORDER_PAGE_SIZE).toBe(5)
    expect(parseOrderPageSize('3')).toBe(3)
    expect(parseOrderPageSize('5')).toBe(5)
    expect(parseOrderPageSize('10')).toBe(10)
  })

  it('falls back to the default size for absent or unsupported values', () => {
    expect(parseOrderPageSize(null)).toBe(5)
    expect(parseOrderPageSize('20')).toBe(5)
    expect(parseOrderPageSize('abc')).toBe(5)
    expect(parseOrderPageSize('0')).toBe(5)
  })
})

describe('rangeError', () => {
  it('accepts an ordered range, single-day range, and open-ended ranges', () => {
    expect(rangeError({ startDate: '2026-09-08', endDate: '2026-09-14' })).toBeNull()
    expect(rangeError({ startDate: '2026-09-08', endDate: '2026-09-08' })).toBeNull()
    expect(rangeError({ startDate: '2026-09-08', endDate: null })).toBeNull()
    expect(rangeError({ startDate: null, endDate: null })).toBeNull()
  })

  it('refuses a range that ends before it starts', () => {
    expect(rangeError({ startDate: '2026-09-14', endDate: '2026-09-08' })).toBeTruthy()
  })
})

describe('parseStatusFilter', () => {
  it('offers five delivery statuses and keeps legacy pending orders under All only', () => {
    expect(ORDER_STATUS_FILTERS).toEqual([
      'SCHEDULED',
      'IN_PROCESS',
      'SHIPPED',
      'DELIVERED',
      'CANCELLED',
    ])
    expect(parseStatusFilter('PENDING')).toBeNull()
  })

  it('accepts every status the dropdown offers', () => {
    for (const status of ORDER_STATUS_FILTERS) {
      expect(parseStatusFilter(status)).toBe(status)
    }
  })

  it('falls back to no filter rather than sending the server a status it does not have', () => {
    expect(parseStatusFilter('READY')).toBeNull()
    expect(parseStatusFilter(null)).toBeNull()
    expect(parseStatusFilter('pending')).toBeNull()
  })
})

describe('readOrdersQuery', () => {
  it('reads mobile, status, both dates, page, and page size out of the URL', () => {
    const params = new URLSearchParams({
      mobile: '90000 00001',
      status: 'SCHEDULED',
      start: '2026-09-08',
      end: '2026-09-14',
      page: '2',
      size: '10',
    })

    expect(readOrdersQuery(params)).toEqual({
      mobile: '9000000001',
      status: 'SCHEDULED',
      range: { startDate: '2026-09-08', endDate: '2026-09-14' },
      page: 2,
      size: 10,
    })
  })

  it('applies no filters and defaults to page 0, size 5 when the URL carries none', () => {
    expect(readOrdersQuery(new URLSearchParams())).toEqual({
      mobile: '',
      status: null,
      range: { startDate: null, endDate: null },
      page: 0,
      size: 5,
    })
  })

  it('drops a date that is not a calendar day', () => {
    const params = new URLSearchParams({ start: 'last-tuesday', end: '2026-13-40' })

    expect(readOrdersQuery(params).range).toEqual({ startDate: null, endDate: null })
  })

  it('reads a nonsense page or size as defaults', () => {
    expect(readOrdersQuery(new URLSearchParams({ page: '-3', size: '99' }))).toMatchObject({
      page: 0,
      size: 5,
    })
    expect(readOrdersQuery(new URLSearchParams({ page: 'two', size: 'abc' }))).toMatchObject({
      page: 0,
      size: 5,
    })
  })
})

describe('writeOrdersQuery', () => {
  it('round-trips a query through the URL, so filters and paging survive leaving the page', () => {
    const query = {
      mobile: '9000000001',
      status: 'IN_PROCESS' as const,
      range: { startDate: '2026-09-08', endDate: '2026-09-14' },
      page: 3,
      size: 3,
    }

    expect(readOrdersQuery(new URLSearchParams(writeOrdersQuery(query)))).toEqual(query)
  })

  it('leaves out defaults and unset filters, so the URL stays clean', () => {
    expect(
      writeOrdersQuery({
        mobile: '',
        status: null,
        range: { startDate: null, endDate: null },
        page: 0,
        size: 5,
      }),
    ).toEqual({})
  })
})

describe('hasDeliveryRange and hasActiveOrderFilters', () => {
  it('detects any active date end', () => {
    expect(hasDeliveryRange({ startDate: '2026-09-08', endDate: null })).toBe(true)
    expect(hasDeliveryRange({ startDate: null, endDate: '2026-09-08' })).toBe(true)
    expect(hasDeliveryRange({ startDate: null, endDate: null })).toBe(false)
  })

  it('detects when any order filter is active', () => {
    const empty = { mobile: '', status: null, range: { startDate: null, endDate: null } }
    expect(hasActiveOrderFilters(empty)).toBe(false)
    expect(hasActiveOrderFilters({ ...empty, mobile: '9000000001' })).toBe(true)
    expect(hasActiveOrderFilters({ ...empty, status: 'SHIPPED' })).toBe(true)
    expect(hasActiveOrderFilters({ ...empty, range: { startDate: '2026-09-08', endDate: null } })).toBe(true)
  })
})
