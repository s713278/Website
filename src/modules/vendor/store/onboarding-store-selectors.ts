import { isApprovalGranted } from '../lib/onboarding-account-status'
import {
  projectedCategoryTotal,
  projectedProductTotal,
  projectedSkuTotal,
} from '../lib/onboarding-catalog-limits'
import type { CatalogSource, StoreSubmission, VendorOnboardingDraftV1 } from '../types/onboarding'
import type { AccountCatalog } from './onboarding-store-types'

/** The catalog the vendor is choosing from. */
export function selectCatalogSource(
  state: { draft: Pick<VendorOnboardingDraftV1, 'catalogSource'> },
): CatalogSource {
  return state.draft.catalogSource
}

/** The category cap in effect for this vendor's subscription. */
export function selectCategoryLimit(state: { categoryLimit: number }): number {
  return state.categoryLimit
}

/** The product cap in effect for this vendor's subscription. */
export function selectProductLimit(state: { productLimit: number }): number {
  return state.productLimit
}

/** The size (SKU) cap in effect for this vendor's subscription. */
export function selectSkuLimit(state: { skuLimit: number }): number {
  return state.skuLimit
}

type CatalogLimitState = {
  draft: Pick<VendorOnboardingDraftV1, 'categories' | 'products' | 'skus'>
  accountCatalog: AccountCatalog
  categoryLimit: number
  productLimit: number
  skuLimit: number
}

/**
 * The projected account totals if this draft were saved — account usage plus what the
 * draft newly adds, deduped. These, not the draft counts, are what the limits gate, so a
 * draft-clearing path cannot reopen a fresh allowance on top of a full account.
 */
export function selectProjectedCategoryTotal(state: CatalogLimitState): number {
  return projectedCategoryTotal(
    state.accountCatalog.categoryIds,
    state.draft.categories.map((category) => category.id),
  )
}

export function selectProjectedProductTotal(state: CatalogLimitState): number {
  return projectedProductTotal(
    state.accountCatalog.productIds,
    state.draft.products.map((product) => product.id),
  )
}

export function selectProjectedSkuTotal(state: CatalogLimitState): number {
  return projectedSkuTotal(state.accountCatalog.skuIds, state.draft.skus, state.accountCatalog.unlistedSkuCount)
}

/** Whether the projected total is at or over the cap, so no further entry may be added. */
export function selectCategoryLimitReached(state: CatalogLimitState): boolean {
  return selectProjectedCategoryTotal(state) >= state.categoryLimit
}

export function selectProductLimitReached(state: CatalogLimitState): boolean {
  return selectProjectedProductTotal(state) >= state.productLimit
}

export function selectSkuLimitReached(state: CatalogLimitState): boolean {
  return selectProjectedSkuTotal(state) >= state.skuLimit
}

/** Which catalog source a switch would move to and back from. */
export type CatalogPolicy = {
  /** Whether the draft may move from its current catalog source to `target`. */
  canSwitchTo: (target: CatalogSource) => boolean
  /** Whether mounting a catalog-reference reader is allowed for the active transport. */
  referenceReadsAllowed: boolean
  /** Whether the catalog-source control that offers the sample catalog is rendered. */
  sampleControlVisible: boolean
  /** Whether the control that authors into the platform catalog is rendered. */
  createControlVisible: boolean
  /** Whether Continue is refused because the draft cannot reach an account from here. */
  continueBlocked: boolean
}

/**
 * The one answer to every question about which catalog controls appear and what they do.
 *
 * The transport is an explicit argument rather than read from `isLiveApi()` so the whole
 * rule is a pure function of state — testable without rendering, and unable to drift from
 * the catalog-source control the way six scattered `liveApi` reads in the wizard could.
 *
 * A live API has one catalog: the vendor's account. Sample data is synthetic, so it is
 * offered only in demo mode, and only until the business type step fixes the catalog its
 * IDs belong to. A draft that carried a sample source into a live deployment is refused at
 * Continue, because nothing behind those IDs was ever written to an account.
 */
export function selectCatalogPolicy(
  state: { draft: Pick<VendorOnboardingDraftV1, 'catalogSource' | 'completedSteps'> },
  { liveApi }: { liveApi: boolean },
): CatalogPolicy {
  const current = selectCatalogSource(state)
  const businessTypeStepComplete = state.draft.completedSteps.includes(3)
  return {
    canSwitchTo(target) {
      if (liveApi) return false
      if (target === current) return false
      return target === 'account' || !businessTypeStepComplete
    },
    // Demo mode must not contact the account catalog. Its sample data remains an explicit
    // choice rather than a silent fallback, so Step 3 waits until the vendor switches.
    referenceReadsAllowed: liveApi || current === 'sample',
    sampleControlVisible: !liveApi,
    createControlVisible: current === 'account',
    continueBlocked: liveApi && current === 'sample',
  }
}

/**
 * Enforce the catalog policy at the wizard's Continue boundary.
 *
 * Keeping the refusal here makes the branch observable without a DOM test runner while
 * leaving presentation of the refusal to the component.
 */
export function continueWithCatalogPolicy<BlockedResult, AllowedResult>(
  policy: Pick<CatalogPolicy, 'continueBlocked'>,
  branches: {
    blocked: () => BlockedResult
    allowed: () => AllowedResult
  },
): BlockedResult | AllowedResult {
  if (policy.continueBlocked) {
    return branches.blocked()
  }
  return branches.allowed()
}

/**
 * Whether the vendor has sent their store for review.
 *
 * Read from `storeSubmission`, which only the account read and the submit call ever
 * fill — never from `draft.publication`, which lives in this browser and says
 * `prototype-complete` after a demo-mode walk that reached no account at all.
 *
 * Submission is not approval. A store awaiting an administrator is still submitted, and
 * still cannot be changed, so this stays true for both.
 */
export function selectStoreIsSubmitted(state: { storeSubmission: StoreSubmission | null }): boolean {
  return state.storeSubmission !== null
}

export function selectStoreIsApproved(state: { storeSubmission: StoreSubmission | null }): boolean {
  return isApprovalGranted(state.storeSubmission?.approvalStatus ?? null)
}
