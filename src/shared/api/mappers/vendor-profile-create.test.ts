import { describe, expect, it } from 'vitest'
import {
  VENDOR_DUPLICATE_MOBILE_MESSAGE,
  mapCreatedVendorProfile,
  vendorCreateFailureDisplay,
  vendorCreateFailureLines,
} from './vendor-profile-create'

describe('vendor profile create mapping', () => {
  it('reads id and message from the usual envelope and the documented success example', () => {
    expect(mapCreatedVendorProfile({
      success: true,
      status: 201,
      data: { id: 647, message: 'Vendor profile created successfully.' },
    })).toEqual({ id: 647, message: 'Vendor profile created successfully.' })

    expect(mapCreatedVendorProfile({
      status: true,
      statusCode: 201,
      data: { id: '12', message: 'Vendor profile created successfully.' },
    })).toEqual({ id: 12, message: 'Vendor profile created successfully.' })
  })

  it('rejects a create response with no usable id', () => {
    expect(() => mapCreatedVendorProfile({ success: true, data: { message: 'Vendor profile created successfully.' } }))
      .toThrow(/did not include its id/)
  })

  it('keeps both duplicate-profile lines from the 400 envelope', () => {
    expect(vendorCreateFailureLines({
      failure_reason: 'Vendor profile already existed for this mobile #9912149001 with profile ID #647',
      user_message: 'Please check the input request and try again.',
    })).toEqual({
      reason: 'Vendor profile already existed for this mobile #9912149001 with profile ID #647',
      message: 'Please check the input request and try again.',
    })
  })

  it('turns a duplicate mobile, including a raw 417 constraint error, into the registered-number message', () => {
    expect(vendorCreateFailureDisplay({
      failure_reason: 'Vendor profile already existed for this mobile #9912149001 with profile ID #647',
      user_message: 'Please check the input request and try again.',
    })).toEqual({
      reason: '',
      message: VENDOR_DUPLICATE_MOBILE_MESSAGE,
      contactNumber: VENDOR_DUPLICATE_MOBILE_MESSAGE,
    })

    expect(vendorCreateFailureDisplay({
      success: false,
      status: '417',
      failure_reason: 'ERROR: duplicate key value violates unique constraint "uk_mobile_number" Detail: Key (mobile)=(9876543210) already exists.',
      user_message: 'Unable to save vendor profile.',
    })).toEqual({
      reason: '',
      message: VENDOR_DUPLICATE_MOBILE_MESSAGE,
      contactNumber: VENDOR_DUPLICATE_MOBILE_MESSAGE,
    })
  })

  it('hides an internal failure reason and keeps the user message', () => {
    expect(vendorCreateFailureDisplay({
      failure_reason: 'insert into tb_customer failed',
      user_message: 'Unable to save vendor profile.',
    })).toEqual({
      reason: '',
      message: 'Unable to save vendor profile.',
    })
  })
})
