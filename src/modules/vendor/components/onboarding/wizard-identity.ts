import { useOnboardingFeedback } from './onboarding-feedback'
import { ADMIN_HOME_HREF } from '@/app/router/role-home'
import { authService, getErrorMessage } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { maskPhone } from '../../lib/onboarding-adapter'
import { useOnboardingStore } from '../../store/onboarding-store'
import { type OnboardingState, phoneIssues, otpIssues } from './wizard-helpers'
import type { WizardRequest } from './wizard-request'
import type { NavigateFunction } from 'react-router-dom'
import type { ShowIssues } from './wizard-issues'

/** Steps 1-2: sending, verifying and resending the WhatsApp code. */
export function createIdentityActions({ identitySettled, wizardRequest, showIssues, feedback, updateDraft, completeStep, completeOtpLogin, navigate }: {
  identitySettled: boolean
  wizardRequest: WizardRequest
  showIssues: ShowIssues
  feedback: ReturnType<typeof useOnboardingFeedback>
  updateDraft: OnboardingState['updateDraft']
  completeStep: OnboardingState['completeStep']
  completeOtpLogin: ReturnType<typeof useAuthStore.getState>['completeOtpLogin']
  navigate: NavigateFunction
}) {
  const { setStatusMessage, beginRequest, requestIsCurrent, finishRequest } = wizardRequest

  const handleOtpRequest = async () => {
    // Only reachable without a session: the floor closes Steps 1-2 the moment one
    // exists, so `request-otp` can no longer swap the signed-in vendor underneath a
    // draft. Changing number now goes through sign-out instead.
    if (identitySettled) return
    const state = useOnboardingStore.getState()
    const nextIssues = phoneIssues(state)
    if (nextIssues.length) {
      showIssues(nextIssues, phoneIssues)
      return
    }
    await sendOtp(state.runtime.phone)
  }

  const sendOtp = async (phone: string) => {
    const controller = beginRequest()
    setStatusMessage('Sending OTP…')
    try {
      // Both 200 (existing account) and 201 (new account) are request successes, and
      // neither means the number is verified yet.
      await authService.requestOtp({ phone, role: 'vendor' })
      if (!requestIsCurrent(controller, 1)) return
      setStatusMessage(null)
      updateDraft((current) => ({ ...current, maskedPhone: maskPhone(phone), mobileVerified: false }), 1)
      completeStep(1, 2)
    } catch (error) {
      if (!requestIsCurrent(controller, 1)) return
      setStatusMessage(null)
      showIssues([
        { step: 1, field: 'phone', message: getErrorMessage(error, 'Could not send OTP. Try again.') },
      ])
    } finally {
      finishRequest(controller)
    }
  }

  const handleOtpVerify = async () => {
    if (identitySettled) return
    const state = useOnboardingStore.getState()
    const { runtime } = state
    const otp = runtime.otpDigits.join('')
    const nextIssues = otpIssues(state)
    if (nextIssues.length) {
      showIssues(nextIssues, otpIssues)
      return
    }
    const controller = beginRequest()
    setStatusMessage('Verifying…')
    try {
      // Establishes the real session. AuthSessionError covers an unverified number or a
      // number without vendor authority; both surface as an actionable message here.
      const session = await authService.verifyOtp({ phone: runtime.phone, otp, role: 'vendor' })
      if (!requestIsCurrent(controller, 2)) return
      completeOtpLogin(session)
      // An administrator has no vendor setup. The identity steps' unowned draft goes with them;
      // one parked for a signed-out vendor stays for its owner.
      if (session.user.role === 'admin') {
        const { draftOwnerId, abandonDraft } = useOnboardingStore.getState()
        if (draftOwnerId === null) abandonDraft()
        navigate(ADMIN_HOME_HREF, { replace: true })
        return
      }
      setStatusMessage(null)
      updateDraft((current) => ({ ...current, mobileVerified: true }), 2)
      completeStep(2, 3)
    } catch (error) {
      if (!requestIsCurrent(controller, 2)) return
      setStatusMessage(null)
      showIssues([
        { step: 2, field: 'otp-0', message: getErrorMessage(error, 'Invalid or expired OTP. Try again.') },
      ])
    } finally {
      finishRequest(controller)
    }
  }

  const resendOtp = async () => {
    if (identitySettled) return false
    const { runtime } = useOnboardingStore.getState()
    if (!runtime.phone) {
      setStatusMessage(null)
      showIssues([{ step: 2, field: 'otp-0', message: 'Return to the first step and enter the phone number again.' }])
      return false
    }
    const controller = beginRequest()
    setStatusMessage('Sending a new OTP…')
    try {
      await authService.requestOtp({ phone: runtime.phone, role: 'vendor' })
      if (requestIsCurrent(controller, 2)) {
        setStatusMessage(null)
        feedback.show('New OTP sent to WhatsApp.', 'success')
        return true
      }
    } catch (error) {
      if (requestIsCurrent(controller, 2)) {
        setStatusMessage(null)
        showIssues([
          { step: 2, field: 'otp-0', message: getErrorMessage(error, 'Could not resend OTP. Try again.') },
        ])
      }
    } finally {
      finishRequest(controller)
    }
    return false
  }

  return { handleOtpRequest, handleOtpVerify, resendOtp }
}
