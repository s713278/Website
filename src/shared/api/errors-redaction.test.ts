import { ApiError, toLoggableApiError } from '@mithra/api-client'
import { describe, expect, it } from 'vitest'

function failure(body: unknown) {
  return new ApiError('failed', 400, body, '/v1/test', 'validation')
}

const SENSITIVE = [
  'authorization', 'Authorization', 'access_token', 'accessToken', 'refresh_token', 'refreshToken', 'token',
  'password', 'otp', 'secret', 'api_key', 'apiKey', 'phone', 'mobile', 'mobile_number', 'mobileNumber',
  'whatsapp', 'whatsapp_number', 'whatsappNumber', 'email', 'upi', 'upi_id', 'upiId', 'upi_account',
  'upiAccount', 'account_number', 'accountNumber', 'bank_account', 'bankAccount', 'ifsc', 'ifsc_code',
  'ifscCode', 'address', 'address1', 'address2', 'pan', 'gst', 'gstin',
  // Spellings the backend contract actually uses.
  'phone_number', 'contact_number', 'customer_mobile', 'communication_email', 'gst_number', 'pan_number',
  'new_mobile_number', 'order_whatsapp_number', 'support_whatsapp_number', 'display_phone_number',
  'razorpay_signature', 'delivery_address', 'business_address',
]

describe('toLoggableApiError', () => {
  it.each(SENSITIVE)('redacts %s at any depth', (key) => {
    const logged = toLoggableApiError(failure({ [key]: 'private', nested: { list: [{ [key]: 'private' }] } }))

    expect(logged.body).toEqual({ [key]: '[Redacted]', nested: { list: [{ [key]: '[Redacted]' }] } })
  })

  it('keeps what a developer needs to read the failure', () => {
    const data = {
      code: 'E1',
      message: 'Nope',
      reason_code: 'LIMIT',
      mobile_verified: false,
      token_type: 'Bearer',
      details: [{ field: 'name', company: 'x' }],
    }
    const logged = toLoggableApiError(failure(data))

    expect(logged).toMatchObject({ status: 400, code: 'LIMIT', message: 'failed' })
    expect(logged.body).toEqual(data)
  })
})
