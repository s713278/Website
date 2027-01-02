import { canDiscardStep9, returnStepAfterMove, stepSnapshot, type StepSnapshots } from '../lib/onboarding-progress'
import { editedStepsOf, releaseHeld, stepFields, withoutSteps, withSavedValues } from '../lib/onboarding-draft-merge'
import type { OnboardingRuntimeState, OnboardingStep } from '../types/onboarding'
import { constrainVisitedStep, invalidateDraft } from './onboarding-store-draft'
import type { ImageKind, OnboardingStore } from './onboarding-store-types'

export function revokeRuntimeUrls(runtime: OnboardingRuntimeState) {
  if (typeof URL === 'undefined') return
  if (runtime.logoUrl?.startsWith('blob:')) URL.revokeObjectURL(runtime.logoUrl)
  if (runtime.bannerUrl?.startsWith('blob:')) URL.revokeObjectURL(runtime.bannerUrl)
  if (runtime.upiQrUrl?.startsWith('blob:')) URL.revokeObjectURL(runtime.upiQrUrl)
}

export function updatePhoneState(state: OnboardingStore, phone: string): Partial<OnboardingStore> {
  return {
    runtime: { ...state.runtime, phone, otpDigits: ['', '', '', ''] },
    furthestVisitedStep: 1,
    draft: invalidateDraft(
      { ...state.draft, maskedPhone: null, mobileVerified: false },
      1,
    ),
    recoveryMessage: null,
  }
}

export function setImageState(
  state: OnboardingStore,
  kind: ImageKind,
  file: File | null,
  url: string | null,
): Partial<OnboardingStore> {
  const oldUrl = kind === 'logo' ? state.runtime.logoUrl : state.runtime.bannerUrl
  const savedUrl = kind === 'logo' ? state.runtime.savedLogoUrl : state.runtime.savedBannerUrl
  // In Demo a saved image is an object URL too, still shown elsewhere.
  if (oldUrl?.startsWith('blob:') && oldUrl !== url && oldUrl !== savedUrl) URL.revokeObjectURL(oldUrl)
  const runtime = kind === 'logo'
    ? { ...state.runtime, logoFile: file, logoUrl: url ?? state.runtime.savedLogoUrl }
    : { ...state.runtime, bannerFile: file, bannerUrl: url ?? state.runtime.savedBannerUrl }
  return {
    runtime,
    furthestVisitedStep: constrainVisitedStep(state.furthestVisitedStep, 9),
    draft: invalidateDraft(state.draft, 9),
  }
}

export function restoreImageState(state: OnboardingStore, kind: ImageKind, url: string | null): Partial<OnboardingStore> {
  return { runtime: {
    ...state.runtime,
    ...(kind === 'logo'
      ? { savedLogoUrl: url, logoUrl: state.runtime.logoFile ? state.runtime.logoUrl : url }
      : { savedBannerUrl: url, bannerUrl: state.runtime.bannerFile ? state.runtime.bannerUrl : url }),
  } }
}

export function setUpiQrState(
  state: OnboardingStore,
  file: File | null,
  url: string | null,
): Partial<OnboardingStore> {
  const oldUrl = state.runtime.upiQrUrl
  if (oldUrl?.startsWith('blob:') && oldUrl !== url && oldUrl !== state.runtime.savedUpiQrUrl) URL.revokeObjectURL(oldUrl)
  return {
    runtime: { ...state.runtime, upiQrFile: file, upiQrUrl: url ?? state.runtime.savedUpiQrUrl },
    furthestVisitedStep: constrainVisitedStep(state.furthestVisitedStep, 8),
    draft: invalidateDraft(state.draft, 8),
  }
}

export function restoreUpiQrState(state: OnboardingStore, url: string | null): Partial<OnboardingStore> {
  return { runtime: {
    ...state.runtime,
    savedUpiQrUrl: url,
    upiQrUrl: state.runtime.upiQrFile ? state.runtime.upiQrUrl : url,
  } }
}

