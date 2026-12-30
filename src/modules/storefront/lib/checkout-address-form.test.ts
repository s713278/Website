import { describe, expect, it } from 'vitest'
import {
  checkoutAddressError,
  checkoutAddressFormFromPin,
  customerNameFromProfile,
  formatCheckoutAddress,
  isCheckoutAddressComplete,
} from './checkout-address-form'

describe('checkoutAddressFormFromPin', () => {
  it('pre-fills name and contact, and splits a map pin into street, city, state, and ZIP', () => {
    expect(
      checkoutAddressFormFromPin({
        userName: 'Aneri',
        userPhone: '919876543210',
        location: 'Road No 27F, Miyapur, Hyderabad, Telangana 500049, India',
        city: 'Hyderabad',
        zipCode: '500049',
      }),
    ).toMatchObject({
      name: 'Aneri',
      contactNumber: '9876543210',
      address1: 'Road No 27F, Miyapur',
      address2: '',
      city: 'Hyderabad',
      state: 'Telangana',
      zipCode: '500049',
    })
  })

  it('keeps a saved street instead of copying the whole pin into address 1', () => {
    expect(
      checkoutAddressFormFromPin({
        userName: 'User',
        recipientName: 'Aneri Shah',
        contactNumber: '9876543210',
        location: 'saved line',
        address1: 'Road No 27F',
        address2: 'Miyapur',
        city: 'Hyderabad',
        district: 'Ranga Reddy',
        state: 'Telangana',
        zipCode: '500049',
      }).address1,
    ).toBe('Road No 27F, Miyapur')
  })

  it('splits a full address line into street, city, state, and ZIP when structured fields are missing', () => {
    expect(
      checkoutAddressFormFromPin({
        userName: 'Swamy Kunta',
        userPhone: '9912149049',
        location: 'Flat 302, Green Residency, Gachibowli, Hyderabad 500032',
      }),
    ).toMatchObject({
      name: 'Swamy Kunta',
      contactNumber: '9912149049',
      address1: 'Flat 302, Green Residency',
      city: 'Gachibowli',
      state: 'Hyderabad',
      zipCode: '500032',
    })
  })
})

describe('checkoutAddressFormFromPin with a landmark in the pin label', () => {
  it('keeps the landmark in the street and takes the city from the place segment', () => {
    expect(
      checkoutAddressFormFromPin({
        location: 'Hyderabad, State Bank of India, Telangana 500081, India',
      }),
    ).toMatchObject({
      address1: 'State Bank of India',
      city: 'Hyderabad',
      district: '',
      state: 'Telangana',
      zipCode: '500081',
    })
  })

  it('leaves the city blank when the only segment before the state is a landmark', () => {
    expect(
      checkoutAddressFormFromPin({ location: 'Apollo Hospital, Telangana 500081, India' }).city,
    ).toBe('')
  })

  it('still reads a town whose name contains "Station" as the city', () => {
    expect(
      checkoutAddressFormFromPin({
        location: 'Main Road, Station Ghanpur, Telangana 506143, India',
      }),
    ).toMatchObject({ address1: 'Main Road', city: 'Station Ghanpur' })
  })
})

describe('customerNameFromProfile', () => {
  it('reads the profile name and ignores the placeholder', () => {
    expect(customerNameFromProfile({ data: { name: 'Riddhi' } })).toBe('Riddhi')
    expect(customerNameFromProfile({ data: { name: 'User' } })).toBe('')
  })
})

describe('checkoutAddressError', () => {
  const complete = {
    name: 'Aneri',
    contactNumber: '9876543210',
    address1: 'Road No 27F',
    address2: '',
    city: 'Hyderabad',
    district: 'Ranga Reddy',
    state: 'Telangana',
    zipCode: '500049',
  }

  it('accepts a complete address including district', () => {
    expect(checkoutAddressError(complete)).toBe('')
    expect(isCheckoutAddressComplete(complete)).toBe(true)
  })

  it('blocks save when district is empty', () => {
    expect(checkoutAddressError({ ...complete, district: '' })).toMatch(/district/i)
    expect(isCheckoutAddressComplete({ ...complete, district: '' })).toBe(false)
  })

  it('asks for a 10-digit phone number', () => {
    expect(checkoutAddressError({ ...complete, contactNumber: '98765' })).toMatch(/10-digit/)
  })

  it('requires a map pin only when mapEnabled is on', () => {
    expect(checkoutAddressError(complete, { mapEnabled: false, mapPinned: false })).toBe('')
    expect(
      checkoutAddressError(complete, { mapEnabled: true, mapPinned: false }),
    ).toMatch(/Google Map/i)
    expect(checkoutAddressError(complete, { mapEnabled: true, mapPinned: true })).toBe('')
  })
})

describe('formatCheckoutAddress', () => {
  it('joins street, locality, city, district, state, and ZIP', () => {
    expect(
      formatCheckoutAddress({
        name: 'Aneri',
        contactNumber: '9876543210',
        address1: 'Road No 27F',
        address2: 'Miyapur',
        city: 'Hyderabad',
        district: 'Ranga Reddy',
        state: 'Telangana',
        zipCode: '500049',
      }),
    ).toBe('Road No 27F, Miyapur, Hyderabad, Ranga Reddy, Telangana 500049')
  })
})
