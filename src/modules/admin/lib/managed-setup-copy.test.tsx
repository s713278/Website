// @vitest-environment jsdom

import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render as renderBare, screen } from '@testing-library/react'
import { DeliveryStep, PaymentStep } from '@/modules/vendor/components/onboarding/OperationsSteps'
import { SetupCopyContext } from '@/modules/vendor/components/onboarding/setup-copy'
import { StorefrontStep } from '@/modules/vendor/components/onboarding/StoreSteps'
import { createOnboardingStore } from '@/modules/vendor/store/onboarding-store'
import { OnboardingStoreContext } from '@/modules/vendor/store/onboarding-store-context'
import { ADMINISTRATOR_COPY } from './managed-setup-copy'

afterEach(cleanup)

function renderManaged(ui: ReactNode) {
  const store = createOnboardingStore('memory')
  renderBare(
    <OnboardingStoreContext value={store}>
      <SetupCopyContext value={ADMINISTRATOR_COPY}>{ui}</SetupCopyContext>
    </OnboardingStoreContext>,
  )
}

describe('setup steps worded for an administrator', () => {
  it('says customers collect from this store', () => {
    renderManaged(<DeliveryStep issues={[]} />)
    expect(screen.getByText('Customers collect from this store.')).toBeTruthy()
  })

  it('drops the prototype-only payment notice, which a vendor still sees', () => {
    renderManaged(<PaymentStep issues={[]} />)
    expect(screen.queryByText(/prototype mode/)).toBeNull()
    cleanup()

    renderBare(<PaymentStep issues={[]} />)
    expect(screen.getByText('Payment details stay only in this tab during prototype mode.')).toBeTruthy()
  })

  it('names the save action and speaks of this store’s images', () => {
    renderManaged(<StorefrontStep issues={[]} savesReachStore imageStates={{ logo: 'failed', banner: 'loaded' }} onRetryImage={() => undefined} />)
    expect(screen.getByText(/Save store details saves your selections/)).toBeTruthy()
    expect(screen.getByText(/Could not load this store’s saved logo/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Choose banner image', { selector: 'input' }), {
      target: { files: [new File(['x'], 'banner.heic', { type: 'image/heic' })] },
    })
    expect(screen.getByText('Choose a JPEG, PNG, WebP or GIF image. This store’s previous image is unchanged.')).toBeTruthy()
  })
})
