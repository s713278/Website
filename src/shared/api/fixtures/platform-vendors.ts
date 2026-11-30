/**
 * The demo administrator's sample vendors, in the vendor profile's wire field names. Every
 * business is made up, and every phone number starts with 555, which no Indian mobile does.
 */
export type PlatformVendorWire = {
  vendor_id: number
  business_name: string
  contact_number: string
  vendor_status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED'
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED'
}

export const DEMO_PLATFORM_VENDORS: PlatformVendorWire[] = [
  { vendor_id: 9001, business_name: 'Sample Pickle House', contact_number: '5550000101', vendor_status: 'ACTIVE', approval_status: 'APPROVED' },
  { vendor_id: 9002, business_name: 'Sample Spice Corner', contact_number: '5550000102', vendor_status: 'ACTIVE', approval_status: 'APPROVED' },
  { vendor_id: 9003, business_name: 'Sample Dairy Farm', contact_number: '5550000103', vendor_status: 'ACTIVE', approval_status: 'PENDING' },
  { vendor_id: 9004, business_name: 'Sample Millet Kitchen', contact_number: '5550000104', vendor_status: 'INACTIVE', approval_status: 'PENDING' },
  { vendor_id: 9005, business_name: 'Sample Bakery', contact_number: '5550000105', vendor_status: 'ACTIVE', approval_status: 'APPROVED' },
  { vendor_id: 9006, business_name: 'Sample Fresh Greens', contact_number: '5550000106', vendor_status: 'SUSPENDED', approval_status: 'REJECTED' },
]
