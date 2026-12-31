// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { catalogService, configureApiClient } from '@/shared/api'
import { starterPlan } from '@/modules/marketing/lib/pricing-plans'
import { MarketingHomePage } from './MarketingHomePage'

function renderHome() {
  return render(
    <MemoryRouter>
      <MarketingHomePage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.stubEnv('VITE_USE_API', 'false')
  configureApiClient({ useApi: false })
  window.localStorage.clear()
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  )
  vi.spyOn(catalogService, 'listLandingStores').mockResolvedValue([])
})

afterEach(() => {
  configureApiClient({ useApi: undefined })
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('MarketingHomePage', () => {
  it('leads with the store and marketplace message and the two homepage CTAs', () => {
    renderHome()

    expect(screen.getByRole('heading', { level: 1, name: /Your Own Online Store/ })).toBeTruthy()
    expect(screen.getByText(/Your Local Marketplace/)).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Start Your Free Store' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Explore Sample Stores' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Start Your Free Store' })[0].getAttribute('href')).toBe(
      '/onboarding',
    )
  })

  it('links the five sample storefronts and keeps pricing at ₹399 with a 14-day trial', () => {
    renderHome()

    for (const path of [
      '/stores/tulasi_industries',
      '/stores/butcher_cloud_kitchen',
      '/stores/mishi_chocos',
      '/stores/swara_enterprises',
      '/stores/snr_vegetable_cuts',
    ]) {
      expect(screen.getAllByRole('link').some((link) => link.getAttribute('href') === path)).toBe(true)
    }

    expect(screen.getAllByText(new RegExp(`₹${starterPlan.price}`)).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/14-day free trial|14 days free to try/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/₹400/)).toBeNull()
    expect(screen.queryByText(/30-day/)).toBeNull()
    expect(screen.getAllByText(/does not guarantee orders or sales/).length).toBeGreaterThan(0)
  })

  it('answers the public FAQ questions used for search and AI discovery', () => {
    renderHome()

    expect(screen.getByText('What is MithraDirect?')).toBeTruthy()
    expect(screen.getByText('How can I create an online store?')).toBeTruthy()
    expect(screen.getByText('How does WhatsApp ordering work?')).toBeTruthy()
    expect(screen.getByText('What is the MithraDirect local marketplace?')).toBeTruthy()
    expect(screen.getByText('Which businesses can use MithraDirect?')).toBeTruthy()
    expect(screen.getByText('Does MithraDirect support recurring subscriptions?')).toBeTruthy()
    expect(screen.getByText('What are the subscription charges?')).toBeTruthy()
    expect(screen.getByText(/does not currently offer a Subscribe button/)).toBeTruthy()
  })
})
