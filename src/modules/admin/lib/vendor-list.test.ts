import { describe, expect, it } from 'vitest'
import {
  formatVendorJoinedDate,
  formatVendorPhone,
  presentVendorAccountStatus,
  presentVendorApprovalStatus,
  presentVendorBillingState,
  readAdminCatalogVendorState,
  readAdminVendorsListState,
} from './vendor-list'

describe('admin vendor list presentation helpers', () => {
  it('formats 10-digit and +91 phone numbers for display', () => {
    expect(formatVendorPhone('5550000101')).toBe('+91 55500 00101')
    expect(formatVendorPhone('915550000101')).toBe('+91 55500 00101')
    expect(formatVendorPhone('+91 55500-00101')).toBe('+91 55500 00101')
    expect(formatVendorPhone('555-1234')).toBe('555-1234')
    expect(formatVendorPhone('   ')).toBeNull()
    expect(formatVendorPhone(null)).toBeNull()
  })

  it('formats joined dates from DD-MM-YYYY, YYYY-MM-DD, and ISO timestamps without timezone drift', () => {
    expect(formatVendorJoinedDate('05-01-2026')).toBe('5 Jan 2026')
    expect(formatVendorJoinedDate('2026-03-19')).toBe('19 Mar 2026')
    expect(formatVendorJoinedDate('2026-02-04T09:15:00Z')).toBe('4 Feb 2026')
    expect(formatVendorJoinedDate('2026-12-10T21:57:40.167855')).toBe('10 Dec 2026')
    expect(formatVendorJoinedDate('Q1 2026')).toBe('Q1 2026')
    expect(formatVendorJoinedDate('   ')).toBeNull()
    expect(formatVendorJoinedDate(null)).toBeNull()
  })

  it('presents account status and approval status as separate listing badges', () => {
    expect(presentVendorAccountStatus('ACTIVE')).toEqual({ label: 'Active', tone: 'success' })
    expect(presentVendorAccountStatus('INACTIVE')).toEqual({ label: 'Inactive', tone: 'neutral' })
    expect(presentVendorAccountStatus('SUSPENDED')).toEqual({ label: 'Suspended', tone: 'danger' })
    expect(presentVendorAccountStatus('PAUSED')).toEqual({ label: 'PAUSED', tone: 'neutral' })
    expect(presentVendorAccountStatus(null)).toBeNull()
    expect(presentVendorApprovalStatus('APPROVED')).toEqual({ label: 'Approved', tone: 'success' })
    expect(presentVendorApprovalStatus('PENDING')).toEqual({ label: 'Pending', tone: 'warning' })
    expect(presentVendorApprovalStatus('REJECTED')).toEqual({ label: 'Rejected', tone: 'danger' })
    expect(presentVendorApprovalStatus('  ')).toBeNull()
    expect(presentVendorApprovalStatus(null)).toBeNull()
  })

  it('presents billing states with glossary labels and falls back cleanly on unknown or missing values', () => {
    expect(presentVendorBillingState('ACTIVE')).toEqual({ label: 'Paid', tone: 'success' })
    expect(presentVendorBillingState('TRIAL_ACTIVE')).toEqual({ label: 'Trialling', tone: 'neutral' })
    expect(presentVendorBillingState('PAST_DUE')).toEqual({ label: 'Retrying', tone: 'warning' })
    expect(presentVendorBillingState('PAYMENT_PENDING')).toEqual({ label: 'Confirming', tone: 'warning' })
    expect(presentVendorBillingState('EXPIRED')).toEqual({ label: 'Lapsed', tone: 'danger' })
    expect(presentVendorBillingState('TRIAL_EXPIRED')).toEqual({ label: 'Lapsed', tone: 'danger' })
    expect(presentVendorBillingState('HALTED')).toEqual({ label: 'Lapsed', tone: 'danger' })
    expect(presentVendorBillingState('CANCELLED')).toEqual({ label: 'Lapsed', tone: 'danger' })
    expect(presentVendorBillingState('PAUSED')).toEqual({ label: 'PAUSED', tone: 'neutral' })
    expect(presentVendorBillingState('  ')).toBeNull()
    expect(presentVendorBillingState(null)).toBeNull()
  })

  it('reads and validates saved Admin Vendors router state', () => {
    expect(readAdminVendorsListState(null)).toBeNull()
    expect(readAdminVendorsListState({})).toBeNull()
    expect(readAdminVendorsListState({ vendorsList: 'bad' })).toBeNull()
    expect(readAdminVendorsListState({
      vendorsList: {
        searchKey: 'Pickle',
        status: 'ACTIVE',
        subscriptionStatus: 'ACTIVE',
        page: 2,
        pageSize: 20,
      },
    })).toEqual({
      searchKey: 'Pickle',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
      page: 2,
      pageSize: 20,
    })
    expect(readAdminVendorsListState({
      vendorsList: { page: -3, pageSize: 99 },
    })).toEqual({
      searchKey: '',
      status: '',
      subscriptionStatus: '',
      page: 0,
      pageSize: 10,
    })
  })

  it('reads and validates catalogVendor router state', () => {
    expect(readAdminCatalogVendorState(null)).toBeNull()
    expect(readAdminCatalogVendorState({})).toBeNull()
    expect(readAdminCatalogVendorState({ catalogVendor: 'bad' })).toBeNull()
    expect(readAdminCatalogVendorState({ catalogVendor: { id: 0, name: 'Bad', mobile: null } })).toBeNull()
    expect(readAdminCatalogVendorState({ catalogVendor: { id: -5, name: 'Bad', mobile: null } })).toBeNull()
    expect(readAdminCatalogVendorState({ catalogVendor: { id: 1.5, name: 'Bad', mobile: null } })).toBeNull()
    expect(readAdminCatalogVendorState({ catalogVendor: { id: '9001', name: 'Bad', mobile: null } })).toBeNull()
    expect(readAdminCatalogVendorState({
      catalogVendor: { id: 9001, name: 'Sample Pickle House', mobile: '5550000101' },
    })).toEqual({
      id: 9001,
      name: 'Sample Pickle House',
      mobile: '5550000101',
    })
    expect(readAdminCatalogVendorState({
      catalogVendor: { id: 9002, name: 123, mobile: 999 },
    })).toEqual({
      id: 9002,
      name: '',
      mobile: null,
    })
  })
})
