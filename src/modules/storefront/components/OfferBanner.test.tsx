// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { OfferBanner } from './OfferBanner'

afterEach(() => {
  cleanup()
})

describe('OfferBanner', () => {
  it('keeps the photo clear and the shop name for screen readers', () => {
    render(
      <OfferBanner
        title="SRK Organics"
        tagline="Farm fresh"
        location="Siddipet, Telangana"
        badges={['Local business']}
        onShopNow={() => {}}
      />,
    )

    expect(screen.getByRole('heading', { name: 'SRK Organics' }).className).toContain('sr-only')
    expect(screen.queryByRole('button', { name: /Shop Now/ })).toBeNull()
    expect(screen.queryByText('Farm fresh')).toBeNull()
    expect(screen.queryByText('Local business')).toBeNull()
    expect(screen.queryByText('Siddipet, Telangana')).toBeNull()

    const image = document.querySelector('img')
    expect(image?.getAttribute('src')).toBeTruthy()
    expect(image?.className).toContain('object-cover')
    expect(image?.className).toContain('object-top')
    expect(image?.className).not.toContain('object-contain')

    const banner = document.getElementById('top')
    expect(banner?.className).toContain('aspect-[16/9]')
    expect(banner?.className).toContain('lg:aspect-auto')
    expect(banner?.className).toContain('lg:h-[32rem]')
  })
})
