// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { StoreAvailabilityPanel } from './StoreAvailabilityPanel'
import {
  storefrontAvailability,
  storefrontDemoStorePath,
} from '@/modules/storefront/lib/storefront-availability'

afterEach(() => cleanup())

describe('StoreAvailabilityPanel', () => {
  it('shows inactive copy and the demo store CTA without retry', () => {
    render(
      <MemoryRouter>
        <StoreAvailabilityPanel
          availability={storefrontAvailability(
            'inactive',
            'This store is not accepting orders today. Please check back later. We look forward to serving you again!',
          )}
        />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Store not taking orders today' })).toBeTruthy()
    expect(screen.getByText(/not accepting orders today/i)).toBeTruthy()
    expect(screen.queryByText(/No data found/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /Try again/i })).toBeNull()
    expect(screen.getByRole('link', { name: 'Explore Demo Store' }).getAttribute('href')).toBe(
      storefrontDemoStorePath(),
    )
  })

  it('shows pending copy and offers Try again only for load failures', () => {
    render(
      <MemoryRouter>
        <StoreAvailabilityPanel availability={storefrontAvailability('pending')} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Coming soon' })).toBeTruthy()
    expect(screen.getByText(/currently awaiting approval/i)).toBeTruthy()

    cleanup()
    const onRetry = vi.fn()
    render(
      <MemoryRouter>
        <StoreAvailabilityPanel availability={storefrontAvailability('load_failed')} onRetry={onRetry} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: /Try again/i })).toBeTruthy()
  })
})
