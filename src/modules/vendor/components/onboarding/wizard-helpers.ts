import type { OnboardingResource, ResourceStatus } from '../../lib/onboarding-resume'
import { isAccountStep, pendingEditIssues, pendingSteps } from '../../lib/onboarding-progress'
import { savedCatalog, stepSaveDraft, withSavedCatalog } from '../../lib/onboarding-saved-catalog'
import { approvedSizeIssues, readinessIssues, validateStep } from '../../lib/onboarding-validation'
import type { CheckedPosition } from '../../lib/onboarding-progress-reset'
import { selectCategoryLimit, selectStoreIsSubmitted, type useOnboardingStore } from '../../store/onboarding-store'
import { isAdditiveCatalogStep, type OnboardingStep, type ValidationIssue } from '../../types/onboarding'

/**
 * Where this visit's account reads stand: the context, each resource and the units, and
 * the first reference page Step 4 or Step 5 shows, which is read alongside them.
 */
export type AccountLoadView = {
  context: ResourceStatus
  resources: Record<OnboardingResource, ResourceStatus>
  units: ResourceStatus
  categoryList: ResourceStatus
  productPanel: ResourceStatus
  /** TEMP(onboarding-progress-reset): the landed step, while its correction is being read. */
  correcting: CheckedPosition | null
}

/**
 * Step 4 also waits for its first category page, and Step 5 for its default panel's first
 * product page, so saved and listed choices paint together. A failed page does not hold
 * the step: the step's own list reads it again and shows a second failure.
 */
export function waitsForFirstList(
  state: 'loading' | 'failed' | 'loaded',
  step: OnboardingStep,
  view: AccountLoadView,
): 'loading' | 'failed' | 'loaded' {
  const list = step === 4 ? view.categoryList : step === 5 ? view.productPanel : 'loaded'
  return state === 'loaded' && (list === 'idle' || list === 'loading') ? 'loading' : state
}

export type OnboardingState = ReturnType<typeof useOnboardingStore.getState>

/**
 * Recomputes, from the store as it is now, the issues a validation reported on Continue.
 * Only validation-origin issues carry one; a server or request failure has nothing to
 * re-run, so it stays until the next action.
 */
export type IssueRecheck = (state: OnboardingState) => ValidationIssue[]

/** `toastOnly` issues are announced by the toast alone: they have no inline message. */
export type ShownIssues = { issues: ValidationIssue[]; recheck?: IssueRecheck; toastOnly?: boolean }

export const NO_ISSUES: ShownIssues = { issues: [] }
export const NO_INLINE_ISSUES: ValidationIssue[] = []

/**
 * Steps whose Continue problems sit beside one specific field, so the inline message says
 * everything and a toast would repeat it. Steps 3-5 are the opposite: a missing choice has no
 * single field worth marking, so the toast carries it. Step 10 lists its issues itself and keeps
 * its toast.
 */
export const INLINE_ONLY_STEPS: readonly OnboardingStep[] = [1, 2, 6, 7, 8, 9]
// The "Choose …" messages are the missing choices. Plan-limit messages share the `categories` and
// `products` fields but are guidance the vendor must keep seeing, so they stay inline.
export const isMissingChoice = (item: ValidationIssue) => item.message.startsWith('Choose ')

/**
 * A step the account already counts as done, with nothing different from its known saved
 * values (and no image waiting to upload), has nothing to write.
 */
export function savedAndUnchanged(state: OnboardingState, step: OnboardingStep): boolean {
  const hasPendingImages = step === 9 && Boolean(state.runtime.logoFile || state.runtime.bannerFile)
  const hasPendingQr = step === 8 && Boolean(state.runtime.upiQrFile)
  return !hasPendingImages && !hasPendingQr && state.draft.completedSteps.includes(step)
    && isAccountStep(step) && Boolean(state.savedBaselines[step]) && !pendingSteps(state).includes(step)
}

/**
 * The Continue validation for Steps 3-10, read entirely from the given store state so a
 * re-check while the vendor edits runs exactly what Continue ran. The projected account
 * total is what every limit gates, so validation is handed the account snapshot and the
 * product/size caps alongside the category cap.
 */
export function catalogStepIssues(state: OnboardingState): ValidationIssue[] {
  const { draft, runtime, measurementCatalog, accountCatalog, productLimit, skuLimit } = state
  const categoryLimit = selectCategoryLimit(state)
  const enforcement = { maxProducts: productLimit, maxSkus: skuLimit, account: accountCatalog }
  if (draft.currentStep === 10) {
    // Submission waits for every unsaved step to be saved or undone, as well as for readiness.
    // The catalog is judged as saved: its unsaved input is the pending lines below.
    const specific = readinessIssues(withSavedCatalog(draft, savedCatalog(state)), runtime, categoryLimit, measurementCatalog, enforcement)
    return [...pendingEditIssues(pendingSteps(state), specific), ...specific]
  }
  // Steps 5 and 6 check what they show and save, not picks hidden under an unsaved parent.
  const checked = stepSaveDraft(draft.currentStep, state)
  // A submitted store keeps setup's catalog rules; only an approved store's Step 6 differs.
  return selectStoreIsSubmitted(state) && draft.currentStep === 6
    ? approvedSizeIssues(checked, enforcement, measurementCatalog)
    : validateStep(draft.currentStep, checked, runtime, categoryLimit, measurementCatalog, enforcement)
}

export const phoneIssues: IssueRecheck = (state) => validateStep(1, state.draft, state.runtime)

const OTP_INCOMPLETE: ValidationIssue = { step: 2, field: 'otp-0', message: 'Enter the 4-digit OTP.' }
export const otpIssues: IssueRecheck = (state) => state.runtime.otpDigits.some((digit) => !digit) ? [OTP_INCOMPLETE] : []

/**
 * A submitted store is read-only except for categories/products, an approved store's sizes and branding,
 * and the Step 10 status view. The Continue handler and the
 * `fieldset` guard both read this one predicate so they cannot drift out of lockstep.
 */
export function submittedStepIsReadOnly(step: OnboardingStep, submitted: boolean, approved: boolean): boolean {
  return submitted && step < 10 && !(approved && step === 9) && !isAdditiveCatalogStep(step, approved)
}

/**
 * Approved-store size and branding edits save without reopening the review flow.
 */
export function savesInPlace(step: OnboardingStep, submitted: boolean, approved: boolean): boolean {
  return submitted && approved && (step === 6 || step === 9)
}
