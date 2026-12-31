/** Admin vendor-profile form: validation and the POST /v1/vendors/ body. */

export const VENDOR_FULFILLMENT_OPTIONS = [
  { value: 'HOME_DELIVERY', label: 'Home delivery' },
  { value: 'STORE_PICKUP', label: 'Store pickup' },
  { value: 'BOTH', label: 'Home delivery and store pickup' },
] as const

export const VENDOR_REFERRAL_SOURCES = [
  { value: 'FIELD_SALES', label: 'Field sales' },
  { value: 'REFERRAL', label: 'Referral' },
  { value: 'WALK_IN', label: 'Walk-in' },
] as const

export type VendorFulfillmentType = (typeof VENDOR_FULFILLMENT_OPTIONS)[number]['value']

export type VendorCreateFields = {
  businessName: string
  description: string
  businessType: string
  ownerName: string
  contactPerson: string
  contactNumber: string
  email: string
  address1: string
  city: string
  district: string
  state: string
  zipCode: string
  country: string
  referredSource: string
  referredBy: string
  fulfillmentType: string
}

export type VendorCreateField = keyof VendorCreateFields

export const EMPTY_VENDOR_CREATE: VendorCreateFields = {
  businessName: '',
  description: '',
  businessType: '',
  ownerName: '',
  contactPerson: '',
  contactNumber: '',
  email: '',
  address1: '',
  city: '',
  district: '',
  state: '',
  zipCode: '',
  country: '',
  referredSource: '',
  referredBy: '',
  fulfillmentType: '',
}

const MOBILE_PATTERN = /^[6-9]\d{9}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PIN_PATTERN = /^\d{6}$/
const REFERRER_PATTERN = /^\d+$/

export type VendorProfileBody = {
  business_name: string
  business_type: string
  owner_name: string
  contact_person: string
  contact_number: string
  fulfillment_type: VendorFulfillmentType
  description?: string
  communication_email?: string
  business_address?: Record<string, string>
  referred_source?: string
  referred_by?: number
}

function trimmed(value: string): string {
  return value.trim()
}

/** Field errors for the create form. Empty when the form can be submitted. */
export function validateVendorCreate(fields: VendorCreateFields): Partial<Record<VendorCreateField, string>> {
  const errors: Partial<Record<VendorCreateField, string>> = {}
  if (!trimmed(fields.businessName)) errors.businessName = 'Business name is required.'
  if (!trimmed(fields.businessType)) errors.businessType = 'Business type is required.'
  if (!trimmed(fields.ownerName)) errors.ownerName = 'Owner name is required.'
  if (!trimmed(fields.contactPerson)) errors.contactPerson = 'Contact person is required.'
  const phone = trimmed(fields.contactNumber)
  if (!phone) errors.contactNumber = 'Contact number is required.'
  else if (!MOBILE_PATTERN.test(phone)) {
    errors.contactNumber = 'Enter a 10-digit mobile number starting with 6, 7, 8, or 9.'
  }
  const email = trimmed(fields.email)
  if (email && !EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email.'
  const zip = trimmed(fields.zipCode)
  if (zip && !PIN_PATTERN.test(zip)) errors.zipCode = 'Enter a 6-digit PIN code.'
  const referredBy = trimmed(fields.referredBy)
  if (referredBy && !REFERRER_PATTERN.test(referredBy)) errors.referredBy = 'Enter the referrer id as a number.'
  if (!VENDOR_FULFILLMENT_OPTIONS.some((option) => option.value === fields.fulfillmentType)) {
    errors.fulfillmentType = 'Fulfilment is required.'
  }
  return errors
}

function addressBody(fields: VendorCreateFields): Record<string, string> | undefined {
  const address: Record<string, string> = {}
  const entries: Array<[string, string]> = [
    ['address1', fields.address1],
    ['city', fields.city],
    ['district', fields.district],
    ['state', fields.state],
    ['zipCode', fields.zipCode],
    ['country', fields.country],
  ]
  for (const [key, value] of entries) {
    const next = trimmed(value)
    if (next) address[key] = next
  }
  return Object.keys(address).length ? address : undefined
}

/** The create body. Call only after `validateVendorCreate` returns no errors. */
export function vendorCreateBody(fields: VendorCreateFields): VendorProfileBody {
  const body: VendorProfileBody = {
    business_name: trimmed(fields.businessName),
    business_type: trimmed(fields.businessType),
    owner_name: trimmed(fields.ownerName),
    contact_person: trimmed(fields.contactPerson),
    contact_number: trimmed(fields.contactNumber),
    fulfillment_type: fields.fulfillmentType as VendorFulfillmentType,
  }
  const description = trimmed(fields.description)
  if (description) body.description = description
  const email = trimmed(fields.email)
  if (email) body.communication_email = email
  const address = addressBody(fields)
  if (address) body.business_address = address
  const source = trimmed(fields.referredSource)
  if (source) body.referred_source = source
  const referredBy = trimmed(fields.referredBy)
  if (referredBy) body.referred_by = Number(referredBy)
  return body
}

export type CreatedVendorProfile = {
  id: number
  message: string
}

export type CatalogVendorHandoff = {
  id: string
  mobile: string
}

/** Vendor id and mobile passed from a created profile to Import catalog. */
export function readCatalogVendorHandoff(state: unknown): CatalogVendorHandoff | null {
  if (!state || typeof state !== 'object' || !('catalogVendor' in state)) return null
  const raw = (state as { catalogVendor?: unknown }).catalogVendor
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const id = typeof record.id === 'number' && Number.isSafeInteger(record.id) && record.id > 0
    ? String(record.id)
    : typeof record.id === 'string' ? record.id.trim() : ''
  const mobile = typeof record.mobile === 'string' ? record.mobile.trim() : ''
  if (!id && !mobile) return null
  return { id, mobile }
}
