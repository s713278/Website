/**
 * The demo administrator's sample vendors, in the vendor list's wire field names. Every
 * business is made up, and every phone number starts with 555, which no Indian mobile does.
 */
export type PlatformVendorWire = {
  vendor_id: number
  business_name: string
  contact_number: string
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED'
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED'
  zip_codes: string[]
}

export const DEMO_PLATFORM_VENDORS: PlatformVendorWire[] = [
  { vendor_id: 9001, business_name: 'Sample Pickle House', contact_number: '5550000101', status: 'ACTIVE', approval_status: 'APPROVED', zip_codes: ['560038'] },
  { vendor_id: 9002, business_name: 'Sample Spice Corner', contact_number: '5550000102', status: 'ACTIVE', approval_status: 'APPROVED', zip_codes: ['560001', '560025'] },
  { vendor_id: 9003, business_name: 'Sample Dairy Farm', contact_number: '5550000103', status: 'ACTIVE', approval_status: 'PENDING', zip_codes: ['560043'] },
  { vendor_id: 9004, business_name: 'Sample Millet Kitchen', contact_number: '5550000104', status: 'INACTIVE', approval_status: 'PENDING', zip_codes: ['560076'] },
  { vendor_id: 9005, business_name: 'Sample Bakery', contact_number: '5550000105', status: 'ACTIVE', approval_status: 'APPROVED', zip_codes: ['560011'] },
  { vendor_id: 9006, business_name: 'Sample Fresh Greens', contact_number: '5550000106', status: 'SUSPENDED', approval_status: 'REJECTED', zip_codes: ['560034'] },
]
