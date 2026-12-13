// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  ManagedShellNoticeContext,
  VendorAccountContext,
  type VendorAccount,
} from '@/modules/vendor/hooks/use-vendor-account'
import { createEmptyOnboardingDraft } from '@/modules/vendor/data/onboarding-defaults'
import { useOnboardingStore } from '@/modules/vendor/store/onboarding-store'
import type { StoreState } from '@/modules/vendor/types/dashboard'
import { VendorStorefrontPage } from './VendorStorefrontPage'

const qr = vi.hoisted(() => ({
  toDataURL: vi.fn(async () => 'data:image/png;base64,iVBORw0KGgo='),
}))
vi.mock('qrcode', () => ({ default: qr }))

function accountFor(overrides: {
  vendorId?: string
  mode?: 'vendor' | 'managed'
  storeState?: StoreState
  businessName?: string | null
  storeIdentifier?: string | null
} = {}): VendorAccount {
  const vendorId = overrides.vendorId ?? 'vendor-1'
  const mode = overrides.mode ?? 'vendor'
  const storeState = overrides.storeState ?? 'OPEN'
  const businessName = overrides.businessName === undefined ? 'Sample Store' : overrides.businessName
  const storeIdentifier = overrides.storeIdentifier === undefined ? 'sample-store-1' : overrides.storeIdentifier

  return {
    vendorId,
    mode,
    basePath: mode === 'managed' ? `/admin/stores/${vendorId}` : '/vendor',
    storeState,
    context: {
      vendorId,
      businessName,
      storeIdentifier,
      vendorStatus: storeState === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
      approvalStatus:
        storeState === 'OPEN'
          ? 'APPROVED'
          : storeState === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING',
      membershipRole: 'OWNER',
      onboarding: {
        status: storeState === 'SETTING_UP' ? 'IN_PROGRESS' : 'COMPLETED',
        description: null,
        nextStep: storeState === 'SETTING_UP' ? 5 : 11,
      },
      subscription: {
        tier: 'FREE',
        planName: 'Free',
        status: 'ACTIVE',
        currency: 'INR',
        monthlyPrice: 0,
        yearlyPrice: 0,
        trialEndsAt: null,
        trialDays: 0,
        limits: { maxCategories: 3, maxProducts: 10, maxSkus: 25, maxImages: 10 },
        usage: { categories: 1, products: 1, skus: 1, images: 0 },
      },
      eligibleFeatures: ['DASHBOARD'],
    },
    plan: {
      code: 'FREE',
      name: 'Free',
      status: 'ACTIVE',
      currency: 'INR',
      monthlyPrice: 0,
      yearlyPrice: 0,
      trialEndsAt: null,
      trialDays: 0,
      limits: { categories: 3, products: 10, skus: 25, images: 10 },
      usage: { categories: 1, products: 1, skus: 1, images: 0 },
    },
    contextStale: false,
    reload: () => {},
    refreshContext: async () => {
      throw new Error('Context refresh is outside this test.')
    },
  }
}

