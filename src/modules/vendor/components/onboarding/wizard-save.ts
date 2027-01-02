import { useOnboardingFeedback } from './onboarding-feedback'
import { getErrorMessage, vendorOnboardingService } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { useOnboardingDraftSession } from '../../hooks/use-onboarding-draft-session'
import { invalidateOnboardingResources, setOnboardingResource } from '../../lib/onboarding-resource-cache'
import { checkoutBaselines, loadAccountResource } from '../../lib/onboarding-resume'
import {
  GO_LIVE_RESOURCES,
  isLivePersistedStep,
  persistStep,
  savedResources,
  stepErrorField,
  stepSaveFingerprint,
  stepsSavedTogether,
  writesReachAccount,
} from '../../lib/onboarding-sync'
import { checkoutWriteInput, isAccountStep, pendingSteps, stepSnapshot, type SavedBaselines } from '../../lib/onboarding-progress'
import { catalogDependencyGaps, stepAfterCatalogSave, stepsNeedingAttention } from '../../lib/onboarding-catalog-dependencies'
import { savedCatalogAfterSave, stepSaveDraft } from '../../lib/onboarding-saved-catalog'
import { ImageSaveError } from '../../lib/onboarding-images'
import { savePendingUpiQr, UpiQrSaveError } from '../../lib/onboarding-upi-qr'
import { normalizeDraftSlug } from '../../lib/onboarding-validation'
import { loadVendorContext } from '../../lib/vendor-context-cache'
import { useOnboardingStore } from '../../store/onboarding-store'
import type { OnboardingStep } from '../../types/onboarding'
import type { RequestConfirmation } from './StepPrimitives'
import { type OnboardingState, savedAndUnchanged, catalogStepIssues, submittedStepIsReadOnly, savesInPlace } from './wizard-helpers'
import { dropWrittenAccountData, type AccountEntry, type RevalidationOutcome } from './wizard-account-entry'
import type { WizardRequest } from './wizard-request'
import type { RefObject } from 'react'
import type { ShowIssues } from './wizard-issues'

/**
 * The primary action on Steps 3-10: validate, read the account again when the write calls for
 * it, save the step (or submit the store) and move on.
 */
