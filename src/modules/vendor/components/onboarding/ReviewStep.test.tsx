// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useOnboardingStore } from '../../store/onboarding-store'
import { ReviewStep } from './ReviewStep'

afterEach(() => {
  cleanup()
  useOnboardingStore.setState({ storeSubmission: null })
})

describe('ShareStore before approval', () => {
  it('keeps the WhatsApp icon and label directly in the disabled button, so they share one row', () => {
    useOnboardingStore.setState({
      storeSubmission: { storeIdentifier: 'shop', approvalStatus: 'PENDING', vendorStatus: 'ACTIVE' },
    })
    render(
      <MemoryRouter>
        <ReviewStep issues={[]} onGoToStep={() => {}} submitsToAccount />
      </MemoryRouter>,
    )

    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'WhatsApp' })
    expect(button.disabled).toBe(true)
    // A wrapper element would stack the icon above the label: the button only lays out its own children.
    expect(button.querySelector(':scope > svg')).not.toBeNull()
    expect(button.children).toHaveLength(1)
  })
})