function renderStorefront(
  account: VendorAccount,
  { shellShowsNotice = false }: { shellShowsNotice?: boolean } = {},
) {
  return render(
    <MemoryRouter>
      <ManagedShellNoticeContext.Provider value={shellShowsNotice}>
        <VendorAccountContext.Provider value={account}>
          <VendorStorefrontPage />
        </VendorAccountContext.Provider>
      </ManagedShellNoticeContext.Provider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  qr.toDataURL.mockResolvedValue('data:image/png;base64,iVBORw0KGgo=')
  useOnboardingStore.setState({
    draft: createEmptyOnboardingDraft(),
    draftOwnerId: null,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useOnboardingStore.setState({
    draft: createEmptyOnboardingDraft(),
    draftOwnerId: null,
  })
})

describe('VendorStorefrontPage in managed mode', () => {
  it('renders the managed store link and QR when open with no store-image upload controls', async () => {
    renderStorefront(
      accountFor({
        vendorId: '42',
        mode: 'managed',
        storeState: 'OPEN',
        businessName: 'Managed Pickle House',
        storeIdentifier: 'managed-pickle-42',
      }),
    )

    const openLink = screen.getByRole('button', { name: 'Open storefront' }).closest('a')
    expect(openLink?.getAttribute('href')).toBe('/stores/managed-pickle-42')
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Share on WhatsApp' })).toBeTruthy()

    await waitFor(() => {
      const qrImg = screen.getByRole('img', { name: 'QR code linking to Managed Pickle House' })
      expect(qrImg.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=')
    })

    // No store-image upload controls and no vendor setup CTA
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(screen.queryByRole('button', { name: /upload|replace/i })).toBeNull()
    expect(screen.queryByText(/Store logo|Home banner/i)).toBeNull()
    expect(screen.queryByRole('link', { name: /Continue setup|Edit setup/i })).toBeNull()
  })

  it.each<Exclude<StoreState, 'OPEN'>>(['SETTING_UP', 'UNDER_REVIEW', 'REJECTED', 'SUSPENDED'])(
    'shows non-open notice for %s without Continue setup, local draft leak, or upload controls',
    (storeState) => {
      const draft = createEmptyOnboardingDraft()
      draft.storefront.storeName = 'Local Admin Draft Shop'
      useOnboardingStore.setState({
        draft,
        draftOwnerId: '42',
      })

      renderStorefront(
        accountFor({
          vendorId: '42',
          mode: 'managed',
          storeState,
          businessName: 'Managed Shop',
          storeIdentifier: null,
        }),
      )

      expect(screen.getByRole('status', { name: 'Store state' })).toBeTruthy()
      expect(screen.queryByRole('link', { name: 'Continue setup' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Continue setup' })).toBeNull()
      expect(document.querySelector('a[href="/onboarding"]')).toBeNull()
      expect(screen.queryByText('Your draft, on this device')).toBeNull()
      expect(screen.queryByText('Local Admin Draft Shop')).toBeNull()
      expect(document.querySelector('input[type="file"]')).toBeNull()
    },
  )

  it('does not duplicate the shell store-state notice when ManagedStoreShell already renders it', () => {
    renderStorefront(
      accountFor({
        vendorId: '42',
        mode: 'managed',
        storeState: 'UNDER_REVIEW',
        businessName: 'Managed Shop',
        storeIdentifier: null,
      }),
      { shellShowsNotice: true },
    )

    expect(screen.queryByRole('status', { name: 'Store state' })).toBeNull()
    expect(screen.getByText(/public link and QR code/i)).toBeTruthy()
    expect(document.querySelector('a[href="/onboarding"]')).toBeNull()
  })
})

describe('VendorStorefrontPage in vendor mode', () => {
  it('renders the store link and QR when open', async () => {
    renderStorefront(
      accountFor({
        vendorId: '10',
        mode: 'vendor',
        storeState: 'OPEN',
        businessName: 'My Own Shop',
        storeIdentifier: 'my-own-shop-10',
      }),
    )

    expect(screen.getByRole('button', { name: 'Open storefront' }).closest('a')?.getAttribute('href'))
      .toBe('/stores/my-own-shop-10')
    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'QR code linking to My Own Shop' })).toBeTruthy()
    })
  })

  it('shows Continue setup and the local browser draft preview while setting up', () => {
    const draft = createEmptyOnboardingDraft()
    draft.storefront.storeName = 'Draft Bakery'
    useOnboardingStore.setState({
      draft,
      draftOwnerId: '10',
    })

    renderStorefront(
      accountFor({
        vendorId: '10',
        mode: 'vendor',
        storeState: 'SETTING_UP',
        businessName: 'Draft Bakery',
        storeIdentifier: null,
      }),
    )

    expect(screen.getByRole('button', { name: 'Continue setup' }).closest('a')?.getAttribute('href'))
      .toBe('/onboarding')
    expect(screen.getByText('Your draft, on this device')).toBeTruthy()
  })

  it('shows the no-preview empty state when under review without a local draft', () => {
    renderStorefront(
      accountFor({
        vendorId: '10',
        mode: 'vendor',
        storeState: 'UNDER_REVIEW',
        businessName: 'Submitted Shop',
        storeIdentifier: null,
      }),
    )

    expect(screen.queryByRole('button', { name: 'Continue setup' })).toBeNull()
    expect(screen.getByText('No preview on this device')).toBeTruthy()
  })
})
