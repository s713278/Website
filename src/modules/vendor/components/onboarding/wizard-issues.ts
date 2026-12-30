import { useOnboardingFeedback } from './onboarding-feedback'
import { useEffect, useMemo, useState, type RefObject } from 'react'
import { focusSetupField } from '../../lib/onboarding-focus'
import { useOnboardingStore } from '../../store/onboarding-store'
import type { ValidationIssue } from '../../types/onboarding'
import { type IssueRecheck, type ShownIssues, NO_ISSUES, NO_INLINE_ISSUES, INLINE_ONLY_STEPS, isMissingChoice } from './wizard-helpers'

/** The issues the wizard is showing, and how they are raised, focused and retired. */
export function useWizardIssues({ feedback, headingRef, currentStepEdited }: {
  feedback: ReturnType<typeof useOnboardingFeedback>
  headingRef: RefObject<HTMLHeadingElement | null>
  currentStepEdited: boolean
}) {
  const [shownIssues, setShownIssues] = useState<ShownIssues>(NO_ISSUES)
  // While the vendor edits, a validation issue the same check no longer reports is hidden;
  // new problems still wait for the next Continue. The selector returns the indexes still
  // present as a string, so the wizard re-renders only when that set changes — not per
  // keystroke — and `issues` keeps its identity while the set holds. Hiding a fixed issue
  // never adds one, so Step 6 (which opens a panel only for a newly arrived issue) stays put.
  const stillShownKey = useOnboardingStore((state) => {
    const { issues: shown, recheck } = shownIssues
    if (!recheck) return 'all'
    const current = recheck(state)
    return shown
      .flatMap((item, index) =>
        current.some((next) => next.field === item.field && next.message === item.message) ? [index] : [])
      .join(',')
  })
  const issues = useMemo(() => {
    if (stillShownKey === 'all') return shownIssues.issues
    const kept = new Set(stillShownKey.split(','))
    return shownIssues.issues.filter((_, index) => kept.has(String(index)))
  }, [shownIssues, stillShownKey])
  // What the step components render inline; a toast-only issue still counts as shown above.
  const inlineIssues = shownIssues.toastOnly ? NO_INLINE_ISSUES : issues
  useEffect(() => {
    if (shownIssues.issues.length && !issues.length) feedback.clear()
  }, [shownIssues, issues.length, feedback])
  useEffect(() => {
    if (currentStepEdited) feedback.clear()
  }, [currentStepEdited, feedback])

  const focusField = (field: string) => focusSetupField(field, () => headingRef.current?.focus())

  /**
   * Shows issues and focuses the first. Pass `recheck` only for validation-origin issues:
   * those clear as the vendor fixes them. Server and request failures (OTP, a failed save
   * or go-live, the blocked sample catalog) omit it and stay until the next action.
   */
  const showIssues = (nextIssues: ValidationIssue[], recheck?: IssueRecheck) => {
    const current = useOnboardingStore.getState().draft.currentStep
    // Only a validation re-run (`recheck`) marks a missing choice; a failed save on the same
    // step keeps its inline message, which outlives the toast.
    const toastOnly = Boolean(recheck) && current >= 3 && current <= 5 && nextIssues.every(isMissingChoice)
    setShownIssues({ issues: nextIssues, recheck, toastOnly })
    const first = nextIssues[0]
    if (first && !INLINE_ONLY_STEPS.includes(current)) feedback.show(first.message, 'error')
    // Every other issue renders inline on its own step. Step 10's readiness check raises issues
    // for Steps 3-9, whose fields are not on screen; Step 10 lists those in its readiness list.
    // A toast-only issue has nothing to scroll to, except a category's panel, which still opens.
    if (first && (!toastOnly || first.field.startsWith('category-products-'))) {
      focusField(first.step === current ? first.field : 'readiness-issues')
    }
  }

  return { issues, inlineIssues, showIssues, setShownIssues }
}

export type ShowIssues = ReturnType<typeof useWizardIssues>['showIssues']
