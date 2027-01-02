import { describe, expect, it } from 'vitest'
import { buttonVariants } from './button'
import source from './button.tsx?raw'

describe('Button icon sizes', () => {
  it.each([
    ['default', 'size-4'],
    ['xs', 'size-3'],
    ['sm', 'size-3.5'],
    ['icon-xs', 'size-3'],
  ] as const)('%s sizes unsized icons with a class Tailwind can generate', (size, utility) => {
    const iconClasses = buttonVariants({ size }).split(' ').filter((name) => name.startsWith('[&_svg:not('))

    expect(iconClasses.at(-1)?.endsWith(`:${utility}`)).toBe(true)
    // Tailwind reads the source text, so each runtime class must appear there verbatim.
    for (const name of iconClasses) expect(source).toContain(name)
  })
})
