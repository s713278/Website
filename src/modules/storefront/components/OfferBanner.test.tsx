// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { OfferBanner } from './OfferBanner'

afterEach(() => {
  cleanup()
})

describe('OfferBanner', () => {
  it('shows the uploaded photo and keeps the shop name for screen readers', () => {
    render(
      <OfferBanner
        title="SRK Organics"
        tagline="Farm fresh"
        location="Siddipet, Telangana"
        heroImage="https://cdn.example.com/banner.jpg"
        badges={['Local business']}
        onShopNow={() => {}}
      />,
    )

    expect(screen.getByRole('heading', { name: 'SRK Organics' }).className).toContain('sr-only')
    expect(screen.queryByRole('button', { name: /Shop Now/ })).toBeNull()
    expect(screen.queryByText('Farm fresh')).toBeNull()

    const image = document.querySelector('img')
    expect(image?.getAttribute('src')).toBe('https://cdn.example.com/banner.jpg')
    expect(image?.className).toContain('object-cover')

    const banner = document.getElementById('top')
    expect(banner?.className).toContain('aspect-[16/9]')
    expect(banner?.className).toContain('lg:h-[32rem]')
  })

  it('uses the default background with Welcome text when no banner is uploaded', () => {
    render(<OfferBanner title="Green Bowl Grocers" tagline="Fresh daily" />)

    expect(document.querySelector('img[src*="unsplash"]')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Green Bowl Grocers' }).className).toContain('sr-only')
    expect(screen.getByText('Welcome')).toBeTruthy()
    expect(screen.getByText('Welcome to Our Store')).toBeTruthy()
    expect(screen.getByText('Fresh daily')).toBeTruthy()
    expect(document.getElementById('top')?.className).toContain('store-offer-banner--fallback')
  })
})
