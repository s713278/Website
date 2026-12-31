import {
  isApiError,
  isLiveApi,
  vendorOnboardingService,
  vendorProductIdByPlatformId,
  type CheckoutDeliveryInput,
  type CheckoutPaymentInput,
  type SkuCreateInput,
  type StorefrontConfigInput,
  type VendorCategoryRef,
  type VendorProductRef,
  type VendorSkuRef,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import type {
  CatalogSource,
  DraftCategory,
  DraftSku,
  OnboardingRuntimeState,
  OnboardingStep,
  SelectedProduct,
  VendorOnboardingDraftV1,
} from '../types/onboarding'
import type { OnboardingResource } from './onboarding-resume'
import { peekOnboardingResource } from './onboarding-resource-cache'
import { serverSkuIdOf } from './onboarding-sku-id'
import { assertImageSaveCurrent, savePendingImages, type ImageSaveOptions } from './onboarding-images'
import { savePendingUpiQr } from './onboarding-upi-qr'

/**
 * Steps written to the vendor account on Continue.
 *
 * Step 10 is absent because go-live is not a "save" — the wizard runs it explicitly
 * and then reconciles the returned approval state.
 */
export const LIVE_PERSISTED_STEPS: readonly OnboardingStep[] = [3, 4, 5, 6, 7, 8, 9]

export function isLivePersistedStep(step: OnboardingStep): boolean {
  return LIVE_PERSISTED_STEPS.includes(step)
}

/**
 * Whether what the vendor does now can reach their account at all.
 *
 * Demo mode has no backend, and the sample catalog carries synthetic IDs that are never
 * written to a real account. Both the Continue write and the steps that warn a choice is
 * permanent ask this, so a notice cannot claim a permanence that demo mode doesn't have.
 */
export function writesReachAccount(catalogSource: CatalogSource): boolean {
  return isLiveApi() && catalogSource === 'account'
}

/**
 * What a Continue on catalog Steps 4-6 would reconcile with the account: the catalog up to
 * and including that step, with its source. `null` for every other step.
 *
 * Saving those steps reads the account first (and Step 6 again after creating sizes), so a
 * Continue on a step the vendor did not change still cost two to three reads for no write.
 * The wizard records this after each save and resume and skips the save while it matches.
 * Earlier steps are included because they decide what a later step writes to, so a change
 * anywhere upstream makes the later step save again.
 */
export function catalogFingerprint(step: OnboardingStep, draft: VendorOnboardingDraftV1): string | null {
  if (step < 4 || step > 6) return null
  return JSON.stringify({
    source: draft.catalogSource,
    categories: draft.categories,
    products: step >= 5 ? draft.products : null,
    skus: step >= 6 ? draft.skus : null,
  })
}

/**
 * Fingerprints for the catalog steps a resumed draft took in full from the account.
 *
 * Only the steps before the one it opens on: the account's pointer says that one is not
 * finished, so its Continue still saves. When only some steps took the account copy
 * (`applied`), a step also needs it for itself and every catalog step before it, since its
 * fingerprint covers them all.
 */
export function resumedCatalogFingerprints(
  draft: VendorOnboardingDraftV1,
  furthestVisitedStep: OnboardingStep,
  applied?: ReadonlySet<OnboardingStep>,
): Partial<Record<OnboardingStep, string>> {
  const fingerprints: Partial<Record<OnboardingStep, string>> = {}
  for (const step of [4, 5, 6] as const) {
    const fingerprint = catalogFingerprint(step, draft)
    const fromAccount = !applied || ([3, 4, 5, 6] as const).every((chain) => chain > step || applied.has(chain))
    if (step < furthestVisitedStep && fromAccount && fingerprint) fingerprints[step] = fingerprint
  }
  return fingerprints
}

/**
 * What a Continue on any step would write, for the wizard's skip-unchanged check: the
 * catalog fingerprint on Steps 4-6, and the exact request bodies on Steps 7-9. `null` where
 * no save is skipped.
 *
 * Steps 7-9 are whole-record PUT/PATCH writes, so resending an identical body changes
 * nothing. Steps 7 and 8 send one shared payload and so share one fingerprint (see
 * `stepsSavedTogether`).
 */
export function stepSaveFingerprint(
  step: OnboardingStep,
  draft: VendorOnboardingDraftV1,
  runtime: OnboardingRuntimeState,
): string | null {
  if (step === 7 || step === 8) {
    return JSON.stringify({
      source: draft.catalogSource,
      delivery: toDeliveryInput(draft),
      payments: toPaymentInput(draft, runtime),
    })
  }
  if (step === 9) {
    return JSON.stringify({
      source: draft.catalogSource,
      storefront: toStorefrontInput(draft, runtime),
    })
  }
  return catalogFingerprint(step, draft)
}

/** Steps whose Continue sends the same write, so one save vouches for all of them. */
export function stepsSavedTogether(step: OnboardingStep): OnboardingStep[] {
  return step === 7 || step === 8 ? [7, 8] : [step]
}

/** The account resource a step's save writes, so only its cached read goes stale. */
export function savedResources(step: OnboardingStep): readonly OnboardingResource[] {
  if (step === 3) return ['profile']
  if (step === 9) return ['profile', 'storefront']
  if (step === 4) return ['categories']
  if (step === 5) return ['products']
  if (step === 6) return ['skus']
  if (step === 7 || step === 8) return ['checkout']
  return []
}

/** Go-live can change every account resource. */
export const GO_LIVE_RESOURCES: readonly OnboardingResource[] = [
  'profile', 'categories', 'products', 'skus', 'checkout', 'logo', 'banner', 'storefront',
]

/** Field to focus when a save for this step fails. */
export function stepErrorField(step: OnboardingStep): string {
  if (step === 3) return 'business-type'
  if (step === 4) return 'categories'
  if (step === 5) return 'products'
  if (step === 6) return 'skus'
  if (step === 7) return 'fulfillment'
  if (step === 8) return 'payments'
  return 'store-name'
}

/** What one successful write added to the vendor's account catalog. */
export type AccountAssignment = {
  categoryIds?: number[]
  productIds?: number[]
  skuIds?: number[]
  skuIdByDraftId?: Record<string, number>
}

/**
 * Told what reached the account, as each write lands.
 *
 * Reported per write rather than once per step because a step is not always one request:
 * products are assigned a category at a time, and a batch that fails must not discard
 * the evidence of the batches before it. Assignment is one-way, so anything reported
 * here can no longer be deselected.
 */
export type OnAssigned = (assignment: AccountAssignment) => void

/**
 * Removing a product is Admin/Customer_Care only — `PATCH /delete/products` returns
 * 403 for a vendor — so assignment is additive. Surfaced to the vendor rather than
 * silently doing nothing.
 */
export const PRODUCT_REMOVAL_UNSUPPORTED =
  'Products already added to your store cannot be removed here yet. Contact support to remove one.'

function toStorefrontInput(
  draft: VendorOnboardingDraftV1,
  runtime: OnboardingRuntimeState,
): StorefrontConfigInput {
  return {
    storeName: draft.storefront.storeName,
    tagline: draft.storefront.tagline,
    businessLocation: draft.storefront.businessLocation,
    instagram: draft.storefront.instagram,
    orderWhatsapp: runtime.orderWhatsapp,
    supportWhatsapp: runtime.supportWhatsapp,
    welcomeMessage: draft.storefront.welcomeMessage,
    announcementBar: draft.storefront.announcementBar,
    heroBadges: draft.storefront.heroBadges,
    trustStrip: draft.storefront.trustStrip,
    theme: {
      primaryColor: draft.storefront.primaryColor,
      accentColor: draft.storefront.accentColor,
      backgroundColor: draft.storefront.backgroundColor,
      textColor: draft.storefront.textColor,
      fontFamily: draft.storefront.fontFamily,
      buttonShape: draft.storefront.buttonShape,
      cardStyle: draft.storefront.cardStyle,
      themePreset: draft.storefront.themePreset,
    },
    uploadedLogoUrl: runtime.savedLogoUrl,
    uploadedBannerUrl: runtime.savedBannerUrl,
  }
}

function toDeliveryInput(draft: VendorOnboardingDraftV1): CheckoutDeliveryInput {
  const d = draft.delivery
  return {
    fulfillmentType: d.fulfillmentType,
    schedulingStrategy: d.schedulingStrategy,
    fixedWindow: d.fixedWindow,
    customerSelectDate: d.customerSelectDate,
    predefinedDays: { days: d.predefinedDays.days, maxOrdersPerDay: d.predefinedDays.maxOrdersPerDay },
    instant: d.instant,
    shippingStrategy: d.shippingStrategy,
    shipping: {
      charge: d.shipping.charge,
      freeDeliveryThreshold: d.shipping.freeDeliveryThreshold,
    },
    slots: d.slots.map((slot) => ({ startTime: slot.startTime, endTime: slot.endTime })),
    consentTitle: d.consentTitle,
    consentText: d.consentText,
  }
}

function toPaymentInput(
  draft: VendorOnboardingDraftV1,
  runtime: OnboardingRuntimeState,
): CheckoutPaymentInput {
  return {
    options: draft.payments.map((option) => ({
      type: option.type,
      ...(option.label ? { label: option.label } : {}),
      enabled: option.enabled,
      isDefault: option.isDefault,
    })),
    details: runtime.paymentDetails,
  }
}

/**
 * Product-derived names are not part of a size's identity.
 */
function skuIdentity(
  vendorProductId: number,
  quantity: number | null,
  unit: string,
): string {
  return [
    vendorProductId,
    quantity ?? '',
    unit.trim().toLowerCase(),
  ].join('::')
}

export type SkuWritePlan = {
  creates: Array<{ sku: DraftSku; vendorProductId: number }>
  updates: Array<{ sku: DraftSku; existing: VendorSkuRef }>
  /** Server SKU IDs to delete. */
  deletes: number[]
}

/**
 * Reads omit per-size fulfillment flags. Resume uses these defaults; an explicit legacy
 * draft change still needs replacement because PATCH cannot carry it. Retry recovery
 * compares only readable fields. See docs/API_GAPS.md for this remaining limitation.
 */
const RESUMED_FULFILLMENT = { homeDelivery: true, storePickup: true } as const

/** Editable fields that can also be read back to confirm a saved size. */
function draftFingerprint(sku: DraftSku): string {
  return [
    sku.quantity ?? '',
    sku.unit.trim().toLowerCase(),
    sku.listPrice ?? '',
    sku.salePrice ?? '',
    sku.active,
  ].join('|')
}

function accountFingerprint(sku: VendorSkuRef): string {
  return [
    sku.quantity ?? '',
    sku.unit.trim().toLowerCase(),
    sku.listPrice ?? '',
    sku.salePrice ?? '',
    sku.isActive,
  ].join('|')
}

/**
 * Reconcile the draft's SKUs against the account's.
 *
 * Quantity, unit and availability use PATCH; prices use the price-record PUT. Product
 * details are inherited and must not cause a write. Only legacy fulfillment changes
 * retain the documented replacement path because those flags are absent from PATCH.
 *
 * SKUs belonging to a product that is not in the draft are left alone. A vendor cannot
 * unassign a product (403, Admin only), so that state means the account holds a product
 * the wizard is not showing — deleting its rows would destroy data the vendor never
 * asked to lose.
 */
export function planSkuWrites(
  draft: Pick<VendorOnboardingDraftV1, 'products' | 'skus'>,
  serverSkus: VendorSkuRef[],
  vendorProductIdByPlatform: Map<number, number>,
): SkuWritePlan {
  const draftSkus = draft.skus
  const creates: SkuWritePlan['creates'] = []
  const updates: SkuWritePlan['updates'] = []
  const deletes: number[] = []

  // Scoped to the products the wizard is showing, not to the SKUs it holds: removing a
  // product's last SKU still has to delete the account row.
  const draftProductIds = new Set(
    draft.products
      .map((product) => vendorProductIdByPlatform.get(product.id))
      .filter((id): id is number => id != null),
  )
  const serverById = new Map(serverSkus.map((sku) => [sku.skuId, sku]))
  const referencedServerIds = new Set(draftSkus.map((sku) => serverSkuIdOf(sku.id)))
  const serverByIdentity = new Map(
    serverSkus.map((sku) => [
      skuIdentity(sku.vendorProductId, sku.quantity, sku.unit),
      sku,
    ]),
  )
  const keptServerIds = new Set<number>()

  for (const sku of draftSkus) {
    if (sku.quantity == null || sku.listPrice == null || sku.salePrice == null) continue
    const vendorProductId = vendorProductIdByPlatform.get(sku.productId)
    if (!vendorProductId) {
      throw new Error(
        `“${sku.name}” could not be saved because its product is not in your store yet. Go back to Products and continue again.`,
      )
    }

    const serverId = serverSkuIdOf(sku.id)
    let existing = serverId == null ? undefined : serverById.get(serverId)
    let recoveredCreate = false
    if (existing && existing.vendorProductId !== vendorProductId) {
      throw new Error('This size belongs to a different product. Reload your sizes and try again.')
    }

    // Recognise replacements from older drafts and successful creates whose response
    // supplied no id. A local row may only adopt an identical, otherwise unclaimed row;
    // it must never take over an account SKU another draft row explicitly references.
    if (!existing) {
      const candidate = serverByIdentity.get(
        skuIdentity(vendorProductId, sku.quantity, sku.unit),
      )
      if (candidate && !keptServerIds.has(candidate.skuId) && !deletes.includes(candidate.skuId)
        && (serverId != null || (!referencedServerIds.has(candidate.skuId)
          && draftFingerprint(sku) === accountFingerprint(candidate)))) {
        existing = candidate
        recoveredCreate = true
      } else if (candidate && serverId == null && !referencedServerIds.has(candidate.skuId)
        && !keptServerIds.has(candidate.skuId) && !deletes.includes(candidate.skuId)) {
        throw new Error(`A ${sku.quantity} ${sku.unit} size is already saved for “${sku.name}”. Reload your sizes before editing it.`)
      }
    }

    if (!existing) {
      creates.push({ sku, vendorProductId })
      continue
    }
    const fulfillmentChanged = sku.homeDelivery !== RESUMED_FULFILLMENT.homeDelivery
      || sku.storePickup !== RESUMED_FULFILLMENT.storePickup
    // Recovery can compare only fields the read exposes. Replacing a matching create
    // merely because its fulfillment flags cannot be read would lose it on every retry.
    if (draftFingerprint(sku) === accountFingerprint(existing) && (recoveredCreate || !fulfillmentChanged)) {
      keptServerIds.add(existing.skuId)
      continue
    }
    if (fulfillmentChanged) {
      deletes.push(existing.skuId)
      creates.push({ sku, vendorProductId })
    } else {
      keptServerIds.add(existing.skuId)
      updates.push({ sku, existing })
    }
  }

  for (const sku of serverSkus) {
    if (keptServerIds.has(sku.skuId) || deletes.includes(sku.skuId)) continue
    // Only reconcile products the wizard is actually showing.
    if (!draftProductIds.has(sku.vendorProductId)) continue
    deletes.push(sku.skuId)
  }

  return { creates, updates, deletes }
}

/** A pending entry that was created in the platform catalog and given a positive id. */
export type CreatedCatalogEntry = {
  kind: 'category' | 'product'
  /** The reserved-band id the entry carried while pending. */
  pendingId: number
  /** The positive platform id the create returned. */
  platformId: number
}

/**
 * The pending entries a Continue on `step` must create in the platform catalog.
 *
 * Pure, and the same for demo and live: it reports what is authored-but-not-created, and the
 * caller decides whether to act on it. Only `pending` entries qualify — a sample fixture also
 * has a negative id but was never authored here, so it is never minted. Step 4 mints
 * categories, Step 5 mints products; every other step has nothing to create.
 */
export function planCatalogCreates(
  draft: Pick<VendorOnboardingDraftV1, 'categories' | 'products'>,
  step: OnboardingStep,
): { categories: DraftCategory[]; products: SelectedProduct[] } {
  return {
    categories: step === 4 ? draft.categories.filter((category) => category.pending === true) : [],
    products: step === 5 ? draft.products.filter((product) => product.pending === true) : [],
  }
}

function stripPending<T extends { pending?: true }>(entry: T): Omit<T, 'pending'> {
  const { pending: _pending, ...rest } = entry
  return rest
}

/**
 * Replace a pending entry's reserved-band id with the platform id its create returned, drop
 * `pending`, and follow the change through every draft-internal reference to it — a product's
 * `categoryId`, a SKU's `productId`. Pure, so the store and the write pipeline apply the same
 * remap: the store so a reload cannot re-mint, the pipeline so the assign that follows sends
 * the platform id and not the negative one.
 */
export function applyCreatedEntry(
  draft: VendorOnboardingDraftV1,
  entry: CreatedCatalogEntry,
): VendorOnboardingDraftV1 {
  if (entry.kind === 'category') {
    return {
      ...draft,
      categories: draft.categories.map((category) =>
        category.id === entry.pendingId
          ? stripPending({ ...category, id: entry.platformId })
          : category,
      ),
      products: draft.products.map((product) =>
        product.categoryId === entry.pendingId
          ? { ...product, categoryId: entry.platformId }
          : product,
      ),
    }
  }
  return {
    ...draft,
    products: draft.products.map((product) =>
      product.id === entry.pendingId
        ? stripPending({ ...product, id: entry.platformId })
        : product,
    ),
    skus: draft.skus.map((sku) =>
      sku.productId === entry.pendingId ? { ...sku, productId: entry.platformId } : sku,
    ),
  }
}

/** Told the positive id of each pending entry as it is created, before anything is assigned. */
export type OnCreated = (entry: CreatedCatalogEntry) => void

/**
 * Create a pending category in the platform catalog, recovering from a duplicate.
 *
 * A 409 means the platform already holds this category. Rather than trapping the vendor on
 * the step, the existing category is looked up by name and its id adopted —
 * the pending entry maps onto what is already there. Any other failure propagates.
 */
async function createPendingCategory(category: DraftCategory): Promise<number> {
  try {
    return await vendorOnboardingService.createCategory({
      name: category.name,
      description: category.description,
    })
  } catch (error) {
    if (!isApiError(error) || error.status !== 409) throw error
    const existingId = await findPlatformCategoryId(category.name)
    if (existingId == null) throw error
    return existingId
  }
}

async function findPlatformCategoryId(name: string): Promise<number | null> {
  const page = await vendorOnboardingService.getCategories({
    pageSize: 200,
  })
  const wanted = name.trim().toLowerCase()
  return page.items.find((category) => category.name.trim().toLowerCase() === wanted)?.id ?? null
}

/** Create a pending product under its (already platform) category. */
async function createPendingProduct(product: SelectedProduct): Promise<number> {
  const measurementUnitId = product.measurementId
  if (measurementUnitId == null) {
    throw new Error(
      `“${product.name}” could not be created because it has no measurement unit. Set one and continue again.`,
    )
  }
  if (!Number.isSafeInteger(product.categoryId) || product.categoryId <= 0) {
    throw new Error(
      `“${product.name}” could not be created because its category is not on the platform yet. Go back to Categories and continue again.`,
    )
  }
  return vendorOnboardingService.createProduct(product.categoryId, {
    name: product.name,
    measurementUnitId,
    description: product.description,
  })
}

/**
 * Mint each pending entry for `step`, recording its returned id before returning.
 *
 * Every create reports through `onCreated` — which records the id into the store draft — and
 * the same remap is folded into the returned working draft. Recording BEFORE the caller's
 * assign is the single most important ordering in the feature: a create that lands then an
 * assign that fails must leave one entry that a retry adopts, never a second undeletable copy.
 */
async function mintPendingEntries(
  draft: VendorOnboardingDraftV1,
  step: OnboardingStep,
  onCreated: OnCreated,
): Promise<VendorOnboardingDraftV1> {
  const plan = planCatalogCreates(draft, step)
  let working = draft
  for (const category of plan.categories) {
    const platformId = await createPendingCategory(category)
    const entry: CreatedCatalogEntry = { kind: 'category', pendingId: category.id, platformId }
    onCreated(entry)
    working = applyCreatedEntry(working, entry)
  }
  for (const product of plan.products) {
    const platformId = await createPendingProduct(product)
    const entry: CreatedCatalogEntry = { kind: 'product', pendingId: product.id, platformId }
    onCreated(entry)
    working = applyCreatedEntry(working, entry)
  }
  return working
}

/**
 * The platform categories to send on a category write: the draft's, minus the ones the
 * account already holds.
 *
 * `PATCH /v1/vendors/{id}/categories` is additive and answers 417 if any id in the body
 * is already assigned, failing the whole request — so re-sending a held id traps the
 * vendor on the step. An empty result means there is nothing new and the caller skips the
 * request entirely. Mirrors the account filter `persistProducts` already applies. See
 * docs/API_GAPS.md.
 */
export function categoriesToAssign(
  draftCategoryIds: number[],
  assignedPlatformCategoryIds: Iterable<number>,
): number[] {
  const assigned = new Set(assignedPlatformCategoryIds)
  return draftCategoryIds.filter((id) => !assigned.has(id))
}

/**
 * `cachedCategories` is this visit's current read of the account's categories, if it holds one
 * (`peekOnboardingResource`: none from before an away, and a Step 4 save, or a failed one,
 * clears it). Only Step 4 assigns categories, so it is what the account holds; without it the
 * save reads the account.
 */
async function persistCategories(
  vendorId: string,
  draft: VendorOnboardingDraftV1,
  onAssigned: OnAssigned,
  onCreated: OnCreated,
  cachedCategories: VendorCategoryRef[] | undefined,
  isCurrent: () => boolean,
): Promise<void> {
  // Author any pending categories first, recording their platform ids into the draft before
  // the assign below ever runs. The assign then works on positive ids only.
  const minted = await mintPendingEntries(draft, 4, (entry) => {
    assertStoreCurrent(isCurrent)
    onCreated(entry)
  })
  const existing = cachedCategories ?? await vendorOnboardingService.getVendorCategories(vendorId)
  assertStoreCurrent(isCurrent)
  const categoryIds = categoriesToAssign(
    minted.categories.map((category) => category.id),
    existing.map((category) => category.platformCategoryId),
  )
  // Nothing new to assign: skip the additive PATCH that would 417, and let Continue advance.
  if (!categoryIds.length) return
  await vendorOnboardingService.saveCategories(vendorId, categoryIds)
  assertStoreCurrent(isCurrent)
  onAssigned({ categoryIds })
}

type ProductPersistenceService = Pick<
  typeof vendorOnboardingService,
  'getVendorProducts' | 'assignProducts'
>

function assertStoreCurrent(isCurrent: () => boolean): void {
  if (!isCurrent()) {
    throw new Error('Your active store changed. Reopen setup for this store before saving.')
  }
}

/**
 * Whether the vendor signed in when this was called still is, with `vendorId` as their active
 * store: the owner check for a save made from a vendor's own setup.
 */
function signedInOwnerCheck(vendorId: string): () => boolean {
  const owner = useAuthStore.getState().user
  return () => {
    const current = useAuthStore.getState().user
    return owner != null && current?.id === owner.id && current?.vendorId === vendorId
  }
}

/**
 * `cachedProducts` stands in for a read of the account's products, as in `persistCategories`.
 *
 * `isCurrent` says whether the caller still works on this store. It defaults to the vendor signed
 * in when the save starts; a session without a vendor id (an administrator's) must supply its own.
 */
export async function persistProducts(
  vendorId: string,
  draft: VendorOnboardingDraftV1,
  onAssigned: OnAssigned,
  onCreated: OnCreated,
  service: ProductPersistenceService = vendorOnboardingService,
  cachedProducts?: VendorProductRef[],
  isCurrent: () => boolean = signedInOwnerCheck(vendorId),
): Promise<void> {
  // Author any pending products first, so their platform ids are recorded and assigned below.
  const minted = await mintPendingEntries(draft, 5, onCreated)
  const existing = cachedProducts ?? await service.getVendorProducts(vendorId)
  const assigned = new Set(existing.map((product) => product.platformProductId))

  // `category_id` here is the PLATFORM category, despite the endpoint description.
  const byCategory = new Map<number, number[]>()
  for (const product of minted.products) {
    if (assigned.has(product.id)) continue
    const bucket = byCategory.get(product.categoryId) ?? []
    bucket.push(product.id)
    byCategory.set(product.categoryId, bucket)
  }

  for (const [platformCategoryId, productIds] of byCategory) {
    await service.assignProducts(vendorId, platformCategoryId, productIds)
    // An assignment request cannot currently be aborted. If sign-out or a vendor switch
    // cleared the shared catalog while it was in flight, do not seed the next vendor's state.
    if (!isCurrent()) return
    // Reported here, not after the loop: a later category that fails leaves these on the
    // account all the same, and the vendor must not be offered them back.
    onAssigned({ productIds })
  }
}

type SkuPersistenceService = Pick<
  typeof vendorOnboardingService,
  | 'getVendorProducts' | 'getVendorSkus' | 'getVendorSku' | 'createSkus' | 'deleteSku'
  | 'updateSku' | 'updateSkuStatus' | 'updateSkuPrice'
>

/**
 * Request-level flags apply to every price entry, so only compatible sizes share a POST.
 *
 * Every size is created active: the SKU list omits switched-off sizes, so an inactive create
 * could never be confirmed by the re-read. A size meant to be off is switched off once its ID
 * is confirmed. See docs/API_GAPS.md.
 */
function groupSkuCreates(creates: SkuWritePlan['creates']) {
  const groups = new Map<string, { vendorProductId: number; input: SkuCreateInput }>()
  for (const { sku, vendorProductId } of creates) {
    if (sku.quantity == null || sku.listPrice == null || sku.salePrice == null) continue
    const key = [vendorProductId, sku.homeDelivery, sku.storePickup].join('|')
    let group = groups.get(key)
    if (!group) {
      group = {
        vendorProductId,
        input: {
          active: true,
          homeDelivery: sku.homeDelivery,
          storePickup: sku.storePickup,
          sizes: [],
        },
      }
      groups.set(key, group)
    }
    group.input.sizes.push({
      measurementType: sku.measurementType,
      unit: sku.unit,
      quantity: sku.quantity,
      listPrice: sku.listPrice,
      salePrice: sku.salePrice,
    })
  }
  return [...groups.values()]
}

/**
 * Saved sizes the SKU list leaves out, read one at a time by id.
 *
 * The list omits switched-off sizes (docs/API_GAPS.md), yet they still hold their quantity and
 * unit, so re-creating one fails. Any id the draft references or the visit already knew
 * (`knownSkuIds`) that the list lacks is read here: a draft size is then matched and updated
 * rather than re-created, and one the vendor removed can still be deleted. Only draft sizes
 * need their price record. A size that no longer exists is left out.
 */
async function readUnlistedSkus(
  vendorId: string,
  draftSkus: DraftSku[],
  knownSkuIds: readonly number[],
  listed: VendorSkuRef[],
  service: Pick<SkuPersistenceService, 'getVendorSku'>,
): Promise<VendorSkuRef[]> {
  const listedIds = new Set(listed.map((sku) => sku.skuId))
  const referenced = new Set(draftSkus.map((sku) => serverSkuIdOf(sku.id)).filter((id): id is number => id != null))
  const unlisted = [...new Set([...referenced, ...knownSkuIds])].filter((id) => !listedIds.has(id))
  const found = await Promise.all(unlisted.map((skuId) =>
    service.getVendorSku(vendorId, skuId, { withPrice: referenced.has(skuId) })))
  return found.filter((sku): sku is VendorSkuRef => sku != null)
}

const sameUnit = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * `knownSkuIds` are the account sizes this visit already knows, including switched-off ones
 * the SKU list no longer returns; see `readUnlistedSkus`.
 *
 * `cachedProducts` is this visit's read of the vendor's products, if it holds one. It stands in
 * for a fresh read when it maps every product the draft's sizes use. A product assigned since
 * is missing from it (a Step 5 save also clears it), so the save then reads the account.
 *
 * `isCurrent` is asked before every write, and the save fails once it answers false. It
 * defaults to the vendor signed in when the save starts; see `persistProducts`.
 */
export async function persistSkus(
  vendorId: string,
  draft: VendorOnboardingDraftV1,
  onAssigned: OnAssigned,
  service: SkuPersistenceService = vendorOnboardingService,
  knownSkuIds: readonly number[] = [],
  cachedProducts?: VendorProductRef[],
  isCurrent: () => boolean = signedInOwnerCheck(vendorId),
): Promise<void> {
  const assertOwner = () => assertStoreCurrent(isCurrent)
  assertOwner()
  const cachedIds = cachedProducts ? vendorProductIdByPlatformId(cachedProducts) : null
  const cacheCovers = cachedIds != null && [...draft.products.map((product) => product.id),
    ...draft.skus.map((sku) => sku.productId)].every((productId) => cachedIds.has(productId))
  const [vendorProductIds, listedSkus] = await Promise.all([
    cacheCovers ? cachedIds : service.getVendorProducts(vendorId).then(vendorProductIdByPlatformId),
    service.getVendorSkus(vendorId),
  ])
  assertOwner()
  const unlistedSkus = await readUnlistedSkus(vendorId, draft.skus, knownSkuIds, listedSkus, service)
  assertOwner()
  const serverSkus = [...listedSkus, ...unlistedSkus]
  const plan = planSkuWrites(draft, serverSkus, vendorProductIds)
  for (const { sku, existing } of plan.updates) {
    if ((sku.listPrice !== existing.listPrice || sku.salePrice !== existing.salePrice) && existing.priceId == null) {
      throw new Error(`The price record for “${sku.name}” is missing. Reload your sizes and try again.`)
    }
  }

  // Explicit removals and legacy fulfillment replacements free their size before writes.
  for (const skuId of plan.deletes) {
    assertOwner()
    await service.deleteSku(vendorId, skuId)
  }

  for (const { sku, existing } of plan.updates) {
    assertOwner()
    if (sku.quantity == null || sku.listPrice == null || sku.salePrice == null) continue
    if (sku.quantity !== existing.quantity || !sameUnit(sku.unit, existing.unit)) {
      await service.updateSku(vendorId, existing.skuId, {
        quantity: sku.quantity, unit: sku.unit, active: sku.active,
      })
    } else if (sku.active !== existing.isActive) {
      await service.updateSkuStatus(vendorId, existing.skuId, sku.active)
    }
    if ((sku.listPrice !== existing.listPrice || sku.salePrice !== existing.salePrice) && existing.priceId != null) {
      assertOwner()
      await service.updateSkuPrice(existing.skuId, existing.priceId, {
        listPrice: sku.listPrice, salePrice: sku.salePrice,
      })
    }
  }

  for (const { input, vendorProductId } of groupSkuCreates(plan.creates)) {
    assertOwner()
    try {
      await service.createSkus(vendorId, input, vendorProductId)
    } catch (error) {
      // A 417 here is almost always a duplicate the plan could not see: a switched-off size the
      // list omits and this visit never knew. The backend copy names no size. See docs/API_GAPS.md.
      if (!isApiError(error) || error.status !== 417) throw error
      const name = plan.creates.find((create) => create.vendorProductId === vendorProductId)?.sku.name
      throw new Error(`“${name}” may already have one of these sizes, possibly switched off. Try a different quantity or unit.`, { cause: error })
    }
  }

  // Report the account's current SKU identity so cumulative size capacity stays right for
  // the rest of the visit. A create names its ids only in a message string and returns no
  // price ids (docs/API_GAPS.md), so the set is re-read once writes have landed; when nothing
  // changed, the entry read already had it.
  // Sizes can be deleted, so this replaces rather than grows the retained set.
  assertOwner()
  const finalSkus = plan.creates.length || plan.deletes.length
    ? await service.getVendorSkus(vendorId)
    : listedSkus
  assertOwner()
  const finalByIdentity = new Map(finalSkus.map((sku) => [
    skuIdentity(sku.vendorProductId, sku.quantity, sku.unit), sku.skuId,
  ]))
  // A switched-off size is missing from the list but still on the account, so the sizes read
  // by id and those updated here stay known unless this save deleted them.
  const finalIds = new Set([
    ...finalSkus.map((sku) => sku.skuId),
    ...unlistedSkus.map((sku) => sku.skuId),
    ...plan.updates.map(({ existing }) => existing.skuId),
  ].filter((skuId) => !plan.deletes.includes(skuId)))
  const updatedIds = new Map(plan.updates.map(({ sku, existing }) => [sku.id, existing.skuId]))
  const skuIdByDraftId: Record<string, number> = {}
  for (const sku of draft.skus) {
    const vendorProductId = vendorProductIds.get(sku.productId)
    const previousId = serverSkuIdOf(sku.id)
    const savedId = updatedIds.get(sku.id)
      ?? (previousId != null && finalIds.has(previousId) ? previousId : undefined)
      ?? (vendorProductId == null ? undefined : finalByIdentity.get(skuIdentity(vendorProductId, sku.quantity, sku.unit)))
    if (savedId != null) skuIdByDraftId[sku.id] = savedId
  }
  onAssigned({ skuIds: [...finalIds], skuIdByDraftId })
  // Reported first, so a failure here leaves a bound, active size that a retry switches off.
  for (const { sku } of plan.creates) {
    const savedId = skuIdByDraftId[sku.id]
    if (sku.active || savedId == null) continue
    assertOwner()
    await service.updateSkuStatus(vendorId, savedId, false)
  }
  if (plan.creates.some(({ sku }) => skuIdByDraftId[sku.id] == null)) {
    throw new Error('We could not confirm every new size was saved. Try saving again.')
  }
}

/**
 * Persist one step to the vendor account. Throws on failure so the caller keeps the
 * vendor on the step — a failed write must never be reported as local success.
 *
 * `onAssigned` is called as each write lands, including on the way to a failure. Step 5 stops
 * reporting if its vendor is no longer active, so an unabortable response cannot cross account
 * state. The callback is required so a new call site cannot drop assignment evidence silently.
 *
 * `onCreated` records each authored entry's platform id into the draft before it is
 * assigned; it is required for the same reason — dropping it would risk a duplicate mint.
 *
 * `isCurrent` is the owner check for Steps 3 to 8; Step 9 uses `imageOptions.isCurrent`. It
 * defaults to `signedInOwnerCheck`: the vendor signed in when the save starts, on that store.
 */
export async function persistStep(
  step: OnboardingStep,
  vendorId: string,
  draft: VendorOnboardingDraftV1,
  runtime: OnboardingRuntimeState,
  onAssigned: OnAssigned,
  onCreated: OnCreated,
  knownSkuIds: readonly number[] = [],
  imageOptions: ImageSaveOptions = {},
  isCurrent?: () => boolean,
): Promise<void> {
  // Taken before any await, so it remembers who started the save.
  const current = isCurrent ?? signedInOwnerCheck(vendorId)
  if (step === 3) {
    const businessType = draft.business.businessType
    if (!businessType) return
    // `name` holds the exact backend `type` value, not a display label.
    await vendorOnboardingService.saveBusinessType(vendorId, { businessType: businessType.name })
    assertStoreCurrent(current)
    return
  }

  // Category and product writes only ever assign (PATCH is additive; a vendor cannot
  // unassign — 403, Admin only). Sizes reconcile the draft against the account. A store under
  // review never persists Step 6; an approved store does, as in setup.
  // Each is diffed against this visit's current read when it holds one.
  if (step === 4) {
    return persistCategories(vendorId, draft, onAssigned, onCreated,
      peekOnboardingResource(vendorId, 'categories')?.value, current)
  }
  if (step === 5) {
    return persistProducts(vendorId, draft, onAssigned, onCreated, vendorOnboardingService,
      peekOnboardingResource(vendorId, 'products')?.value, current)
  }
  if (step === 6) {
    return persistSkus(vendorId, draft, onAssigned, vendorOnboardingService, knownSkuIds,
      peekOnboardingResource(vendorId, 'products')?.value, current)
  }

  // Steps 7 and 8 share one payload, and payment_options replaces the existing set,
  // so both always send the complete current configuration. Step 8 uploads a pending QR
  // first; the PUT omits `qr_code` and the backend keeps the uploaded image.
  if (step === 7 || step === 8) {
    if (step === 8) {
      await savePendingUpiQr(vendorId, draft, runtime, imageOptions)
      assertStoreCurrent(current)
    }
    await vendorOnboardingService.saveCheckoutOptions(
      vendorId,
      toDeliveryInput(draft),
      toPaymentInput(draft, runtime),
    )
    assertStoreCurrent(current)
    // The first QR upload can auto-create PRE_PAID; read the saved checkout back.
    if (step === 8) await vendorOnboardingService.getCheckoutOptions(vendorId)
    assertStoreCurrent(current)
    return
  }

  if (step === 9) {
    const images = await savePendingImages(vendorId, runtime, imageOptions)
    assertImageSaveCurrent(imageOptions)
    // The storefront PUT carries the store name, for an approved store as in setup. Step 9 never
    // sends the Step 3 business-type PATCH: it resets onboarding to Step 3, which resumed
    // vendors on Step 4 (QA, 10 Nov 2026).
    await vendorOnboardingService.saveStorefront(vendorId, toStorefrontInput(draft, {
      ...runtime, savedLogoUrl: images.logo, savedBannerUrl: images.banner,
    }))
    assertImageSaveCurrent(imageOptions)
  }
}
