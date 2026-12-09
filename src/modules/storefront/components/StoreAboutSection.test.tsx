// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StoreAboutSection } from './StoreAboutSection'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('StoreAboutSection', () => {
  it('keeps a line and a half plus More within two lines on small screens', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(80)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(36)

    render(
      <StoreAboutSection
        storeName="SRK Organics"
        description="A long story about the farm, the kitchen, and the people who pack each order by hand."
      />,
    )

    const copy = screen.getByText(/A long story/)
    expect(copy.className).toContain('max-lg:max-h-12')
    expect(copy.className).toContain('lg:line-clamp-3')

    const more = screen.getAllByRole('button', { name: 'More' })[0]
    expect(more.className).toContain('underline')
    fireEvent.click(more)
    const less = screen.getByRole('button', { name: 'Less' })
    expect(less.getAttribute('aria-expanded')).toBe('true')
    expect(less.className).toContain('underline')
    expect(copy.className).not.toContain('max-lg:max-h-12')
  })
})
