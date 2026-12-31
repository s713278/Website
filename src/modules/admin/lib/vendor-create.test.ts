import { describe, expect, it } from 'vitest'
import {
  EMPTY_VENDOR_CREATE,
  readCatalogVendorHandoff,
  validateVendorCreate,
  vendorCreateBody,
} from './vendor-create'

const VALID = {
  ...EMPTY_VENDOR_CREATE,
  businessName: 'SVADA Traditional Foods',
  businessType: 'Traditional Foods',
  ownerName: 'Lakshmi Devi',
  contactPerson: 'Lakshmi Devi',
  contactNumber: '9912149001',
  fulfillmentType: 'HOME_DELIVERY',
}

describe('vendor create form', () => {
  it('names each missing required field and rejects a short or non-mobile number', () => {
    expect(validateVendorCreate(EMPTY_VENDOR_CREATE)).toMatchObject({
      businessName: 'Business name is required.',
      businessType: 'Business type is required.',
      ownerName: 'Owner name is required.',
      contactPerson: 'Contact person is required.',
      contactNumber: 'Contact number is required.',
      fulfillmentType: 'Fulfilment is required.',
    })
    expect(validateVendorCreate({ ...VALID, contactNumber: '12345' }).contactNumber).toBe(
      'Enter a 10-digit mobile number starting with 6, 7, 8, or 9.',
    )
    expect(validateVendorCreate({ ...VALID, contactNumber: '5912149001' }).contactNumber).toBe(
      'Enter a 10-digit mobile number starting with 6, 7, 8, or 9.',
    )
    expect(validateVendorCreate(VALID)).toEqual({})
  })

  it('sends the create body and leaves optional blanks out', () => {
    expect(vendorCreateBody({
      ...VALID,
      description: ' Homemade pickles and podi ',
      email: 'lakshmi@example.com',
      address1: 'H.No 1-23, Main Road',
      city: 'Mirdoddi',
      district: 'Siddipet',
      state: 'Telangana',
      zipCode: '502108',
      country: 'India',
      referredSource: 'FIELD_SALES',
      referredBy: '1001',
    })).toEqual({
      business_name: 'SVADA Traditional Foods',
      business_type: 'Traditional Foods',
      owner_name: 'Lakshmi Devi',
      contact_person: 'Lakshmi Devi',
      contact_number: '9912149001',
      fulfillment_type: 'HOME_DELIVERY',
      description: 'Homemade pickles and podi',
      communication_email: 'lakshmi@example.com',
      business_address: {
        address1: 'H.No 1-23, Main Road',
        city: 'Mirdoddi',
        district: 'Siddipet',
        state: 'Telangana',
        zipCode: '502108',
        country: 'India',
      },
      referred_source: 'FIELD_SALES',
      referred_by: 1001,
    })
    expect(vendorCreateBody(VALID)).toEqual({
      business_name: 'SVADA Traditional Foods',
      business_type: 'Traditional Foods',
      owner_name: 'Lakshmi Devi',
      contact_person: 'Lakshmi Devi',
      contact_number: '9912149001',
      fulfillment_type: 'HOME_DELIVERY',
    })
  })

  it('reads a catalog handoff and ignores an empty one', () => {
    expect(readCatalogVendorHandoff({ catalogVendor: { id: 647, mobile: '9912149001' } })).toEqual({
      id: '647',
      mobile: '9912149001',
    })
    expect(readCatalogVendorHandoff({ catalogVendor: { id: '', mobile: '' } })).toBeNull()
    expect(readCatalogVendorHandoff(null)).toBeNull()
  })
})
