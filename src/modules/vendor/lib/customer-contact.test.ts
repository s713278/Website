import { describe, expect, it } from 'vitest'
import {
  callLink,
  formatMobile,
  shortCustomerName,
  toDialableNumber,
  whatsAppLink,
} from './customer-contact'

describe('toDialableNumber', () => {
  it('prefixes the default country code onto a 10-digit local number', () => {
    expect(toDialableNumber('5550000101')).toBe('915550000101')
    expect(toDialableNumber('55500 00101')).toBe('915550000101')
  })

  it('keeps an explicit country code when more than 10 digits are supplied', () => {
    expect(toDialableNumber('+91 55500 00101')).toBe('915550000101')
    expect(toDialableNumber('915550000101')).toBe('915550000101')
    expect(toDialableNumber('+1 (555) 000-0101')).toBe('15550000101')
  })

  it('returns null when the number is missing or shorter than 10 digits', () => {
    expect(toDialableNumber(null)).toBeNull()
    expect(toDialableNumber('')).toBeNull()
    expect(toDialableNumber('55500')).toBeNull()
    expect(toDialableNumber('no-digits')).toBeNull()
  })
})

describe('callLink and whatsAppLink', () => {
  it('builds a tel: link with + and country code', () => {
    expect(callLink('5550000101')).toBe('tel:+915550000101')
    expect(callLink('+91 55500 00101')).toBe('tel:+915550000101')
    expect(callLink('12345')).toBeNull()
    expect(callLink(null)).toBeNull()
  })

  it('builds a bare wa.me link without prefilled text', () => {
    expect(whatsAppLink('5550000101')).toBe('https://wa.me/915550000101')
    expect(whatsAppLink('+91 55500 00101')).toBe('https://wa.me/915550000101')
    expect(whatsAppLink('5550000101')).not.toContain('?')
    expect(whatsAppLink('12345')).toBeNull()
    expect(whatsAppLink(null)).toBeNull()
  })
})

describe('formatMobile', () => {
  it('formats a 10-digit number as two 5-digit groups and preserves international numbers', () => {
    expect(formatMobile('5550000101')).toBe('55500 00101')
    expect(formatMobile('55500-00101')).toBe('55500 00101')
    expect(formatMobile('+91 55500 00101')).toBe('+91 55500 00101')
    expect(formatMobile(null)).toBeNull()
    expect(formatMobile('')).toBeNull()
  })
})

describe('shortCustomerName', () => {
  it('keeps the first name and the initial of the last', () => {
    expect(shortCustomerName('hemesh thakur')).toBe('Hemesh T.')
    // The last word, not the second: a middle name does not stand in for the surname.
    expect(shortCustomerName('Mohammed Abdul Rahman')).toBe('Mohammed R.')
  })

  it('leaves a one-word name whole', () => {
    expect(shortCustomerName('Ravi')).toBe('Ravi')
  })

  it('keeps the rest of the first word as sent', () => {
    expect(shortCustomerName('McKenzie  smith ')).toBe('McKenzie S.')
  })

  it('gives nothing for a blank or missing name, so the number takes its place', () => {
    expect(shortCustomerName('  ')).toBeNull()
    expect(shortCustomerName('')).toBeNull()
    expect(shortCustomerName(null)).toBeNull()
  })
})
