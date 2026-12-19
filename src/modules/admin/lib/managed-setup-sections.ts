import { administratorMessage } from '@/modules/admin/lib/managed-setup-copy'
import type { RequestConfirmation } from '@/modules/vendor/components/onboarding/StepPrimitives'
import { defaultUnitForMeasurement, type MeasurementCatalog } from '@/modules/vendor/lib/onboarding-measurement'
import { pendingSteps, type AccountStep } from '@/modules/vendor/lib/onboarding-progress'
import { stepSaveDraft } from '@/modules/vendor/lib/onboarding-saved-catalog'
import { isLocalSkuId } from '@/modules/vendor/lib/onboarding-sku-id'
import { approvedSizeIssues, validateStep } from '@/modules/vendor/lib/onboarding-validation'
import { selectStoreIsSubmitted, type OnboardingStore } from '@/modules/vendor/store/onboarding-store'
import { deriveStoreState, type StoreStateInput } from '@/modules/vendor/lib/store-state'
import type { DraftSku, ValidationIssue } from '@/modules/vendor/types/onboarding'

/** Every section's `?section=` value. The registry below declares each, and the page maps each to its screen. */
export type ManagedSetupSectionId = 'categories' | 'products' | 'sizes' | 'delivery' | 'payments'

/** The account reads a section can ask for. */
export type ManagedSetupResource = 'categories' | 'products' | 'skus' | 'checkout'

export type ManagedSetupSectionProps = {
  issues: ValidationIssue[]
  confirm: RequestConfirmation
  /** Mark entries an earlier edit left without a child they need. */
  markMissing: boolean
}

/** One section of Managed Setup. The workspace knows sections only through this. */
export type ManagedSetupSection = {
  /** Its `?section=` value. */
  id: ManagedSetupSectionId
  label: string
  description: (state: OnboardingStore) => string
  /** What saving does that cannot be undone here. */
  saveNote?: string
  /** How saving differs while the store has no checkout saved. */
  withoutCheckout?: {
    saveNote?: string
    /** The defaults shown can be saved as they are; until edited they are not unsaved work. */
    savesUntouched?: boolean
  }
  /** The setup step whose part of the draft it edits and saves. */
  step: AccountStep
  resources: readonly ManagedSetupResource[]
  usesMeasurements: boolean
  validate: (state: OnboardingStore) => ValidationIssue[]
  /** Whether the administrator has changed anything that is not saved. */
  isDirty: (state: OnboardingStore) => boolean
  /** Why the section is read-only for this store, or `null` when it can be edited. */
  lock: (store: StoreStateInput) => string | null
}

/**
 * Whether a submitted store still awaits approval, so live refuses a new size and what approval
 * waits on stays as submitted: `UNDER_REVIEW`, or
 * `SUSPENDED` for a store that would be under review were it not suspended. `null` for a store
 * setting up, rejected or approved. Approval is never assumed here.
 */
export function awaitingApproval(store: StoreStateInput): 'UNDER_REVIEW' | 'SUSPENDED' | null {
  const stateOf = (input: StoreStateInput) => deriveStoreState(input, { coercePendingApproval: false })
  const state = stateOf(store)
  if (state === 'UNDER_REVIEW') return state
  // Suspension outranks review in the store's state, so ask what it would be without it.
  return state === 'SUSPENDED' && stateOf({ ...store, vendorStatus: 'ACTIVE' }) === 'UNDER_REVIEW' ? state : null
}

function forAdministrator(issues: ValidationIssue[]): ValidationIssue[] {
  return issues.map((item) => ({ ...item, message: administratorMessage(item.message) }))
}

function validateCatalogStep(step: 4 | 5 | 6, state: OnboardingStore): ValidationIssue[] {
  const { runtime, categoryLimit, measurementCatalog, accountCatalog, productLimit, skuLimit } = state
  const limits = { maxProducts: productLimit, maxSkus: skuLimit, account: accountCatalog }
  // Only what the section shows and saves: picks under an unsaved parent wait for it.
  const draft = stepSaveDraft(step, state)
  return forAdministrator(step === 6 && selectStoreIsSubmitted(state)
    ? approvedSizeIssues(draft, limits, measurementCatalog)
    : validateStep(step, draft, runtime, categoryLimit, measurementCatalog, limits))
}

