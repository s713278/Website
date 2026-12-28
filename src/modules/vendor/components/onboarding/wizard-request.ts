import { useRef, useState } from 'react'
import { useOnboardingStore } from '../../store/onboarding-store'
import type { OnboardingStep } from '../../types/onboarding'

/** The wizard's one in-flight request: starting another, or leaving the step, aborts it. */
export function useWizardRequest() {
  const [busy, setBusy] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const requestControllerRef = useRef<AbortController | null>(null)

  const cancelActiveRequest = () => {
    requestControllerRef.current?.abort()
    requestControllerRef.current = null
    setBusy(false)
  }

  const beginRequest = () => {
    requestControllerRef.current?.abort()
    const controller = new AbortController()
    requestControllerRef.current = controller
    setBusy(true)
    return controller
  }

  const requestIsCurrent = (controller: AbortController, expectedStep: OnboardingStep) =>
    !controller.signal.aborted &&
    requestControllerRef.current === controller &&
    useOnboardingStore.getState().draft.currentStep === expectedStep

  const finishRequest = (controller: AbortController) => {
    if (requestControllerRef.current !== controller) return
    requestControllerRef.current = null
    setBusy(false)
  }

  return { busy, setBusy, statusMessage, setStatusMessage, requestControllerRef, cancelActiveRequest, beginRequest, requestIsCurrent, finishRequest }
}

export type WizardRequest = ReturnType<typeof useWizardRequest>
