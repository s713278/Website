// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { OnboardingStatus, StepNotice } from './AccessNotice'

afterEach(cleanup)

const liveRegions = () => document.querySelectorAll('[role="alert"], [role="status"], [aria-live]')

describe('StepNotice', () => {
  it.each([
    ['error', 'alert'],
    ['warning', 'status'],
    ['info', 'status'],
    [undefined, 'status'],
  ] as const)('announces the %s tone once, as %s', (tone, role) => {
    render(<StepNotice tone={tone} message="Sizes and prices unlock after approval." />)

    expect(screen.getByRole(role).textContent).toBe('Sizes and prices unlock after approval.')
    expect(liveRegions()).toHaveLength(1)
  })
})

describe('OnboardingStatus', () => {
  it.each([
    [{ demo: true, submitted: false, approved: false }, 'Demo mode', 'Changes stay in this browser.'],
    [{ demo: false, submitted: true, approved: false }, 'Under review', 'You can still add categories and products.'],
    [{ demo: false, submitted: true, approved: true }, 'Approved', 'You can add to your catalog, edit sizes and update store details.'],
  ])('announces the label and its detail in one status region (%o)', (props, label, detail) => {
    render(<OnboardingStatus {...props} />)

    const status = within(screen.getByRole('status'))
    expect(status.getByText(label)).toBeTruthy()
    expect(status.getByText(detail)).toBeTruthy()
    expect(liveRegions()).toHaveLength(1)
  })
})
