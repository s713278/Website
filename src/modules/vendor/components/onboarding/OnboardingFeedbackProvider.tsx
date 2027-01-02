import { useMemo, useState, type ReactNode } from 'react'
import { createToastManager, Toaster } from '@/components/ui/toast'
import { OnboardingFeedbackContext, type OnboardingFeedback } from './onboarding-feedback'

/**
 * Lifts clear the summary bar (57px, 41px below 900px or on a short window) and the footer's
 * Back/Continue row above it: 65px, or up to 113px below 640px where the save note takes its own line or two.
 * From 1400px the toast column sits right of Continue (384px toast + 16px edge), so only the
 * bar is under it. Breakpoints are all in px: Tailwind does not order `sm:` against them.
 */
const WIZARD_TOAST_VIEWPORT = '[--toast-lift:calc(9.5rem+env(safe-area-inset-bottom))] min-[640px]:[--toast-lift:calc(7.5rem+env(safe-area-inset-bottom))] min-[900px]:[--toast-lift:calc(8.25rem+env(safe-area-inset-bottom))] min-[1400px]:[--toast-lift:calc(4.625rem+env(safe-area-inset-bottom))]'

/** One transient action result for the wizard; persistent errors stay beside their fields. */
export function OnboardingFeedbackProvider({ children, viewportClassName = WIZARD_TOAST_VIEWPORT }: {
  children: ReactNode
  /** Where the toast sits, for a host whose save bar is not the wizard's footer. */
  viewportClassName?: string
}) {
  const [manager] = useState(() => createToastManager())
  const feedback = useMemo<OnboardingFeedback>(() => ({
    show: (message, tone) => {
      manager.add({
        id: 'onboarding-feedback',
        title: message,
        type: tone,
        timeout: tone === 'error' ? 5000 : 3000,
        priority: 'low',
      })
    },
    clear: () => manager.close(),
  }), [manager])

  return (
    <OnboardingFeedbackContext value={feedback}>
      {children}
      <Toaster toastManager={manager} limit={1} viewportClassName={viewportClassName} />
    </OnboardingFeedbackContext>
  )
}
