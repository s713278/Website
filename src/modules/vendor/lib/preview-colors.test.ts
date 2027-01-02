import { describe, expect, it } from 'vitest'
import { contrastRatio } from './onboarding-validation'
import { previewInk, readableOn } from './preview-colors'

describe('readableOn', () => {
  it('keeps a colour that already reads on the surface', () => {
    expect(readableOn('#166534', '#ffffff')).toBe('#166534')
  })

  it.each([
    ['#10b981', '#ffffff'],
    ['#65a30d', '#f0fdf4'],
    ['#fde047', '#ffffff'],
    ['#ffffff', '#ffffff'],
    ['#166534', '#1f2937'],
    ['#000000', '#111827'],
  ])('brings %s to AA contrast on %s', (colour, surface) => {
    expect(contrastRatio(readableOn(colour, surface), surface)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('previewInk', () => {
  it('keeps the vendor ink when it reads on every surface', () => {
    expect(previewInk('#1f2937', ['#f0fdf4', '#ffffff'])).toBe('#1f2937')
  })

  it('replaces an ink that would vanish on a dark canvas', () => {
    expect(previewInk('#111827', ['#0f172a', '#1f2937'])).toBe('#f9fafb')
  })
})
