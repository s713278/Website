import { OnboardingFeedbackProvider } from './OnboardingFeedbackProvider'
import { useOnboardingFeedback } from './onboarding-feedback'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftIcon, ArrowRightIcon, EyeIcon, InfoIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { isLiveApi } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { PageLoader } from '@/shared/components/PageLoader'
import { Button } from '@/shared/components/ui'
import { useOnboardingDraftSession } from '../../hooks/use-onboarding-draft-session'
import { canEnterCatalogSteps, navigationFloor } from '../../lib/onboarding-access'
import { stepLoadState } from '../../lib/onboarding-resume'
import { stepErrorField, writesReachAccount } from '../../lib/onboarding-sync'
import { catalogDependencyGaps, stepsNeedingAttention } from '../../lib/onboarding-catalog-dependencies'
import { savedCatalog } from '../../lib/onboarding-saved-catalog'
import { phonePreviewAccountParts } from '../../lib/phone-preview-catalog'
import {
  continueWithCatalogPolicy,
  selectCatalogPolicy,
  selectCatalogSource,
  selectCategoryLimit,
  selectStoreIsApproved,
  selectStoreIsSubmitted,
  useOnboardingStore,
} from '../../store/onboarding-store'
import { ONBOARDING_STEPS, isAdditiveCatalogStep, type OnboardingStep } from '../../types/onboarding'
import { OnboardingStatus } from './AccessNotice'
import { ConfirmDialog, type ConfirmDialogState } from '@/shared/components/ConfirmDialog'
import { OnboardingStepper } from './OnboardingStepper'
import type { RequestConfirmation } from './StepPrimitives'
import { waitsForFirstList, NO_ISSUES, savedAndUnchanged, savesInPlace } from './wizard-helpers'
import { useAccountEntry } from './wizard-account-entry'
import { useWizardIssues } from './wizard-issues'
import { useWizardRequest } from './wizard-request'
import { createIdentityActions } from './wizard-identity'
import { createCatalogContinue } from './wizard-save'
import { PhonePreviewStage } from './PhonePreviewStage'
import { OnboardingSummaryBar } from './OnboardingSummaryBar'
import { WizardStepHeader } from './wizard-step-header'
import { WizardStepContent } from './wizard-step-content'

const EMPTY_CONFIRM: ConfirmDialogState = {
  open: false,
  title: '',
  description: '',
  confirmLabel: 'Continue',
  onConfirm: () => undefined,
}

// The narrow-window view switch: 36px segments whose `before:` takes the target to 44px.
const MOBILE_TAB = 'relative flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold text-[var(--ob-ink-soft)] transition-colors duration-150 before:absolute before:inset-x-0 before:-inset-y-1 hover:text-[var(--ob-ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-brand)] focus-visible:outline-solid motion-reduce:transition-none'
// Dark needs its own fill: the sheet is all but invisible against the track there.
const MOBILE_TAB_ACTIVE = 'bg-[var(--ob-sheet)] text-[var(--ob-ink)] shadow-[0_1px_2px_rgba(16,36,29,0.05)] dark:bg-white/10'

export function OnboardingWizard() {
  return <OnboardingFeedbackProvider><OnboardingWizardContent /></OnboardingFeedbackProvider>
}

