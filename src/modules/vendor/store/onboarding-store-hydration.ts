import { createEmptyRuntimeState } from '../data/onboarding-defaults'
import {
  editedStepsOf,
  restoreSavedValues,
  withHeldEdits,
  withUnknownEdits,
  type FieldEdits,
} from '../lib/onboarding-draft-merge'
import {
  normalizeEditedSteps,
  reconcilePersistedDraft,
  restoredEditedSteps,
  toPersistedDraft,
  toPersistedEdits,
} from '../lib/onboarding-persistence'
import {
  ONBOARDING_DRAFT_VERSION,
  type VendorOnboardingDraftV1,
  type VendorOnboardingPersistedEnvelopeV1,
} from '../types/onboarding'
import type { OnboardingStore } from './onboarding-store-types'

function restorationMessage(draft: VendorOnboardingDraftV1): string {
  if (!draft.mobileVerified) {
    return 'Draft restored. Enter your WhatsApp number to continue.'
  }
  return 'Draft restored. Private contact and payment details, OTPs, and images are not saved.'
}

/**
 * An envelope's unsaved fields. A step it lists as edited without fields of its own (a draft
 * from before version 5) counts every field as edited with no known saved value.
 */
export function restoredFieldEdits(envelope: VendorOnboardingPersistedEnvelopeV1): FieldEdits {
  const edits = (envelope.edits ?? {}) as FieldEdits
  return withUnknownEdits(edits, normalizeEditedSteps([...restoredEditedSteps(envelope), ...editedStepsOf(edits)]))
}

/** The store state a stored envelope restores to. */
export function persistedEnvelopeState(
  envelope: VendorOnboardingPersistedEnvelopeV1,
): Partial<OnboardingStore> {
  const restored = reconcilePersistedDraft(envelope.draft, envelope.furthestVisitedStep)
  // A page load shows saved values, not unsaved edits of them (`restoreSavedValues`). The
  // steps saved are the draft's own record, before reconciling reopens the last ones.
  const { draft, edits: fieldEdits, held: heldEdits } = restoreSavedValues({
    draft: restored.draft,
    edits: restoredFieldEdits(envelope),
    savedSteps: envelope.draft.completedSteps,
  })
  return {
    draft,
    runtime: createEmptyRuntimeState(),
    draftOwnerId: envelope.ownerId,
    furthestVisitedStep: restored.furthestVisitedStep,
    previewSnapshot: envelope.previewSnapshot,
    previewRestored: Boolean(envelope.previewSnapshot),
    editedSteps: editedStepsOf(fieldEdits),
    fieldEdits,
    heldEdits,
    returnStep: null,
    persistenceInitialized: true,
    persistenceStatus: 'saved',
    persistenceRevision: envelope.revision,
    persistenceUpdatedAt: envelope.updatedAt,
    recoveryMessage: restorationMessage(restored.draft),
  }
}

/** The envelope that stores `state`, one revision on. */
export function toPersistedEnvelope(
  state: OnboardingStore,
  updatedAt: string,
): VendorOnboardingPersistedEnvelopeV1 {
  const stored = withHeldEdits(state.draft, withUnknownEdits(state.fieldEdits, state.editedSteps), state.heldEdits)
  return {
    version: ONBOARDING_DRAFT_VERSION,
    revision: state.persistenceRevision + 1,
    updatedAt,
    ownerId: state.draftOwnerId,
    furthestVisitedStep: state.furthestVisitedStep,
    editedSteps: state.editedSteps,
    edits: toPersistedEdits(stored.edits),
    draft: toPersistedDraft(stored.draft),
    previewSnapshot: state.previewSnapshot,
  }
}