/** A size row nobody has filled in, such as the starter Sizes adds for a product without one. */
export function isUntouchedSize(sku: DraftSku, measurements: MeasurementCatalog): boolean {
  return isLocalSkuId(sku.id) && sku.active
    && sku.quantity === null && sku.listPrice === null && sku.salePrice === null
    && sku.unit === defaultUnitForMeasurement(sku.measurementType, measurements)
}

/** The parts of a size an administrator sets; the server fills in or renames the rest. */
const sizeKey = (sku: DraftSku) =>
  JSON.stringify([sku.id, sku.productId, sku.quantity, sku.unit, sku.listPrice, sku.salePrice, sku.active])

function sizesAreDirty(state: OnboardingStore): boolean {
  const saved = state.savedBaselines[6]
  if (!saved) return false
  const current = state.draft.skus.filter((sku) => !isUntouchedSize(sku, state.measurementCatalog))
  const savedKeys = new Set(saved.skus.map(sizeKey))
  return current.length !== savedKeys.size || current.some((sku) => !savedKeys.has(sizeKey(sku)))
}

const alwaysOpen = () => null

/** Read-only while a submitted store awaits approval. `subject` is plural. */
const lockedUntilApproved = (subject: string) => (store: StoreStateInput) => {
  const waiting = awaitingApproval(store)
  if (waiting === 'UNDER_REVIEW') return `${subject} are read-only while this store is under review. They unlock after approval.`
  return waiting === 'SUSPENDED'
    ? `${subject} are read-only while this suspended store awaits approval. They unlock after approval.`
    : null
}

export const MANAGED_SETUP_SECTIONS: readonly ManagedSetupSection[] = [
  {
    id: 'categories',
    label: 'Categories',
    description: (state) => `Choose the categories this store sells under. Its plan allows ${state.categoryLimit}.`,
    saveNote: 'Saved categories can’t be removed here.',
    step: 4,
    // Products too: the plan must have room for one in every category.
    resources: ['categories', 'products'],
    usesMeasurements: false,
    validate: (state) => validateCatalogStep(4, state),
    isDirty: (state) => pendingSteps(state).includes(4),
    lock: alwaysOpen,
  },
  {
    id: 'products',
    label: 'Products',
    description: () => 'Choose the products this store sells under its saved categories.',
    saveNote: 'Saved products can’t be removed here.',
    step: 5,
    resources: ['categories', 'products'],
    usesMeasurements: true,
    validate: (state) => validateCatalogStep(5, state),
    isDirty: (state) => pendingSteps(state).includes(5),
    lock: alwaysOpen,
  },
  {
    id: 'sizes',
    label: 'Sizes',
    description: () => 'Set sizes and prices for this store’s saved products. Every product needs one switched-on size.',
    step: 6,
    resources: ['categories', 'products', 'skus'],
    usesMeasurements: true,
    validate: (state) => validateCatalogStep(6, state),
    isDirty: sizesAreDirty,
    lock: lockedUntilApproved('Sizes and prices'),
  },
  {
    id: 'delivery',
    label: 'Delivery',
    description: () => 'Choose how customers receive this store’s orders.',
    withoutCheckout: { savesUntouched: true },
    step: 7,
    resources: ['checkout'],
    usesMeasurements: false,
    validate: (state) => forAdministrator(validateStep(7, state.draft, state.runtime)),
    isDirty: (state) => pendingSteps(state).includes(7),
    lock: lockedUntilApproved('Delivery settings'),
  },
  {
    id: 'payments',
    label: 'Payments',
    description: () => 'Choose how customers pay this store, and pick one default.',
    withoutCheckout: { saveNote: 'This store has no delivery settings saved yet, so saving payments also saves the default ones.' },
    step: 8,
    resources: ['checkout'],
    usesMeasurements: false,
    validate: (state) => forAdministrator(validateStep(8, state.draft, state.runtime)),
    isDirty: (state) => pendingSteps(state).includes(8),
    lock: lockedUntilApproved('Payment methods'),
  },
]

/** The section an address names; anything unknown opens the first. */
export function managedSetupSection(id: string | null): ManagedSetupSection {
  return MANAGED_SETUP_SECTIONS.find((section) => section.id === id) ?? MANAGED_SETUP_SECTIONS[0]
}