function OnboardingWizardContent() {
  const navigate = useNavigate()
  const feedback = useOnboardingFeedback()
  const currentStep = useOnboardingStore((state) => state.draft.currentStep)
  const completedSteps = useOnboardingStore((state) => state.draft.completedSteps)
  const furthestVisitedStep = useOnboardingStore((state) => state.furthestVisitedStep)
  const catalogSource = useOnboardingStore(selectCatalogSource)
  const publicationState = useOnboardingStore((state) => state.draft.publication.state)
  const persistenceInitialized = useOnboardingStore((state) => state.persistenceInitialized)
  const persistenceStatus = useOnboardingStore((state) => state.persistenceStatus)
  const updateDraft = useOnboardingStore((state) => state.updateDraft)
  const completeStep = useOnboardingStore((state) => state.completeStep)
  const goToStep = useOnboardingStore((state) => state.goToStep)
  const completePrototype = useOnboardingStore((state) => state.completePrototype)
  const flushPersistence = useOnboardingStore((state) => state.flushPersistence)
  const setStoreSubmission = useOnboardingStore((state) => state.setStoreSubmission)
  const recordAssignment = useOnboardingStore((state) => state.recordAssignment)
  const recordCreatedEntry = useOnboardingStore((state) => state.recordCreatedEntry)
  const recordSavedBaselines = useOnboardingStore((state) => state.recordSavedBaselines)
  const returnStep = useOnboardingStore((state) => state.returnStep)
  const settleStep9Changes = useOnboardingStore((state) => state.settleStep9Changes)
  const markStep9Unsaved = useOnboardingStore((state) => state.markStep9Unsaved)
  const nothingToSave = useOnboardingStore((state) => savedAndUnchanged(state, state.draft.currentStep))
  // Done catalog steps whose saved catalog has missing work, as a string so the wizard
  // re-renders only when that set changes, not on every keystroke. Unsaved picks never count,
  // and a step is marked only once its own reads are in: an unread list is unknown, not empty.
  const attentionKey = useOnboardingStore((state) => stepsNeedingAttention(
    catalogDependencyGaps(savedCatalog(state)),
    state.draft.completedSteps,
    selectStoreIsSubmitted(state),
    selectStoreIsApproved(state),
  ).filter((step) => state.loadedSteps.includes(step)).join(','))
  const attentionSteps = useMemo(
    () => attentionKey ? attentionKey.split(',').map(Number) as OnboardingStep[] : [],
    [attentionKey],
  )
  // Read from the account, not the draft: a browser can claim setup needs no more work when
  // nothing ever reached an account. Once true, setup shows what was sent and stops
  // offering controls that cannot reach a store already under review.
  const storeIsSubmitted = useOnboardingStore(selectStoreIsSubmitted)
  const storeIsApproved = useOnboardingStore(selectStoreIsApproved)
  // Every draft edit marks its step edited and a synced save clears it, so this is what
  // retires a "Changes saved." confirmation once the vendor edits again.
  const currentStepEdited = useOnboardingStore((state) => state.editedSteps.includes(state.draft.currentStep))
  const categoryLimit = useOnboardingStore(selectCategoryLimit)
  // One reading of the account's catalog summary for both phone previews and the summary bar,
  // so their counts cannot disagree.
  const catalogPreview = useOnboardingStore((state) => state.catalogPreview)
  const loadedSteps = useOnboardingStore((state) => state.loadedSteps)
  const editedSteps = useOnboardingStore((state) => state.editedSteps)
  const accountParts = useMemo(
    () => phonePreviewAccountParts({ catalogSource, catalogPreview, loadedSteps, editedSteps }),
    [catalogSource, catalogPreview, loadedSteps, editedSteps],
  )
  const adoptVerifiedSession = useOnboardingStore((state) => state.adoptVerifiedSession)
  const revokeVerifiedSession = useOnboardingStore((state) => state.revokeVerifiedSession)

  const completeOtpLogin = useAuthStore((state) => state.completeOtpLogin)
  const selectVendor = useAuthStore((state) => state.selectVendor)
  const logout = useAuthStore((state) => state.logout)
  const { access } = useOnboardingDraftSession()
  const catalogUnlocked = canEnterCatalogSteps(access)
  const liveApi = isLiveApi()
  // One answer for every catalog control below: switch permission, control visibility, and
  // the Continue block. Recomputes from the subscribed `catalogSource`/`completedSteps`, so
  // the handlers and the render agree without re-reading the store in each one.
  const catalogPolicy = selectCatalogPolicy({ draft: { catalogSource, completedSteps } }, { liveApi })

  const headingRef = useRef<HTMLHeadingElement>(null)
  const { issues, inlineIssues, showIssues, setShownIssues } = useWizardIssues({ feedback, headingRef, currentStepEdited })
  const wizardRequest = useWizardRequest()
  const { busy, setBusy, statusMessage, setStatusMessage, requestControllerRef, cancelActiveRequest } = wizardRequest
  // A session is what Steps 1-2 exist to produce, so having one closes them. The floor
  // is owned by the access module rather than computed here, because it is a statement
  // about the session and nothing else — it used to also require a submitted store,
  // which let every vendor mid-setup walk back into the identity steps.
  const firstNavigableStep = navigationFloor(access)
  const identitySettled = firstNavigableStep > 1
  // Steps 1-2 are the /vendor/login job, so they take its centred single column.
  const identityStep = currentStep <= 2 && !identitySettled
  const [mobileView, setMobileView] = useState<'form' | 'preview'>('form')
  const [confirmState, setConfirmState] = useState<ConfirmDialogState>(EMPTY_CONFIRM)
  const formScrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handlePageHide = () => flushPersistence()
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushPersistence()
    }
    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      requestControllerRef.current?.abort()
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibility)
      // Leaving the wizard must not leave a queued write behind: it would land after
      // any sign-out cleanup and restore the draft that was just cleared.
      flushPersistence()
    }
  }, [flushPersistence, requestControllerRef])

  // Steps 1-2 exist to establish a session. If one already exists (for example the vendor
  // signed in at /vendor/login first) they are already satisfied; if it disappears, the
  // draft must not keep claiming a verified number.
  useEffect(() => {
    if (!persistenceInitialized) return
    if (access.state === 'anonymous') revokeVerifiedSession()
    else adoptVerifiedSession(null)
    // Keyed on `access`, not `access.state`: the active vendor can change while the
    // state stays 'ready', and that resets the draft to Step 1 with the identity steps
    // locked — leaving no reachable step unless this runs again.
  }, [access, persistenceInitialized, adoptVerifiedSession, revokeVerifiedSession])

  const { loadView, entryRef, savedStepRef, contextError, setContextError } = useAccountEntry({ access, currentStep, catalogSource, storeIsSubmitted })

  useEffect(() => {
    requestControllerRef.current?.abort()
    requestControllerRef.current = null
    setBusy(false)
    setShownIssues(NO_ISSUES)
    setStatusMessage(null)
    feedback.clear()
    setMobileView('form')
    formScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' })
    window.setTimeout(() => headingRef.current?.focus(), 0)
  }, [currentStep, feedback, requestControllerRef, setBusy, setShownIssues, setStatusMessage])

  const requestConfirmation: RequestConfirmation = (request) => {
    setConfirmState({ ...request, open: true })
  }

  const requestSampleCatalog = () => {
    if (!catalogPolicy.canSwitchTo('sample')) return
    requestConfirmation({
      title: 'Switch the whole catalog to sample data?',
      description: 'This clears the current business type, categories, products, and their sizes and prices, because sample and live IDs cannot be mixed.',
      confirmLabel: 'Use sample catalog',
      tone: 'danger',
      onConfirm: () => {
        cancelActiveRequest()
        updateDraft((current) => ({
          ...current,
          catalogSource: 'sample',
          business: { ...current.business, businessType: null },
          categories: [],
          products: [],
          skus: [],
        }), 3)
      },
    })
  }

  const requestLiveCatalog = () => {
    if (!catalogPolicy.canSwitchTo('account')) return
    requestConfirmation({
      title: 'Return to the live catalog?',
      description: 'Sample selections will be cleared before live data loads because their IDs are not compatible.',
      confirmLabel: 'Return to live catalog',
      tone: 'danger',
      onConfirm: () => {
        cancelActiveRequest()
        updateDraft((current) => ({
          ...current,
          catalogSource: 'account',
          business: { ...current.business, businessType: null },
          categories: [],
          products: [],
          skus: [],
        }), 3)
      },
    })
  }

  const navigateToStep = (step: OnboardingStep) => {
    cancelActiveRequest()
    // The floor is the single clamp: below it the identity steps are closed, and above
    // it Step 2 without a number to verify is a dead end, so it becomes Step 1.
    const target = Math.max(step, firstNavigableStep) as OnboardingStep
    goToStep(target <= 2 && !useOnboardingStore.getState().runtime.phone ? 1 : target)
  }

  const { handleOtpRequest, handleOtpVerify, resendOtp } = createIdentityActions({
    identitySettled, wizardRequest, showIssues, feedback, updateDraft, completeStep, completeOtpLogin, navigate,
  })
  const handleCatalogContinue = createCatalogContinue({
    access, storeIsSubmitted, storeIsApproved, entryRef, savedStepRef, setContextError, wizardRequest, showIssues,
    requestConfirmation, navigateToStep, feedback, completeStep, completePrototype, setStoreSubmission,
    recordAssignment, recordCreatedEntry, recordSavedBaselines, settleStep9Changes, markStep9Unsaved, attentionSteps,
  })

  const handleContinue = async () => {
    const { draft } = useOnboardingStore.getState()
    setStatusMessage(null)
    if (draft.currentStep === 1) return handleOtpRequest()
    if (draft.currentStep === 2) return handleOtpVerify()
    if (!catalogUnlocked) return

    // A draft created in demo mode can survive a later deployment/configuration change.
    // Route both outcomes through the pure boundary: sample must not retain the old
    // silent-success path after its controls disappear, and allowed work cannot bypass it.
    return continueWithCatalogPolicy(catalogPolicy, {
      blocked: () => showIssues([{
        step: draft.currentStep,
        field: stepErrorField(draft.currentStep),
        message: 'The sample catalog is available only in demo mode. Start over to load the account catalog before continuing.',
      }]),
      allowed: handleCatalogContinue,
    })
  }

  const changeOtpPhone = () => {
    cancelActiveRequest()
    setShownIssues(NO_ISSUES)
    setStatusMessage(null)
    const phone = useOnboardingStore.getState().runtime.phone
    useOnboardingStore.getState().updatePhone(phone)
    navigateToStep(1)
  }

  const goBack = () => {
    if (currentStep > firstNavigableStep) navigateToStep((currentStep - 1) as OnboardingStep)
  }

  // The single verb for leaving a setup — from the header, the ready-vendor floor, and
  // the two dead-end notices. It signs out, because that is the only honest thing "start
  // over" can do: assignment is one-way, so there is no clean slate to hand back. Signing
  // out abandons this browser's draft; signing back in on the same number rebuilds it
  // from the authoritative account catalog. It cancels any in-flight save first so a
  // pending request cannot race the sign-out.
  const confirmStartOver = () => requestConfirmation({
    title: 'Start over?',
    description:
      'You will be signed out. Your saved details are safe.',
    confirmLabel: 'Start over',
    tone: 'danger',
    onConfirm: () => {
      cancelActiveRequest()
      void logout()
    },
  })

  const stepMeta = currentStep === 10 && storeIsSubmitted
    ? {
        ...ONBOARDING_STEPS[9],
        title: 'Your store',
        description: storeIsApproved ? 'Share your store link.' : 'Submitted for review. You can still add categories and products.',
      }
    : ONBOARDING_STEPS[currentStep - 1]
  const stepDescription = stepMeta.description.replace('{categoryLimit}', String(categoryLimit))
  // Step 9's approval note applies only to unfinished setup, not published-store editing.
  const saveNote = !stepMeta.saveNote || !catalogUnlocked ? null
    : currentStep === 9 ? (liveApi && !storeIsSubmitted ? stepMeta.saveNote : null)
      : writesReachAccount(catalogSource) ? stepMeta.saveNote : null
  // A submitted store needs no further setup whatever the local draft says:
  // `storeSubmission` comes from the account, so "Complete setup" has nothing to do.
  const setupNeedsNoFurtherAction =
    storeIsSubmitted || (publicationState === 'prototype-complete' && completedSteps.includes(10))
  // Whether the Step 10 action writes to the account (live submission) or saves a private
  // in-browser preview (demo or sample). Mirrors the branch in `handleCatalogContinue`, so
  // the button label, the confirmation, and the actual effect can never disagree.
  const step10SubmitsToAccount = writesReachAccount(catalogSource) && access.state === 'ready'
  const stepSavesInPlace = savesInPlace(currentStep, storeIsSubmitted, storeIsApproved)
  // "Review readiness" promises a check that only means something before submission.
  const continueLabel = currentStep === 1 ? 'Send OTP'
    : currentStep === 2 ? 'Verify & continue'
      // Approved size and branding edits save without moving on.
      : stepSavesInPlace ? 'Save changes'
      // A submitted store only writes on the additive catalog steps; everywhere else
      // Continue is pure navigation, so the label must not promise a save.
      : storeIsSubmitted ? (isAdditiveCatalogStep(currentStep, storeIsApproved) ? 'Save and continue' : 'Continue')
        // Revisiting an earlier step: saving returns to where the vendor came from, and
        // with nothing to save the action only moves on.
        : returnStep !== null && currentStep < returnStep
          ? (nothingToSave && !attentionSteps.includes(currentStep) ? 'Continue' : 'Save changes')
        : currentStep === 9 ? 'Review readiness'
          // Live submits for administrator review; demo/sample only saves a private preview.
          : currentStep === 10 ? (step10SubmitsToAccount ? 'Submit for review' : 'Save private preview')
            : 'Continue'
  const sampleCatalogFallback = catalogPolicy.canSwitchTo('sample')
    ? requestSampleCatalog
    : undefined
  const moveMobileTab = (view: 'form' | 'preview') => {
    setMobileView(view)
    window.setTimeout(() => document.getElementById(`onboarding-${view}-tab`)?.focus(), 0)
  }
  const stepperProps = { currentStep, completedSteps, furthestVisitedStep, firstNavigableStep, catalogAdditiveOpen: storeIsSubmitted, storeIsApproved, attentionSteps }

  // A live, signed-in step from 3 on shows its form only once what it needs has loaded.
  const accountReadsApply = liveApi && access.state === 'ready' && catalogUnlocked && currentStep >= 3
  const accountState = !accountReadsApply ? 'loaded'
    // Every step's reads depend on the context, so none is usable without it.
    : loadView.context === 'failed' ? 'failed'
      // A sample draft has no account copy to wait for.
      : catalogSource !== 'account' ? 'loaded'
        : stepLoadState(currentStep, { submitted: storeIsSubmitted, approved: storeIsApproved, resources: loadView.resources, units: loadView.units })
  const stepState = !accountReadsApply || catalogSource !== 'account'
    ? accountState
    // TEMP(onboarding-progress-reset): the landed step's loader stays until its step is settled.
    : loadView.correcting === currentStep ? 'loading'
      : waitsForFirstList(accountState, currentStep, loadView)
  const contextPending = liveApi && access.state === 'ready' && (loadView.context === 'idle' || loadView.context === 'loading')

  if (!persistenceInitialized || contextPending) {
    // One gate for both reads. Painting between them shows Step 3 to a vendor whose
    // account puts them on Step 9, and then moves the form under them.
    return (
      <div className="onboarding-shell grid h-full min-h-0 place-items-center">
        <PageLoader label={persistenceInitialized ? 'Restoring your setup' : 'Restoring browser draft'} />
      </div>
    )
  }

  return (
    <div className="onboarding-shell flex h-full min-h-0 flex-col overflow-hidden text-[var(--ob-ink)] [contain:paint]">
      <div className="min-h-0 flex-1 overflow-hidden px-[var(--ob-gutter)]">
        <div className="ob-grid mx-auto w-full max-w-[var(--ob-measure)]">
          <div className="flex min-h-0 min-w-0 flex-col">
            <div className="my-1.5 grid shrink-0 grid-cols-2 gap-1 rounded-xl border border-[var(--ob-line)] bg-[var(--ob-canvas)] p-1 min-[900px]:hidden" role="tablist" aria-label="Onboarding view">
              <button id="onboarding-form-tab" type="button" role="tab" tabIndex={mobileView === 'form' ? 0 : -1} aria-controls="onboarding-form-panel" aria-selected={mobileView === 'form'} onClick={() => setMobileView('form')} onKeyDown={(event) => { if (event.key === 'ArrowRight') { event.preventDefault(); moveMobileTab('preview') } }} className={cn(MOBILE_TAB, mobileView === 'form' && MOBILE_TAB_ACTIVE)}>Set up</button>
              <button id="onboarding-preview-tab" type="button" role="tab" tabIndex={mobileView === 'preview' ? 0 : -1} aria-controls="onboarding-preview-panel" aria-selected={mobileView === 'preview'} onClick={() => setMobileView('preview')} onKeyDown={(event) => { if (event.key === 'ArrowLeft') { event.preventDefault(); moveMobileTab('form') } }} className={cn(MOBILE_TAB, mobileView === 'preview' && MOBILE_TAB_ACTIVE)}><EyeIcon className={cn('size-4', mobileView === 'preview' && 'text-[var(--ob-brand-ink)]')} /> Your shop</button>
            </div>

            <div className="min-h-0 flex-1">
              <main id="onboarding-form-panel" role="tabpanel" aria-labelledby="onboarding-form-tab" className={cn('h-full min-h-0 min-w-0', mobileView === 'preview' ? 'hidden min-[900px]:block' : 'block')}>
                <section className="flex h-full min-h-0 flex-col">
                  {/* The stepper, status and footer reserve the form's scrollbar gutter, so all
                      four rows share one right edge. The 8px overhang is room for the stepper's glow. */}
                  <div className="-mx-2 shrink-0 overflow-hidden px-2 [scrollbar-gutter:stable]">
                    {/* One hairline closes the navigation chrome, with or without a status row. */}
                    <div className="border-b border-[var(--ob-line)]">
                      <OnboardingStepper {...stepperProps} onNavigate={navigateToStep} />
                      {currentStep >= 3 && currentStep < 10 && (!liveApi || storeIsSubmitted) ? (
                        <OnboardingStatus demo={!liveApi} submitted={storeIsSubmitted} approved={storeIsApproved} />
                      ) : null}
                    </div>
                  </div>

                  <div ref={formScrollRef} id="onboarding-form-scroll" className="@container/onboarding-form -mx-1 min-h-0 flex-1 scroll-pb-6 overflow-y-auto overscroll-contain px-1 pt-2.5 pb-8 [scrollbar-gutter:stable] min-[900px]:pt-3">
                    <div className="w-full">
                      <WizardStepHeader identityStep={identityStep} headingRef={headingRef} stepMeta={stepMeta} stepDescription={stepDescription} currentStep={currentStep} busy={busy} onChangePhone={changeOtpPhone} storeIsSubmitted={storeIsSubmitted} catalogPolicy={catalogPolicy} catalogSource={catalogSource} requestSampleCatalog={requestSampleCatalog} requestLiveCatalog={requestLiveCatalog} catalogUnlocked={catalogUnlocked} confirmStartOver={confirmStartOver} />

                      <div>
                        {persistenceStatus === 'unavailable' ? <p role="status" className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-300">Browser recovery unavailable. This session continues in memory.</p> : null}

                        {/* Keyed on the step so each one arrives rather than swapping in place. */}
                        <div key={currentStep} className="ob-step-enter mt-3.5">
                          <WizardStepContent
                            currentStep={currentStep} identitySettled={identitySettled} issues={issues} inlineIssues={inlineIssues} busy={busy} statusMessage={statusMessage}
                            onContinue={() => void handleContinue()} onResend={resendOtp} catalogUnlocked={catalogUnlocked} storeIsSubmitted={storeIsSubmitted} storeIsApproved={storeIsApproved}
                            contextError={contextError} access={access} onSelectVendor={selectVendor} onSignOut={confirmStartOver} stepState={stepState} catalogSource={catalogSource}
                            loadView={loadView} entryRef={entryRef} catalogPolicy={catalogPolicy} onUseSample={sampleCatalogFallback} confirm={requestConfirmation}
                            attentionSteps={attentionSteps} stepSavesInPlace={stepSavesInPlace} onGoToStep={navigateToStep} submitsToAccount={step10SubmitsToAccount}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Content fades out above the footer rule. It takes no height, and reserving the
                      gutter keeps it off the form's scrollbar. */}
                  {currentStep >= 3 ? <div aria-hidden="true" className="pointer-events-none relative z-20 -mx-1 -mt-5 h-5 shrink-0 overflow-hidden [scrollbar-gutter:stable]">
                    <div className="h-full bg-linear-to-t from-[var(--ob-canvas-base)] to-transparent" />
                  </div> : null}

                  {currentStep >= 3 ? <div className="-mx-1 shrink-0 overflow-hidden px-1 [scrollbar-gutter:stable]">
                    <div className="flex w-full flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-[var(--ob-line)] py-2.5">
                      {saveNote ? (
                        <p className="flex min-w-0 basis-full items-start gap-1.5 text-xs leading-5 text-pretty text-[var(--ob-ink-soft)] sm:mr-auto sm:basis-0 sm:grow">
                          <InfoIcon className="mt-[3px] size-3.5 shrink-0 text-[var(--ob-brand-ink)]" aria-hidden="true" />
                          <span>{saveNote}</span>
                        </p>
                      ) : null}
                      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
                        {currentStep > firstNavigableStep ? <Button variant="outline" className="border-[var(--ob-line)] bg-[var(--ob-sheet)] text-[var(--ob-ink-soft)] duration-150 hover:border-[var(--ob-brand)]/40 hover:bg-[var(--ob-sheet)] hover:text-[var(--ob-ink)] focus-visible:border-[var(--ob-line)] focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)] focus-visible:outline-solid motion-reduce:transition-none dark:border-[var(--ob-line)] dark:bg-[var(--ob-sheet)] dark:hover:bg-[var(--ob-sheet)]" disabled={busy} onClick={goBack}><ArrowLeftIcon /> Back</Button> : null}
                        {!(currentStep === 10 && setupNeedsNoFurtherAction) && !(currentStep >= 3 && !catalogUnlocked) && !(currentStep <= 2 && identitySettled) ? <Button className="h-11 px-4 sm:min-w-48 sm:px-6" disabled={stepState !== 'loaded'} pending={busy} onClick={() => void handleContinue()}>{continueLabel}{!busy ? <ArrowRightIcon /> : null}</Button> : null}
                      </div>
                    </div>
                  </div> : null}
                </section>
              </main>
              <PhonePreviewStage accountParts={accountParts} id="onboarding-preview-panel" labelledBy="onboarding-preview-tab" className={cn('h-full min-[900px]:hidden', mobileView === 'form' ? 'hidden' : 'flex')} />
            </div>
          </div>

          {/* The stage's side padding hangs outside its track, so the phone can fill the track.
              Everything aligns to the end: a short window makes the phone narrower than the track,
              and its right edge must stay on the workspace's. When the stage scrolls, the negative
              margin (content width less track) gives back what a classic scrollbar takes; the wider
              right padding is room for both. */}
          <PhonePreviewStage accountParts={accountParts} className="-mr-7 -ml-4 hidden h-full items-end justify-center-safe pr-7 *:mr-[calc(100%-var(--ob-preview-track))] min-[900px]:flex" />
        </div>
      </div>

      <OnboardingSummaryBar accountParts={accountParts} />

      <ConfirmDialog {...confirmState} onOpenChange={(open) => setConfirmState((current) => ({ ...current, open }))} />
    </div>
  )
}
