import { describe, expect, it } from 'vitest'
import {
  MAX_STORE_BANNER_BYTES,
  MAX_STORE_LOGO_BYTES,
  STORE_IMAGE_ACCEPT,
  storeImageSelectionError,
} from './store-image'

describe('storeImageSelectionError', () => {
  it('exposes the supported image MIME list', () => {
    expect(STORE_IMAGE_ACCEPT).toBe('image/jpeg,image/png,image/webp,image/gif')
  })

  it.each(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])('accepts %s for logo and banner', (type) => {
    expect(storeImageSelectionError('logo', { type, size: 1024 })).toBeNull()
    expect(storeImageSelectionError('banner', { type, size: 1024 })).toBeNull()
  })

  it.each(['image/svg+xml', 'image/heic', 'application/pdf', 'text/plain', ''])('rejects unsupported type %j before upload', (type) => {
    expect(storeImageSelectionError('logo', { type, size: 1024 })).toMatch('JPEG, PNG, WebP or GIF')
    expect(storeImageSelectionError('banner', { type, size: 1024 })).toMatch('JPEG, PNG, WebP or GIF')
  })

  it('enforces a 1 MB maximum for store logo', () => {
    expect(MAX_STORE_LOGO_BYTES).toBe(1024 * 1024)
    expect(storeImageSelectionError('logo', { type: 'image/png', size: MAX_STORE_LOGO_BYTES })).toBeNull()
    expect(storeImageSelectionError('logo', { type: 'image/png', size: MAX_STORE_LOGO_BYTES + 1 })).toMatch('1 MB or smaller')
  })

  it('enforces a 5 MB maximum for home banner', () => {
    expect(MAX_STORE_BANNER_BYTES).toBe(5 * 1024 * 1024)
    expect(storeImageSelectionError('banner', { type: 'image/webp', size: 2 * 1024 * 1024 })).toBeNull()
    expect(storeImageSelectionError('banner', { type: 'image/webp', size: MAX_STORE_BANNER_BYTES })).toBeNull()
    expect(storeImageSelectionError('banner', { type: 'image/webp', size: MAX_STORE_BANNER_BYTES + 1 })).toMatch('5 MB or smaller')
  })
})