export function recordUploadedUpiQrState(
  state: OnboardingStore,
  file: File,
  url: string,
): Partial<OnboardingStore> {
  if (state.runtime.upiQrFile !== file) return { runtime: { ...state.runtime, savedUpiQrUrl: url } }
  if (state.runtime.upiQrUrl?.startsWith('blob:')) URL.revokeObjectURL(state.runtime.upiQrUrl)
  return { runtime: { ...state.runtime, savedUpiQrUrl: url, upiQrFile: null, upiQrUrl: url } }
}

export function recordUploadedImageState(
  state: OnboardingStore,
  kind: ImageKind,
  file: File,
  url: string,
): Partial<OnboardingStore> {
  const isLogo = kind === 'logo'
  const pending = isLogo ? state.runtime.logoFile : state.runtime.bannerFile
  const previousUrl = isLogo ? state.runtime.logoUrl : state.runtime.bannerUrl
  const saved = isLogo ? { savedLogoUrl: url } : { savedBannerUrl: url }
  if (pending !== file) return { runtime: { ...state.runtime, ...saved } }
  if (previousUrl?.startsWith('blob:')) URL.revokeObjectURL(previousUrl)
  return { runtime: {
    ...state.runtime,
    ...saved,
    ...(isLogo ? { logoFile: null, logoUrl: url } : { bannerFile: null, bannerUrl: url }),
  } }
}

function withoutStep9Edits(state: OnboardingStore): Partial<OnboardingStore> {
  return {
    editedSteps: state.editedSteps.filter((step) => step !== 9),
    fieldEdits: withoutSteps(state.fieldEdits, [9]),
    heldEdits: releaseHeld(state.heldEdits, { steps: [9] }),
  }
}

export function discardStep9State(state: OnboardingStore): Partial<OnboardingStore> {
  if (!canDiscardStep9(state)) return {}
  const saved = state.savedBaselines[9]
  const draft = saved
    ? { ...state.draft, business: { ...state.draft.business, businessName: saved.businessName }, storefront: saved.storefront }
    : withSavedValues(state.draft, state.fieldEdits, stepFields(9))!
  const { runtime } = state
  for (const [url, savedUrl] of [[runtime.logoUrl, runtime.savedLogoUrl], [runtime.bannerUrl, runtime.savedBannerUrl]]) {
    if (url?.startsWith('blob:') && url !== savedUrl) URL.revokeObjectURL(url)
  }
  return {
    ...withoutStep9Edits(state),
    draft,
    runtime: {
      ...runtime,
      ...(saved ? { orderWhatsapp: saved.orderWhatsapp, supportWhatsapp: saved.supportWhatsapp } : {}),
      logoFile: null,
      logoUrl: runtime.savedLogoUrl,
      bannerFile: null,
      bannerUrl: runtime.savedBannerUrl,
    },
  }
}

export function settleStep9State(state: OnboardingStore, sent?: StepSnapshots[9]): Partial<OnboardingStore> {
  const { runtime } = state
  return {
    ...withoutStep9Edits(state),
    savedBaselines: { ...state.savedBaselines, 9: sent ?? stepSnapshot(9, state.draft, runtime) },
    // A live save has already recorded its uploads, so no file is left here.
    runtime: {
      ...runtime,
      logoFile: null,
      savedLogoUrl: runtime.logoFile ? runtime.logoUrl : runtime.savedLogoUrl,
      bannerFile: null,
      savedBannerUrl: runtime.bannerFile ? runtime.bannerUrl : runtime.savedBannerUrl,
    },
  }
}

export function completeStepState(
  state: OnboardingStore,
  step: OnboardingStep,
  nextStep: OnboardingStep,
): Partial<OnboardingStore> {
  return {
    furthestVisitedStep: Math.max(state.furthestVisitedStep, nextStep) as OnboardingStep,
    // Only the saved step: Steps 7 and 8 share one write, but it sends the other step's
    // saved values, so that step's edits stay unsaved. Verifying the number starts a
    // fresh session, so nothing from before it outranks the account.
    editedSteps: step === 2 ? [] : state.editedSteps.filter((edited) => edited !== step),
    fieldEdits: step === 2 ? {} : withoutSteps(state.fieldEdits, [step]),
    heldEdits: step === 2 ? {} : releaseHeld(state.heldEdits, { steps: [step] }),
    returnStep: returnStepAfterMove(state.returnStep, step, nextStep),
    draft: {
      ...state.draft,
      currentStep: nextStep,
      completedSteps: Array.from(new Set([...state.draft.completedSteps, step])).sort(
        (a, b) => a - b,
      ) as OnboardingStep[],
    },
  }
}

