import type { OnboardingStep } from '../types/onboarding'
import type { OnboardingResourceData } from './onboarding-resource-cache'
import type { OnboardingResource } from './onboarding-resume'

/**
 * TEMP(onboarding-progress-reset): saving a business type moves the account's `next_step` back
 * to Step 4 from any later step. Every other save moves it past its own step, so an account
 * that already holds data for the step its position names was moved back; setup then resumes
 * after the last step with saved data. Read-only: the account's position is never written.
 *
 * Remove once the backend's business type save keeps existing setup progress: this module and
 * every use carrying the same marker.
 */
export type CheckedPosition = 4 | 5 | 6 | 7 | 8
type SavedResource = Extract<OnboardingResource, 'categories' | 'products' | 'skus' | 'checkout'>
/** The account's setup data as far as it has been read; a missing resource counts as no data. */
export type SavedSetup = Partial<Pick<OnboardingResourceData, SavedResource>>

const READ_ORDER: readonly SavedResource[] = ['categories', 'products', 'skus', 'checkout']
const OWN_READ: Record<CheckedPosition, SavedResource> = { 4: 'categories', 5: 'products', 6: 'skus', 7: 'checkout', 8: 'checkout' }

/** Step 3 cannot be moved back, and nothing readable tells whether Step 9 was saved. */
export function isCheckedPosition(step: OnboardingStep | null): step is CheckedPosition {
  return step !== null && step >= 4 && step <= 8
}

/** The read that judges a position: one its step makes anyway. */
export function ownRead(position: CheckedPosition): SavedResource {
  return OWN_READ[position]
}

/** What else decides the resume step, once a position is known to have moved back. */
export function correctionReads(position: CheckedPosition): readonly SavedResource[] {
  return READ_ORDER.slice(READ_ORDER.indexOf(ownRead(position)) + 1)
}

/**
 * Whether the account holds the step's data; for the step its position names, that means the
 * position moved back. Unsaved checkout settings are `null`, or a record
 * without a scheduling strategy and payment options. Each checkout save sends a strategy, so
 * payment options without one were not saved by a vendor.
 */
export function holdsStep(step: CheckedPosition, saved: SavedSetup): boolean {
  switch (step) {
    case 4: return Boolean(saved.categories?.length)
    case 5: return Boolean(saved.products?.length)
    case 6: return Boolean(saved.skus?.length)
    case 7: return Boolean(saved.checkout?.schedulingStrategy)
    case 8: return Boolean(saved.checkout?.schedulingStrategy && saved.checkout.payments.length)
  }
}

/**
 * The step after the last one with saved data, never before the account's own position. A gap
 * before it, such as a product without a size, does not count. Step 9 is the furthest: its
 * details cannot be read before approval.
 */
export function correctedStep(position: CheckedPosition, saved: SavedSetup): OnboardingStep {
  const last = ([8, 7, 6, 5, 4] as const).find((step) => holdsStep(step, saved))
  return last === undefined ? position : Math.max(last + 1, position) as OnboardingStep
}
