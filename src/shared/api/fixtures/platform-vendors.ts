/**
 * The demo administrator's sample vendors, in the vendor list's wire field names. Every
 * business and owner is made up, and every phone number starts with 555, which no Indian mobile does.
 */
export type PlatformVendorWire = {
  vendor_id: number
  business_name: string
  owner_name: string
  business_type: string
  contact_number: string
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED'
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED'
  subscription_status: 'ACTIVE' | 'TRIAL_ACTIVE' | 'TRIAL_EXPIRED' | 'EXPIRED' | 'HALTED' | 'CANCELLED' | null
  create_date: string
  zip_codes: string[]
}

export const DEMO_PLATFORM_VENDORS: PlatformVendorWire[] = [
  {
    vendor_id: 9001,
    business_name: 'Sample Pickle House',
    owner_name: 'Meera Nair',
    business_type: 'Traditional Foods',
    contact_number: '5550000101',
    status: 'ACTIVE',
    approval_status: 'APPROVED',
    subscription_status: 'ACTIVE',
    create_date: '05-01-2026',
    zip_codes: ['560038'],
  },
  {
    vendor_id: 9002,
    business_name: 'Sample Spice Corner',
    owner_name: 'Arjun Rao',
    business_type: 'Grocery',
    contact_number: '5550000102',
    status: 'ACTIVE',
    approval_status: 'APPROVED',
    subscription_status: 'TRIAL_ACTIVE',
    create_date: '14-01-2026',
    zip_codes: ['560001', '560025'],
  },
  {
    vendor_id: 9003,
    business_name: 'Sample Dairy Farm',
    owner_name: 'Lakshmi Devi',
    business_type: 'Dairy',
    contact_number: '5550000103',
    status: 'ACTIVE',
    approval_status: 'PENDING',
    subscription_status: 'TRIAL_ACTIVE',
    create_date: '29-01-2026',
    zip_codes: ['560043'],
  },
  {
    vendor_id: 9004,
    business_name: 'Sample Millet Kitchen',
    owner_name: 'Karthik Shetty',
    business_type: 'Traditional Foods',
    contact_number: '5550000104',
    status: 'INACTIVE',
    approval_status: 'PENDING',
    subscription_status: null,
    create_date: '04-02-2026',
    zip_codes: ['560076'],
  },
  {
    vendor_id: 9005,
    business_name: 'Sample Bakery',
    owner_name: 'Farhan Ali',
    business_type: 'Bakery',
    contact_number: '5550000105',
    status: 'ACTIVE',
    approval_status: 'APPROVED',
    subscription_status: 'ACTIVE',
    create_date: '18-02-2026',
    zip_codes: ['560011'],
  },
  {
    vendor_id: 9006,
    business_name: 'Sample Fresh Greens',
    owner_name: 'Sneha Menon',
    business_type: 'Produce',
    contact_number: '5550000106',
    status: 'SUSPENDED',
    approval_status: 'REJECTED',
    subscription_status: 'HALTED',
    create_date: '03-03-2026',
    zip_codes: ['560034'],
  },
  {
    vendor_id: 9007,
    business_name: 'Sample Cold Press Oils',
    owner_name: 'Vikram Joshi',
    business_type: 'Staples',
    contact_number: '5550000107',
    status: 'ACTIVE',
    approval_status: 'APPROVED',
    subscription_status: 'EXPIRED',
    create_date: '19-03-2026',
    zip_codes: ['560017'],
  },
  {
    vendor_id: 9008,
    business_name: 'Sample Filter Coffee',
    owner_name: 'Ananya Iyer',
    business_type: 'Beverages',
    contact_number: '5550000108',
    status: 'ACTIVE',
    approval_status: 'REJECTED',
    subscription_status: 'CANCELLED',
    create_date: '02-04-2026',
    zip_codes: ['560004'],
  },
  {
    vendor_id: 9009,
    business_name: 'Sample Corner Kirana',
    owner_name: 'Suresh Hegde',
    business_type: 'Grocery',
    contact_number: '5550000109',
    status: 'ACTIVE',
    approval_status: 'APPROVED',
    subscription_status: 'ACTIVE',
    create_date: '15-04-2026',
    zip_codes: ['560066'],
  },
  {
    vendor_id: 9010,
    business_name: 'Sample Flower Stall',
    owner_name: 'Priya Kulkarni',
    business_type: 'Pooja & Flowers',
    contact_number: '5550000110',
    status: 'INACTIVE',
    approval_status: 'PENDING',
    subscription_status: 'TRIAL_ACTIVE',
    create_date: '27-04-2026',
    zip_codes: ['560078'],
  },
  {
    vendor_id: 9011,
    business_name: 'Sample Flour Mill',
    owner_name: 'Ramesh Verma',
    business_type: 'Staples',
    contact_number: '5550000111',
    status: 'ACTIVE',
    approval_status: 'PENDING',
    subscription_status: 'TRIAL_EXPIRED',
    create_date: '11-05-2026',
    zip_codes: ['560040'],
  },
  {
    vendor_id: 9012,
    business_name: 'Sample Evening Snacks',
    owner_name: 'Divya Bhat',
    business_type: 'Bakery',
    contact_number: '5550000112',
    status: 'SUSPENDED',
    approval_status: 'APPROVED',
    subscription_status: 'EXPIRED',
    create_date: '24-05-2026',
    zip_codes: ['560095'],
  },
]

const INITIAL_VENDORS = structuredClone(DEMO_PLATFORM_VENDORS)

/** Puts the sample vendors back as they started, undoing demo edits. */
export function resetDemoPlatformVendors(): void {
  DEMO_PLATFORM_VENDORS.splice(0, DEMO_PLATFORM_VENDORS.length, ...structuredClone(INITIAL_VENDORS))
}

/** The sample vendor with this id, or `null`. Only its exact numeric id matches. */
export function findDemoPlatformVendor(vendorId: string | number): PlatformVendorWire | null {
  const id = String(vendorId).trim()
  return DEMO_PLATFORM_VENDORS.find((vendor) => String(vendor.vendor_id) === id) ?? null
}