export function goToStepState(state: OnboardingStore, step: OnboardingStep): Partial<OnboardingStore> {
  const target = Math.min(step, state.furthestVisitedStep) as OnboardingStep
  return {
    draft: { ...state.draft, currentStep: target },
    // A submitted store keeps its own save-in-place and additive rules.
    returnStep: state.storeSubmission
      ? null
      : returnStepAfterMove(state.returnStep, state.draft.currentStep, target),
  }
}

export function adoptVerifiedSessionState(state: OnboardingStore, maskedPhone: string | null): Partial<OnboardingStore> {
  const currentStep = Math.max(state.draft.currentStep, 3) as OnboardingStep
  // Re-running OTP would swap the signed-in vendor underneath the draft, so a
  // session that already exists can never rest on Steps 1-2.
  if (state.draft.mobileVerified && state.draft.currentStep === currentStep) return {}
  return {
    furthestVisitedStep: Math.max(state.furthestVisitedStep, 3) as OnboardingStep,
    draft: {
      ...state.draft,
      mobileVerified: true,
      maskedPhone: maskedPhone ?? state.draft.maskedPhone,
      currentStep,
      completedSteps: Array.from(new Set([...state.draft.completedSteps, 1, 2])).sort(
        (a, b) => a - b,
      ) as OnboardingStep[],
    },
  }
}

export function resumedDraftState(
  state: OnboardingStore,
  ...[draft, furthestVisitedStep, runtime, { frameApplied = true, editsKept = false, edits } = {}]: Parameters<
    OnboardingStore['applyResumedDraft']
  >
): Partial<OnboardingStore> {
  // A brand-new account resumes to an empty wizard, which is not something to
  // announce. On a rebuilt draft `furthestVisitedStep` is the account's resume step, and
  // one past Step 3 means work was saved there, whether or not it has been read yet.
  const restored = furthestVisitedStep > 3
  return {
    draft,
    furthestVisitedStep,
    runtime: {
      ...state.runtime,
      paymentDetails: runtime.paymentDetails,
      // Never persisted locally, so a resume is the only thing that can restore it.
      ...(runtime.orderWhatsapp === undefined ? {} : { orderWhatsapp: runtime.orderWhatsapp }),
      ...(runtime.supportWhatsapp === undefined ? {} : { supportWhatsapp: runtime.supportWhatsapp }),
    },
    // The account decides where an entry opens, so a remembered return step is gone.
    ...(frameApplied ? { returnStep: null } : {}),
    ...(edits ? { fieldEdits: edits, editedSteps: editedStepsOf(edits) } : {}),
    // A rebuilt draft *is* the account copy. Taking it for some steps only leaves the
    // edited ones as they were, and is not a resume worth announcing.
    ...(frameApplied && !editsKept
      ? {
          editedSteps: [],
          fieldEdits: {},
          recoveryMessage: restored
            ? 'Picked up where you left off, using the setup saved to your store.'
            : null,
        }
      : {}),
  }
}

export function revokedSessionState(state: OnboardingStore): Partial<OnboardingStore> {
  if (!state.draft.mobileVerified) return {}
  return {
    furthestVisitedStep: 1,
    returnStep: null,
    runtime: { ...state.runtime, otpDigits: ['', '', '', ''] },
    draft: {
      ...state.draft,
      mobileVerified: false,
      maskedPhone: null,
      currentStep: 1,
      completedSteps: [],
      publication: { state: 'draft', draftSlug: null, completedAt: null },
    },
  }
}
