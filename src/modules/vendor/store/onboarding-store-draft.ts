import { createEmptyOnboardingDraft, createEmptyRuntimeState } from '../data/onboarding-defaults'
import { ACCOUNT_STEPS, draftMatchesBaseline, stepSnapshot } from '../lib/onboarding-progress'
import type {
  OnboardingPersistenceStatus,
  OnboardingStep,
  VendorOnboardingDraftV1,
} from '../types/onboarding'
import { accountCatalogSlice, EMPTY_ACCOUNT_CATALOG } from './onboarding-store-catalog'
import type { OnboardingStore } from './onboarding-store-types'

export function constrainVisitedStep(
  furthestVisitedStep: OnboardingStep,
  invalidateFrom: OnboardingStep | undefined,
): OnboardingStep {
  return invalidateFrom && invalidateFrom < 3
    ? Math.min(furthestVisitedStep, invalidateFrom) as OnboardingStep
    : furthestVisitedStep
}

/**
 * What an edit made from `from` undoes. Only the identity steps reset progress: a new phone
 * number is a new session. Setup progress is the account's, so a Steps 3-9 edit leaves it,
 * and only retires a demo's finished private preview, which no longer matches the draft.
 */
export function invalidateDraft(
  draft: VendorOnboardingDraftV1,
  from: OnboardingStep | undefined,
): VendorOnboardingDraftV1 {
  if (!from) return draft
  const publication = from <= 9 && draft.publication.state !== 'draft'
    ? { state: 'draft' as const, draftSlug: null, completedAt: null }
    : draft.publication
  if (from >= 3) return publication === draft.publication ? draft : { ...draft, publication }
  const completedSteps = draft.completedSteps.some((step) => step >= from)
    ? draft.completedSteps.filter((step) => step < from)
    : draft.completedSteps
  const currentStep = Math.min(draft.currentStep, from) as OnboardingStep

  if (
    completedSteps === draft.completedSteps &&
    publication === draft.publication &&
    currentStep === draft.currentStep
  ) return draft
  return { ...draft, currentStep, completedSteps, publication }
}

export const NO_RUNTIME = createEmptyRuntimeState()

/**
 * The edited set after an edit made from `origin`, judged per step whose section the edit
 * touched. With a saved baseline the answer is simply whether the section now differs from
 * it, so changing a step back leaves it unedited. Without one the origin step is added, and
 * another rewritten step (a category toggle drops products and sizes) only if its account
 * data was loaded this visit or it was already edited, and only if it changed by value: an
 * unloaded section takes the account copy when it loads.
 */
export function editedAfterUpdate(
  state: Pick<OnboardingStore, 'draft' | 'editedSteps' | 'loadedSteps' | 'savedBaselines'>,
  updated: VendorOnboardingDraftV1,
  origin: OnboardingStep,
): OnboardingStep[] {
  const next = ACCOUNT_STEPS.filter((step) => {
    const was = state.editedSteps.includes(step)
    const before = Object.values(stepSnapshot(step, state.draft, NO_RUNTIME))
    const after = Object.values(stepSnapshot(step, updated, NO_RUNTIME))
    const touched = before.some((part, index) => part !== after[index])
    if (step !== origin && !touched) return was
    const matches = draftMatchesBaseline(step, updated, state.savedBaselines)
    if (matches !== null) return !matches
    if (step === origin) return true
    if (was || !state.loadedSteps.includes(step)) return was
    return JSON.stringify(before) !== JSON.stringify(after)
  })
  const same = next.length === state.editedSteps.length && next.every((step, index) => step === state.editedSteps[index])
  return same ? state.editedSteps : next
}

/** Draft state with nothing restored. Ownership is carried through deliberately. */
export function emptyDraftState(
  ownerId: string | null,
  persistenceStatus: OnboardingPersistenceStatus,
  recoveryMessage: string | null,
): Partial<OnboardingStore> {
  return {
    draft: createEmptyOnboardingDraft(),
    runtime: createEmptyRuntimeState(),
    furthestVisitedStep: 1,
    previewSnapshot: null,
    previewRestored: false,
    persistenceInitialized: true,
    persistenceStatus,
    persistenceRevision: 0,
    persistenceUpdatedAt: null,
    recoveryMessage,
    storeSubmission: null,
    catalogPreview: null,
    ...accountCatalogSlice(EMPTY_ACCOUNT_CATALOG),
    draftOwnerId: ownerId,
    editedSteps: [],
    fieldEdits: {},
    heldEdits: {},
    loadedSteps: [],
    savedBaselines: {},
    returnStep: null,
  }
}