export function createCatalogContinue({
  access,
  storeIsSubmitted,
  storeIsApproved,
  entryRef,
  savedStepRef,
  setContextError,
  wizardRequest,
  showIssues,
  requestConfirmation,
  navigateToStep,
  feedback,
  completeStep,
  completePrototype,
  setStoreSubmission,
  recordAssignment,
  recordCreatedEntry,
  recordSavedBaselines,
  settleStep9Changes,
  markStep9Unsaved,
  attentionSteps,
}: {
  access: ReturnType<typeof useOnboardingDraftSession>['access']
  storeIsSubmitted: boolean
  storeIsApproved: boolean
  entryRef: RefObject<AccountEntry | null>
  savedStepRef: RefObject<Partial<Record<OnboardingStep, string>>>
  setContextError: (message: string | null) => void
  wizardRequest: WizardRequest
  showIssues: ShowIssues
  requestConfirmation: RequestConfirmation
  navigateToStep: (step: OnboardingStep) => void
  feedback: ReturnType<typeof useOnboardingFeedback>
  completeStep: OnboardingState['completeStep']
  completePrototype: OnboardingState['completePrototype']
  setStoreSubmission: OnboardingState['setStoreSubmission']
  recordAssignment: OnboardingState['recordAssignment']
  recordCreatedEntry: OnboardingState['recordCreatedEntry']
  recordSavedBaselines: OnboardingState['recordSavedBaselines']
  settleStep9Changes: OnboardingState['settleStep9Changes']
  markStep9Unsaved: OnboardingState['markStep9Unsaved']
  /** Done catalog steps with missing work: pressing their primary action still saves. */
  attentionSteps: OnboardingStep[]
}) {
  const { setStatusMessage, beginRequest, requestIsCurrent, finishRequest } = wizardRequest

  /** A chosen business type is saved only after a fresh read shows the store is not submitted. */
  const savesType = (state: OnboardingState) => state.draft.currentStep === 3 && !catalogStepIssues(state).length

  /**
   * Whether a press of the step's primary action must first read the account again: it writes,
   * and it saves a business type or the page has been away since this visit read what the write
   * is built from. Demo mode, sample drafts, read-only steps and saves with nothing to write
   * never do.
   */
  const needsRevalidation = () => {
    const state = useOnboardingStore.getState()
    const step = state.draft.currentStep
    const entry = entryRef.current
    if (!entry || access.state !== 'ready' || !writesReachAccount(state.draft.catalogSource)) return false
    const writes = step === 10
      ? !storeIsSubmitted
      : !submittedStepIsReadOnly(step, storeIsSubmitted, storeIsApproved) && !savedAndUnchanged(state, step)
    return writes && (savesType(state) || entry.isStale(step))
  }

  /**
   * Read again what the write is built from and merge it silently, as on entry. A failed read
   * keeps the input and stops the write with the step's own error; pressing again retries.
   * The `current` outcome when the write may go ahead on what the draft now holds, else `null`.
   */
  const revalidateBeforeWrite = async (): Promise<Extract<RevalidationOutcome, { kind: 'current' }> | null> => {
    const entry = entryRef.current
    const state = useOnboardingStore.getState()
    const step = state.draft.currentStep
    if (!entry) return null
    const controller = beginRequest()
    if (step !== 10) setStatusMessage('Saving to your store…')
    try {
      const outcome = await entry.revalidate(step, { freshContext: savesType(state) })
      if (!requestIsCurrent(controller, step)) return null
      setStatusMessage(null)
      if (outcome.kind === 'failed') {
        const fallback = step === 10 ? 'Could not submit your store. Please try again.' : 'Could not save this step. Please try again.'
        showIssues([{ step, field: stepErrorField(step), message: getErrorMessage(outcome.error, fallback) }])
      }
      return outcome.kind === 'current' ? outcome : null
    } finally {
      finishRequest(controller)
    }
  }

  /** One step's account write, recording each part as it lands. */
  const writeStep = (
    step: OnboardingStep,
    vendorId: string,
    input: { draft: OnboardingState['draft']; runtime: OnboardingState['runtime'] },
    signal: AbortSignal,
    isCurrent: () => boolean,
  ) => persistStep(step, vendorId, input.draft, input.runtime, (assignment) => {
    if (isCurrent()) recordAssignment(assignment)
  }, recordCreatedEntry, useOnboardingStore.getState().accountCatalog.skuIds, {
    signal,
    isCurrent,
    onUploaded: (kind, file, url) => {
      if (!isCurrent()) return
      useOnboardingStore.getState().recordUploadedImage(kind, file, url)
      setOnboardingResource(vendorId, kind, url)
      entryRef.current?.recordImage(kind, url)
    },
    onUploadedQr: (file, url) => {
      if (!isCurrent()) return
      useOnboardingStore.getState().recordUploadedUpiQr(file, url)
    },
  })

  const persistenceCheck = (controller: AbortController, step: OnboardingStep, vendorId: string) =>
    () => requestIsCurrent(controller, step)
      && useAuthStore.getState().user?.vendorId === vendorId
      && useOnboardingStore.getState().draftOwnerId === vendorId

  /** Part of the step may have landed, so it no longer matches anything known. */
  const forgetFailedSave = (step: OnboardingStep, vendorId: string) => {
    if (step === 3 || step === 9) dropWrittenAccountData(vendorId, savedResources(step))
    // Step 4 and 5 saves are diffed against the cached read, so a retry reads afresh.
    if (step === 4 || step === 5) invalidateOnboardingResources(vendorId, savedResources(step))
    for (const sharing of stepsSavedTogether(step)) delete savedStepRef.current[sharing]
    if (isAccountStep(step)) recordSavedBaselines({ [step]: undefined })
    // Nothing else marks a Step 9 change held in runtime alone, such as a WhatsApp number.
    if (step === 9 && useOnboardingStore.getState().draftOwnerId === vendorId) markStep9Unsaved()
  }

  /**
   * Save Step 9's unsaved store details on the way to submission. Returns whether submission
   * may go ahead.
   */
  const saveStoreDetails = async (vendorId: string, controller: AbortController): Promise<boolean> => {
    const { draft, runtime } = useOnboardingStore.getState()
    const isCurrent = persistenceCheck(controller, 10, vendorId)
    setStatusMessage('Saving store details…')
    try {
      await writeStep(9, vendorId, { draft, runtime }, controller.signal, isCurrent)
    } catch (error) {
      forgetFailedSave(9, vendorId)
      if (!isCurrent()) return false
      setStatusMessage(null)
      const message = error instanceof ImageSaveError
        ? error.issues.map((issue) => issue.message).join(' ')
        : getErrorMessage(error, 'Could not save your store details. Please try again.')
      showIssues([{ step: 10, field: 'store-name', message }])
      return false
    }
    dropWrittenAccountData(vendorId, savedResources(9))
    if (!isCurrent()) return false
    const latest = useOnboardingStore.getState()
    const fingerprint = stepSaveFingerprint(9, latest.draft, latest.runtime)
    if (fingerprint) savedStepRef.current[9] = fingerprint
    settleStep9Changes(stepSnapshot(9, draft, runtime))
    return true
  }

  /**
   * The one-way live submission, run only after the Step 10 confirmation is accepted.
   *
   * Kept separate from the Continue handler so the confirmation's `onConfirm` performs the
   * existing submission exactly once, and cancelling never touches the account.
   */
  const submitStoreForReview = async (slug: string) => {
    // The live branch only opens the confirmation with a ready session, but re-checking
    // keeps the vendorId narrowing local to this function.
    if (access.state !== 'ready') return
    const controller = beginRequest()
    try {
      if (pendingSteps(useOnboardingStore.getState()).includes(9)
        && !(await saveStoreDetails(access.vendorId, controller))) return
      setStatusMessage('Submitting your store for review…')
      try {
        await vendorOnboardingService.goLive(access.vendorId)
      } catch (error) {
        if (!requestIsCurrent(controller, 10)) return
        setStatusMessage(null)
        showIssues([
          {
            step: 10,
            field: 'store-name',
            message: getErrorMessage(error, 'Could not submit your store. Please try again.'),
          },
        ])
        return
      }

      // The account just changed, even if local navigation stopped tracking this
      // request while it was in flight. Never let a stale cache hide the submission.
      dropWrittenAccountData(access.vendorId, GO_LIVE_RESOURCES)
      // Do not let a late response attach the previous vendor's state to a new session.
      if (useAuthStore.getState().user?.vendorId !== access.vendorId) return
      // The successful account action is enough to establish submission. Details stay
      // unknown until the read-back below, but a failed status read must not make the
      // submitted store writable again.
      setStoreSubmission({
        storeIdentifier: null,
        approvalStatus: null,
        vendorStatus: null,
      })

      // Past this point the store is submitted. The read-back only refines what is
      // shown, so its failure must never be reported as a failed submission — that
      // wording sends the vendor back to press submit again on a store that is already
      // submitted.
      if (!requestIsCurrent(controller, 10)) return
      try {
        // Submission activates the vendor but approval is a separate admin step, so the
        // real state is read back rather than assumed — through the shared context cache,
        // so the dashboard this leads to reuses it instead of reading it again.
        const context = await loadVendorContext(
          access.vendorId,
          (id) => vendorOnboardingService.getVendorContext(id),
        )
        if (!requestIsCurrent(controller, 10)) return
        setStoreSubmission({
          storeIdentifier: context.storeIdentifier,
          approvalStatus: context.approvalStatus,
          vendorStatus: context.vendorStatus,
        })
      } catch {
        if (!requestIsCurrent(controller, 10)) return
        setContextError(
          'Your store was submitted. We could not load its latest status just now — reload to see it.',
        )
      }
      setStatusMessage(null)
      completePrototype(slug)
    } finally {
      finishRequest(controller)
    }
  }

  const handleCatalogContinue = async () => {
    const start = useOnboardingStore.getState()
    const startStep = start.draft.currentStep
    // Judged as the button was labelled: a re-read below must not change what this press does.
    const onlyMovesOn = !storeIsSubmitted && start.returnStep !== null && startStep < start.returnStep
      && savedAndUnchanged(start, startStep) && !attentionSteps.includes(startStep)
    let typeSaved = false
    if (needsRevalidation()) {
      const outcome = await revalidateBeforeWrite()
      if (!outcome || useOnboardingStore.getState().draft.currentStep !== startStep) return
      typeSaved = outcome.typeSaved === true
    }
    const state = useOnboardingStore.getState()
    const { draft, runtime } = state
    if (draft.currentStep === 10) {
      const nextIssues = catalogStepIssues(state)
      if (nextIssues.length) return showIssues(nextIssues, catalogStepIssues)

      const slug = normalizeDraftSlug(draft.storefront.storeName || draft.business.businessName)
      // Sample mode is gated here for the same reason Steps 3-9 gate on it: its IDs are
      // synthetic and nothing behind them was ever written. Without this, activation would
      // submit a real vendor account from a wizard the UI is presenting as sample data. Demo
      // mode lands here too: both take the private in-browser preview path, with no
      // administrator review to confirm first.
      if (!writesReachAccount(draft.catalogSource) || access.state !== 'ready') {
        if (pendingSteps(state).includes(9)) settleStep9Changes()
        completePrototype(slug)
        return
      }

      // Live: submission is a one-way request for review that locks setup, so a deliberate
      // confirmation stands between readiness passing and the account write.
      requestConfirmation({
        title: 'Submit your store for review?',
        description:
          (pendingSteps(state).includes(9) ? 'Your unsaved store details will be saved first. ' : '') +
          'MithraDirect reviews your store before any decision is made. While it is under review your setup is read-only — you can still add more categories and products, but everything else stays locked until the review is done.',
        confirmLabel: 'Submit for review',
        onConfirm: () => void (async () => {
          // The page may have been away while the confirmation was open.
          if (needsRevalidation()) {
            if (!(await revalidateBeforeWrite())) return
            const issues = catalogStepIssues(useOnboardingStore.getState())
            if (issues.length) return showIssues(issues, catalogStepIssues)
          }
          await submitStoreForReview(slug)
        })(),
      })
      return
    }
    // Catalog growth still saves after submission; new sizes require real approval.
    // Locked steps are pure navigation and must not validate or write existing settings.
    if (submittedStepIsReadOnly(draft.currentStep, storeIsSubmitted, storeIsApproved)) {
      navigateToStep((draft.currentStep + 1) as OnboardingStep)
      return
    }

    const nextIssues = catalogStepIssues(state)
    if (nextIssues.length) return showIssues(nextIssues, catalogStepIssues)

    const step = draft.currentStep
    // The press read "Continue": nothing to write, so move one step on, keeping the return step.
    if (onlyMovesOn) {
      navigateToStep((step + 1) as OnboardingStep)
      return
    }
    const inPlace = savesInPlace(step, storeIsSubmitted, storeIsApproved)
    // A save from an earlier step returns to where the vendor came from, first stopping at
    // any catalog step it left with missing work; a first-time step moves on as usual. A
    // submitted store keeps its own rules.
    const nextStep = inPlace ? step : stepAfterCatalogSave(
      step,
      storeIsSubmitted ? null : state.returnStep,
      stepsNeedingAttention(catalogDependencyGaps(savedCatalogAfterSave(step, state)), draft.completedSteps, storeIsSubmitted, storeIsApproved),
    )
    // Started alongside this step's save, so the next step's account data is usually ready
    // when it opens. A failure is dropped from the cache and the step's own read retries it.
    // Units are left to the step that needs them. A save in place opens no next step.
    if (!inPlace && writesReachAccount(draft.catalogSource) && access.state === 'ready') {
      entryRef.current?.prefetchStep(nextStep)
    }
    const hasPendingImages = (step === 9 && Boolean(runtime.logoFile || runtime.bannerFile))
      || (step === 8 && Boolean(runtime.upiQrFile))
    // Sending a type another device already saved would move the account's progress back.
    const nothingToWrite = savedAndUnchanged(state, step) || (step === 3 && typeSaved)
    const reachesAccount =
      writesReachAccount(draft.catalogSource) &&
      isLivePersistedStep(step) &&
      access.state === 'ready'

    if (reachesAccount && !nothingToWrite && access.state === 'ready') {
      const controller = beginRequest()
      const persistenceIsCurrent = persistenceCheck(controller, step, access.vendorId)
      setStatusMessage('Saving to your store…')
      // Steps 7 and 8 share one full checkout write; it carries the other step's saved
      // values, so neither step's unsaved edits reach the account through the other.
      const sharesCheckout = step === 7 || step === 8
      try {
        const input = sharesCheckout
          ? await checkoutSaveInput(step, access.vendorId, draft, runtime)
          : { draft: stepSaveDraft(step, state), runtime }
        if (!persistenceIsCurrent()) return
        const fingerprint = stepSaveFingerprint(step, input.draft, input.runtime)
        const unchanged = !hasPendingImages && fingerprint !== null && savedStepRef.current[step] === fingerprint
        if (!unchanged) {
          // Each write reports what it put on the account, so a step that fails part way
          // still records the part that landed. SKU creates also reread their saved IDs.
          // Submitted stores reach this for categories/products and, once approved, sizes.
          // Known size IDs let Step 6 find switched-off sizes the account's size list omits.
          await writeStep(step, access.vendorId, input, controller.signal, persistenceIsCurrent)
          // This step is now on the account, so a cached read from before it is stale. The
          // open wizard keeps what it holds: the draft is now the account copy.
          dropWrittenAccountData(access.vendorId, savedResources(step))
          if (!persistenceIsCurrent()) return
          // Read after the save: minting authored entries rewrites their ids in the draft.
          const latest = useOnboardingStore.getState()
          const saved = sharesCheckout ? fingerprint : stepSaveFingerprint(step, stepSaveDraft(step, latest), latest.runtime)
          if (saved) for (const sharing of stepsSavedTogether(step)) savedStepRef.current[sharing] = saved
        }
        recordSavedStep(step, input)
        setStatusMessage(null)
      } catch (error) {
        forgetFailedSave(step, access.vendorId)
        if (!persistenceIsCurrent()) return
        setStatusMessage(null)
        // A failed write is never reported as local success.
        if (error instanceof ImageSaveError) {
          showIssues(error.issues, (latest) => error.issues.filter((issue) =>
            issue.field === 'store-logo-file'
              ? latest.runtime.logoFile === runtime.logoFile
              : latest.runtime.bannerFile === runtime.bannerFile))
          return
        }
        if (error instanceof UpiQrSaveError) {
          showIssues(error.issues, (latest) => error.issues.filter(() => latest.runtime.upiQrFile === runtime.upiQrFile))
          return
        }
        showIssues([
          {
            step,
            field: stepErrorField(step),
            message: getErrorMessage(error, 'Could not save this step. Please try again.'),
          },
        ])
        return
      } finally {
        finishRequest(controller)
      }
    } else if (!reachesAccount) {
      // Demo mode simulates the save, so the step's input counts as saved here too.
      if (step === 8 && runtime.upiQrFile) {
        try {
          await savePendingUpiQr(access.state === 'ready' ? access.vendorId : 'demo', draft, runtime, {
            onUploadedQr: (file, url) => useOnboardingStore.getState().recordUploadedUpiQr(file, url),
          })
        } catch (error) {
          if (error instanceof UpiQrSaveError) {
            showIssues(error.issues, (latest) => error.issues.filter(() => latest.runtime.upiQrFile === runtime.upiQrFile))
            return
          }
          throw error
        }
      }
      // A sample setup uploads nothing, so its chosen images would stay unsaved for good.
      if (step === 9) settleStep9Changes()
      else recordSavedStep(step, { draft, runtime: useOnboardingStore.getState().runtime })
    }

    completeStep(step, nextStep)
    if (inPlace) feedback.show('Changes saved.', 'success')
  }

  /**
   * What a Step 7 or 8 save sends: this step's input with the other step's saved values. If
   * those are unknown this visit, the account's checkout is read first.
   */
  const checkoutSaveInput = async (
    step: 7 | 8,
    vendorId: string,
    draft: OnboardingState['draft'],
    runtime: OnboardingState['runtime'],
  ) => {
    const known = checkoutWriteInput(step, draft, runtime, useOnboardingStore.getState().savedBaselines)
    if (known) return known
    invalidateOnboardingResources(vendorId, ['checkout'])
    const fromAccount = checkoutBaselines(await loadAccountResource(vendorId, 'checkout'))
    const sibling: SavedBaselines = step === 7 ? { 8: fromAccount[8] } : { 7: fromAccount[7] }
    if (useAuthStore.getState().user?.vendorId === vendorId) recordSavedBaselines(sibling)
    return checkoutWriteInput(step, draft, runtime, sibling)!
  }

  /**
   * The saved step's values become its baseline: what was sent, or, for catalog steps whose
   * save rewrites authored ids, the draft as it stands after the save.
   */
  const recordSavedStep = (
    step: OnboardingStep,
    sent: { draft: OnboardingState['draft']; runtime: OnboardingState['runtime'] },
  ) => {
    if (!isAccountStep(step)) return
    // Hidden picks under an unsaved parent were not sent, so they stay unsaved.
    const latest = useOnboardingStore.getState()
    const source = step >= 4 && step <= 6 ? { draft: stepSaveDraft(step, latest), runtime: latest.runtime } : sent
    recordSavedBaselines({ [step]: stepSnapshot(step, source.draft, source.runtime) })
  }

  return handleCatalogContinue
}
