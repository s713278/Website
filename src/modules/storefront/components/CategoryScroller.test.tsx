// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CategoryScroller } from './CategoryScroller'
import type { StoreCategory } from '@/modules/storefront/types'

const categories: StoreCategory[] = [
  { label: 'Pickles' },
  { label: 'Spice Powders' },
  { label: 'Snacks' },
]

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function renderScroller() {
  render(
    <CategoryScroller
      categories={categories}
      activeFilter="all"
      showAllOption
      onSelect={() => {}}
      onViewAll={() => {}}
    />,
  )
}

describe('CategoryScroller', () => {
  it('hides View all when the category row fits', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(320)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360)

    renderScroller()

    expect(screen.queryByRole('button', { name: 'View all' })).toBeNull()
  })

  it('shows View all when the category row scrolls sideways', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(720)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320)

    renderScroller()

    expect(screen.getByRole('button', { name: 'View all' })).toBeTruthy()
  })
})
