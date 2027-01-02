import type { StoreApi } from 'zustand/vanilla'
import type { BusinessTypeReference, VendorCatalogPreview } from '@/shared/api'
import type { MeasurementCatalog } from '../lib/onboarding-measurement'
import type { AccountAssignment, CreatedCatalogEntry } from '../lib/onboarding-sync'
import type { SavedBaselines, StepSnapshots } from '../lib/onboarding-progress'
import type { FieldEdits, HeldEdits } from '../lib/onboarding-draft-merge'
import type {
  StoreSubmission,
  LocalPreviewSnapshotV1,
  OnboardingPersistenceStatus,
  OnboardingRuntimeState,
  OnboardingStep,
  VendorOnboardingDraftV1,
} from '../types/onboarding'

export type ImageKind = 'logo' | 'banner'

export type AccountCatalog = {
  categoryIds: number[]
  productIds: number[]
  skuIds: number[]
  /** The backend's size usage, kept so `unlistedSkuCount` stays right whichever arrives first. */
  skuUsage?: number | null
  /** Backend usage can include inactive sizes omitted from the account list. */
  unlistedSkuCount?: number
}

export type OnboardingStore = {
  draft: VendorOnboardingDraftV1
  runtime: OnboardingRuntimeState
  furthestVisitedStep: OnboardingStep
  previewSnapshot: LocalPreviewSnapshotV1 | null
  previewRestored: boolean
  persistenceInitialized: boolean
  persistenceStatus: OnboardingPersistenceStatus
  persistenceRevision: number
  persistenceUpdatedAt: string | null
  recoveryMessage: string | null
  /** Vendor the current draft belongs to; `null` before verification. */
  draftOwnerId: string | null
  /**
   * Steps 3-9 whose part of the draft holds edits that have not reached the vendor account
   * (sorted, unique). Persisted with the draft.
   *
   * A step leaves the set when it is saved (or, in demo, when its save is simulated), and
   * when an edit brings it back to its saved baseline; the whole set clears when a resume
   * rebuilds the draft from the account. The wizard re-reads the account on entry and takes
   * its copy for every step not in the set, so the account stays the record and a stale local
   * copy cannot outlive one visit. It never decides progress: see `pendingSteps` for what is
   * unsaved and the account's `next_step` for what is done.
   */
  editedSteps: OnboardingStep[]
  /**
   * The edited steps' unsaved fields: when each was last edited and, when known, the saved
   * value its edit started from (see `onboarding-draft-merge.ts`). Persisted with the draft;
   * a page load puts saved steps' recorded saved values back, entry reads merge the rest with
   * the account field by field, and another tab's newer draft is merged with them the same
   * way. Never holds a private payment or contact value.
   */
  fieldEdits: FieldEdits
  /**
   * Stored edits this page load set aside to show saved values (`restoreSavedValues`). In
   * memory only: written back with the draft, so another tab that still has them open never
   * takes this load for a save or an undo, until this tab edits the field, saves its step or
   * takes in another tab's draft.
   */
  heldEdits: HeldEdits
  /**
   * Each step's last saved values this visit, from an account read or a confirmed (or demo
   * simulated) save. In memory only, never persisted: Step 8's carry private payment details.
   * The wizard resets it on entry.
   */
  savedBaselines: SavedBaselines
  /** Merge in saved values for the given steps. */
  recordSavedBaselines: (baselines: SavedBaselines) => void
  resetSavedBaselines: () => void
  /**
   * The step a save returns to after the vendor went back to an earlier one (see
   * `returnStepAfterMove`). In memory only: an entry or reload opens the account's step.
   */
  returnStep: OnboardingStep | null
  /**
   * Steps 3-9 whose account data was read in this wizard visit. In memory only, never
   * persisted: every entry re-reads the account, so the wizard resets it on entry, on a
   * change of vendor and while there is no ready session, then sets it from what that read
   * returned. It lives here, not in the wizard, because `updateDraft` needs it: an edit
   * marks a downstream step it rewrote as edited only if that step was loaded (or already
   * edited) — an unloaded step takes the account copy when it loads instead.
   */
  loadedSteps: OnboardingStep[]
  setLoadedSteps: (steps: OnboardingStep[]) => void
  /** Attribute the draft to the signed-in vendor, discarding anything owned by another. */
  setDraftOwner: (ownerId: string | null) => void
  /** Explicit sign-out: the vendor is done with this browser's draft. */
  abandonDraft: () => void
  /** Live plan limit from vendor context; falls back to the configured default. */
  categoryLimit: number
  setCategoryLimit: (limit: number | null) => void
  /** Live product cap from vendor context; falls back to the configured default. */
  productLimit: number
  setProductLimit: (limit: number | null) => void
  /** Live size (SKU) cap from vendor context; falls back to the configured default. */
  skuLimit: number
  setSkuLimit: (limit: number | null) => void
  /**
   * Platform measurement catalog for Step 6 units. Defaults to the sample catalog so demo
   * mode and a failed live fetch still offer real units; the entry read replaces it.
   */
  measurementCatalog: MeasurementCatalog
  setMeasurementCatalog: (catalog: MeasurementCatalog) => void
  /** Authoritative catalog for Step 5 metadata; unlike Step 6, it never uses a live-read fallback. */
  productMeasurementCatalog: MeasurementCatalog
  setProductMeasurementCatalog: (catalog: MeasurementCatalog) => void
  /** Account-confirmed store submission; not persisted. */
  storeSubmission: StoreSubmission | null
  setStoreSubmission: (submission: StoreSubmission | null) => void
  /**
   * The context's catalog summary, for the phone preview only: it shows a catalog step the
   * visit has not read. Never applied to the draft. Not persisted.
   */
  catalogPreview: VendorCatalogPreview | null
  setCatalogPreview: (preview: VendorCatalogPreview | null) => void
  /**
   * Platform IDs already assigned on the vendor's account, and the account's own SKU ids.
   *
   * Category and product assignment is additive for a vendor — there is no un-assign
   * they are allowed to call — so those ids cannot be taken back off the store, and the
   * wizard must not offer to. Sizes are different: they can be deleted, so `skuIds` is the
   * authoritative current set rather than a growing one. All three are the account totals
   * the cumulative catalog limits are checked against. Not persisted: it describes the
   * account, not the draft.
   */
  accountCatalog: AccountCatalog
  /**
   * Partial: each field given replaces that field, and the rest stand, because the wizard
   * reads categories, products, sizes and usage separately and applies each as it lands.
   */
  setAccountCatalog: (catalog: {
    categoryIds?: number[]
    productIds?: number[]
    skuIds?: number[]
    skuUsage?: number | null
  }) => void
  /** Whether the account already holds this platform category. */
  isCategoryAssigned: (categoryId: number) => boolean
  /** Whether the account already holds this platform product. */
  isProductAssigned: (productId: number) => boolean
  /**
   * Record what a successful write left on the account, so the cumulative limits and the
   * assignment predicates stay right for the rest of the visit without a re-read.
   *
   * Categories and products are additive, so their ids only grow. Sizes can be deleted, so
   * a reported `skuIds` is the authoritative current set and replaces what was there. The
   * account is still re-read on entry, and that read stays the reconciliation.
   */
  recordAssignment: (assignment: AccountAssignment) => void
  /**
   * Author a category into the draft that does not exist in the platform catalog yet.
   *
   * It is minted into the reserved pending band so its negative id can carry draft-internal
   * references until Continue creates it for real. Returns the minted id.
   */
  addPendingCategory: (input: {
    name: string
    description?: string | null
  }) => number
  /** Author a product into the draft under a category, minted into the pending band. */
  addPendingProduct: (input: {
    name: string
    categoryId: number
    measurementId: number | null
    measurementName?: string | null
    description?: string | null
  }) => number
  /**
   * Remove a still-pending category or product by id, cascading to its dependents. It never
   * reached the platform, so this is a pure draft edit — nothing is left behind and no
   * request is made. A non-pending id is ignored.
   */
  removePendingEntry: (id: number) => void
  /**
   * Change how a still-pending product is measured. Only a pending product can change:
   * once Continue creates it, its measurement belongs to the platform catalog.
   */
  setPendingProductMeasurement: (
    id: number,
    measurement: { measurementId: number; measurementName: string },
  ) => void
  /**
   * Record the platform id a create returned, replacing the pending id and dropping `pending`.
   *
   * Flushed to storage immediately so a reload after a create but before its assign cannot
   * mint the entry a second time.
   */
  recordCreatedEntry: (entry: CreatedCatalogEntry) => void
  initializePersistence: (ownerId: string | null) => void
  flushPersistence: () => void
  updateDraft: (
    updater: (draft: VendorOnboardingDraftV1) => VendorOnboardingDraftV1,
    invalidateFrom?: OnboardingStep,
  ) => void
  /**
   * Switch the Step 3 business type alone; the catalog does not depend on it. Refused,
   * changing nothing, once the store is submitted; returns whether the draft now holds
   * `businessType`.
   */
  changeBusinessType: (businessType: BusinessTypeReference) => boolean
  updateRuntime: (patch: Partial<OnboardingRuntimeState>, invalidateFrom?: OnboardingStep) => void
  updatePhone: (phone: string) => void
  setImage: (kind: ImageKind, file: File | null, url: string | null) => void
  restoreImage: (kind: ImageKind, url: string | null) => void
  recordUploadedImage: (kind: ImageKind, file: File, url: string) => void
  setUpiQr: (file: File | null, url: string | null) => void
  restoreUpiQr: (url: string | null) => void
  recordUploadedUpiQr: (file: File, url: string) => void
  /**
   * Record `step` as saved and open `nextStep`. A saved step's input is no longer unsaved,
   * whether the save reached the account or was simulated in demo mode, which has no account
   * read that could take its place.
   */
  completeStep: (step: OnboardingStep, nextStep: OnboardingStep) => void
  goToStep: (step: OnboardingStep) => void
  completePrototype: (draftSlug: string) => void
  /**
   * Put Step 9 back to its saved values and drop its chosen images. Does nothing unless
   * `canDiscardStep9`.
   */
  discardStep9Changes: () => void
  /**
   * Count Step 9 as saved without moving: `sent`, or the draft as it stands, becomes its saved
   * values. Chosen images count as the saved ones, which only a simulated save still holds.
   */
  settleStep9Changes: (sent?: StepSnapshots[9]) => void
  /** A Step 9 write failed part way: it stays unsaved until a save succeeds. */
  markStep9Unsaved: () => void
  /** Steps 1-2 already satisfied by an existing vendor session. */
  adoptVerifiedSession: (maskedPhone: string | null) => void
  /**
   * Replace the draft with what the vendor's account already holds. `frameApplied: false`
   * means account reads were merged into the draft: `edits`, when given, are the unsaved
   * fields left after the merge. A frame always sets position and progress from the account;
   * `editsKept` says unsaved steps kept their local copy, so the edited set stays and there
   * is no resume notice.
   */
  applyResumedDraft: (
    draft: VendorOnboardingDraftV1,
    furthestVisitedStep: OnboardingStep,
    runtime: Pick<OnboardingRuntimeState, 'paymentDetails'> & Partial<Pick<OnboardingRuntimeState, 'orderWhatsapp' | 'supportWhatsapp'>>,
    options?: { frameApplied?: boolean; editsKept?: boolean; edits?: FieldEdits },
  ) => void
  /** Session lost while the draft claimed a verified number — reopen Step 1. */
  revokeVerifiedSession: () => void
}

/**
 * Where a store keeps its draft. `localStorage` is a vendor's own setup: the browser draft,
 * shared between tabs and cleared by sign-out. `memory` belongs to whoever created it: it
 * never touches browser storage, other tabs or the sign-out cleanup, and goes with them.
 */
export type OnboardingPersistenceMode = 'localStorage' | 'memory'
export type OnboardingStoreApi = StoreApi<OnboardingStore>
