/**
 * Contrast-safe shades of a vendor's own colours, for the storefront preview. A vendor may pick
 * any hex, so text and text-bearing fills are derived from it rather than painted with it.
 */
import { normalizeHex } from '@/shared/lib/theme'
import { contrastRatio } from './onboarding-validation'

const AA_TEXT = 4.5
const DARK_INK = '#111827'
const LIGHT_INK = '#f9fafb'

/** `amount` of `target` blended into `colour`, 0–1. */
export function mixHex(colour: string, target: string, amount: number): string {
  const channel = (hex: string, index: number) => Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16)
  return `#${[0, 1, 2]
    .map((index) => Math.round(channel(colour, index) * (1 - amount) + channel(target, index) * amount).toString(16).padStart(2, '0'))
    .join('')}`
}

/** The colour itself when it reads on `surface`, else the nearest darker or lighter shade that does. */
export function readableOn(colour: string, surface: string): string {
  const base = normalizeHex(colour)
  const ground = normalizeHex(surface, '#ffffff')
  const target = contrastRatio('#000000', ground) >= contrastRatio('#ffffff', ground) ? '#000000' : '#ffffff'
  for (let amount = 0; amount < 1; amount += 0.05) {
    const shade = mixHex(base, target, amount)
    if (contrastRatio(shade, ground) >= AA_TEXT) return shade
  }
  return target
}

/** The vendor's text colour if it reads on every surface it lands on, else a default ink. */
export function previewInk(textColor: string, surfaces: readonly string[]): string {
  const ink = normalizeHex(textColor, DARK_INK)
  const reads = (colour: string) => surfaces.every((surface) => contrastRatio(colour, surface) >= AA_TEXT)
  if (reads(ink)) return ink
  return reads(LIGHT_INK) ? LIGHT_INK : DARK_INK
}
