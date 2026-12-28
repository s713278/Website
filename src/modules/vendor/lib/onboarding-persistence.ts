import {
  ONBOARDING_CONFIG,
  ONBOARDING_DRAFT_VERSION,
  type DeliveryDraft,
  type DraftSku,
  type LocalPreviewSnapshotV1,
  type OnboardingStep,
  type PaymentOptionDraft,
  type PersistedOnboardingDraftV1,
  type SelectedProduct,
  type StorefrontBadgeDraft,
  type StorefrontDraft,
  type VendorOnboardingDraftV1,
  type VendorOnboardingPersistedEnvelopeV1,
  type DraftFieldEdit,
} from '../types/onboarding'
import { createEmptyOnboardingDraft } from '../data/onboarding-defaults'
import { clearOnboardingDraft, ONBOARDING_DRAFT_STORAGE_KEY } from './onboarding-draft-keys'
import { isDraftField, RESOURCE_FIELDS, type DraftField, type FieldEdits } from './onboarding-draft-merge'
import { isPendingId } from './onboarding-pending-id'

export { ONBOARDING_DRAFT_STORAGE_KEY } from './onboarding-draft-keys'

type UnknownRecord = Record<string, unknown>
type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number
  cancelIdleCallback?: (handle: number) => void
}

export type DraftReadResult =
  | { kind: 'empty' }
  | { kind: 'valid'; envelope: VendorOnboardingPersistedEnvelopeV1 }
  | { kind: 'corrupt' }
  | { kind: 'unavailable' }

const STEPS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
const FULFILLMENT_TYPES = new Set(['HOME_DELIVERY', 'STORE_PICKUP', 'BOTH'])
const SCHEDULING_STRATEGIES = new Set([
  'FIXED_WINDOW',
  'CUSTOMER_SELECT_DATE',
  'PREDEFINED_DAYS',
  'INSTANT',
])
const SHIPPING_STRATEGIES = new Set(['FLAT', 'ORDER_AMOUNT_THRESHOLD'])
const PAYMENT_TYPES = new Set(['PRE_PAID', 'CASH_ON_DELIVERY'])
const WEEKDAYS = new Set([
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
])
const THEME_PRESETS = new Set(['WARM', 'FRESH', 'MINIMAL', 'BOLD'])
const BUTTON_SHAPES = new Set(['PILL', 'ROUNDED', 'SQUARE'])
const CARD_STYLES = new Set(['FLAT', 'SHADOW', 'BORDER'])

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOnlyKeys(value: UnknownRecord, keys: readonly string[]): boolean {
  const allowed = new Set(keys)
  return Object.keys(value).every((key) => allowed.has(key))
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || isString(value)
}

function isReferenceId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value !== 0
}

/** The pending marker is either absent or the literal `true`. Never `false`. */
function isPendingMarker(value: unknown): value is true | undefined {
  return value === undefined || value === true
}

function isStep(value: unknown): value is OnboardingStep {
  return typeof value === 'number' && STEPS.has(value)
}

function isIsoDate(value: unknown): value is string {
  return isString(value) && value.length > 0 && !Number.isNaN(Date.parse(value))
}

/** Only `http:`/`https:` URLs and same-origin paths; `''` means no image. */
function isSafeAssetUrl(value: unknown): value is string | null {
  if (value === null) return true
  if (!isString(value)) return false
  const url = value.trim()
  if (url === '') return true
  // A browser drops tabs and newlines from a URL, which can turn a path into `//host`.
  if (/[\t\n\r]/.test(url)) return false
  if (url.startsWith('/')) return !/^\/[/\\]/.test(url)
  return /^https?:\/\//i.test(url)
}

/**
 * Nulls an `icon` or `imageUrl` that fails the rule above, so one bad value from an older draft
 * does not discard the whole draft. `blob:` and `data:` are left for validation to reject.
 */
function withoutUnsafeAssets(entry: unknown): unknown {
  if (Array.isArray(entry)) return entry.map(withoutUnsafeAssets)
  if (!isRecord(entry)) return entry
  const cleaned = { ...entry }
  for (const key of ['icon', 'imageUrl']) {
    const value = cleaned[key]
    if (isString(value) && !/^(?:blob|data):/i.test(value.trim()) && !isSafeAssetUrl(value)) cleaned[key] = null
  }
  return cleaned
}

/** Cleans the catalog references only: other `icon` fields, such as badges, hold names. */
function withCleanDraftAssets(draft: unknown): unknown {
  if (!isRecord(draft)) return draft
  const { business, categories, products } = draft
  return {
    ...draft,
    ...(isRecord(business)
      ? { business: { ...business, businessType: withoutUnsafeAssets(business.businessType) } }
      : {}),
    ...(categories === undefined ? {} : { categories: withoutUnsafeAssets(categories) }),
    ...(products === undefined ? {} : { products: withoutUnsafeAssets(products) }),
  }
}

function withCleanEnvelopeAssets(envelope: unknown): unknown {
  if (!isRecord(envelope)) return envelope
  const { draft, previewSnapshot, edits } = envelope
  const cleaned: Record<string, unknown> = { ...envelope, draft: withCleanDraftAssets(draft) }
  if (isRecord(previewSnapshot)) {
    cleaned.previewSnapshot = { ...previewSnapshot, draft: withCleanDraftAssets(previewSnapshot.draft) }
  }
  if (isRecord(edits)) {
    cleaned.edits = Object.fromEntries(Object.entries(edits).map(([field, entry]) => [
      field,
      (field === 'businessType' || field === 'categories' || field === 'products') && isRecord(entry) && 'saved' in entry
        ? { ...entry, saved: withoutUnsafeAssets(entry.saved) }
        : entry,
    ]))
  }
  return cleaned
}

function isBusinessTypeReference(
  value: unknown,
): value is NonNullable<VendorOnboardingDraftV1['business']['businessType']> {
  return isRecord(value) &&
    hasOnlyKeys(value, ['id', 'name', 'icon', 'displayOrder']) &&
    isReferenceId(value.id) &&
    isString(value.name) &&
    isSafeAssetUrl(value.icon) &&
    (value.displayOrder === null || Number.isSafeInteger(value.displayOrder))
}

function isCategoryReference(
  value: unknown,
): value is VendorOnboardingDraftV1['categories'][number] {
  return isRecord(value) &&
    hasOnlyKeys(value, ['id', 'name', 'icon', 'businessTypeId', 'description', 'imageUrl', 'displayOrder', 'pending']) &&
    isReferenceId(value.id) &&
    isString(value.name) &&
    (value.icon === undefined || isSafeAssetUrl(value.icon)) &&
    (value.businessTypeId === null || isReferenceId(value.businessTypeId)) &&
    isNullableString(value.description) &&
    isSafeAssetUrl(value.imageUrl) &&
    (value.displayOrder === null || Number.isSafeInteger(value.displayOrder)) &&
    isPendingMarker(value.pending)
}

function isSelectedProduct(value: unknown): value is SelectedProduct {
  return isRecord(value) &&
    hasOnlyKeys(value, [
      'id',
      'name',
      'description',
      'icon',
      'imageUrl',
      'measurementId',
      'measurementName',
      'categoryId',
      'pending',
    ]) &&
    isReferenceId(value.id) &&
    isString(value.name) &&
    isNullableString(value.description) &&
    (value.icon === undefined || isSafeAssetUrl(value.icon)) &&
    isSafeAssetUrl(value.imageUrl) &&
    (value.measurementId === null || Number.isSafeInteger(value.measurementId)) &&
    isNullableString(value.measurementName) &&
    isReferenceId(value.categoryId) &&
    isPendingMarker(value.pending)
}

function isDraftSku(value: unknown): value is DraftSku {
  return isRecord(value) &&
    hasOnlyKeys(value, [
      'id',
      'productId',
      'name',
      'description',
      'skuType',
      'measurementType',
      'unit',
      'quantity',
      'listPrice',
      'salePrice',
      'active',
      'homeDelivery',
      'storePickup',
    ]) &&
    isString(value.id) &&
    isReferenceId(value.productId) &&
    isString(value.name) &&
    isString(value.description) &&
    value.skuType === 'ITEM' &&
    isString(value.measurementType) &&
    value.measurementType.trim().length > 0 &&
    isString(value.unit) &&
    isNullableFiniteNumber(value.quantity) &&
    isNullableFiniteNumber(value.listPrice) &&
    isNullableFiniteNumber(value.salePrice) &&
    isBoolean(value.active) &&
    isBoolean(value.homeDelivery) &&
    isBoolean(value.storePickup)
}

function isDelivery(value: unknown): value is DeliveryDraft {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'fulfillmentType',
    // Setup no longer offers an order-acceptance choice and nothing reads the value, but a
    // draft written before it was removed still carries the key, and an unknown key fails
    // the whole draft — which would throw away a vendor's work. So it stays allowed and
    // unvalidated. `toPersistedDraft` spreads `delivery`, so a draft that has the key goes
    // on re-persisting it; accepted, because nothing reads it.
    'orderAcceptancePolicy',
    'schedulingStrategy',
    'fixedWindow',
    'customerSelectDate',
    'predefinedDays',
    'instant',
    'shippingStrategy',
    'shipping',
    'slots',
    'consentTitle',
    'consentText',
  ])) return false
  if (!isString(value.fulfillmentType) || !FULFILLMENT_TYPES.has(value.fulfillmentType)) return false
  if (!isString(value.schedulingStrategy) || !SCHEDULING_STRATEGIES.has(value.schedulingStrategy)) return false
  if (!isString(value.shippingStrategy) || !SHIPPING_STRATEGIES.has(value.shippingStrategy)) return false

  const fixed = value.fixedWindow
  const customer = value.customerSelectDate
  const predefined = value.predefinedDays
  const instant = value.instant
  const shipping = value.shipping
  if (!isRecord(fixed) || !hasOnlyKeys(fixed, ['minDeliveryDays', 'maxDeliveryDays']) ||
    !isFiniteNumber(fixed.minDeliveryDays) || !isFiniteNumber(fixed.maxDeliveryDays)) return false
  if (!isRecord(customer) || !hasOnlyKeys(customer, ['minAdvanceBookingDays', 'maxAdvanceBookingDays', 'cutoffTime']) ||
    !isFiniteNumber(customer.minAdvanceBookingDays) || !isFiniteNumber(customer.maxAdvanceBookingDays) || !isString(customer.cutoffTime)) return false
  if (!isRecord(predefined) || !hasOnlyKeys(predefined, ['days', 'maxOrdersPerDay']) ||
    !Array.isArray(predefined.days) || !predefined.days.every((day) => isString(day) && WEEKDAYS.has(day)) ||
    !isFiniteNumber(predefined.maxOrdersPerDay)) return false
  if (!isRecord(instant) || !hasOnlyKeys(instant, ['minPrepTimeMinutes', 'maxPrepTimeMinutes', 'operatingUntil', 'orderCutoffTime']) ||
    !isFiniteNumber(instant.minPrepTimeMinutes) || !isFiniteNumber(instant.maxPrepTimeMinutes) ||
    !isString(instant.operatingUntil) || !isString(instant.orderCutoffTime)) return false
  if (!isRecord(shipping) || !hasOnlyKeys(shipping, ['charge', 'freeDeliveryThreshold']) ||
    !isFiniteNumber(shipping.charge) || !isFiniteNumber(shipping.freeDeliveryThreshold)) return false
  if (!Array.isArray(value.slots) || !value.slots.every((slot) =>
    isRecord(slot) && hasOnlyKeys(slot, ['id', 'startTime', 'endTime']) &&
    isString(slot.id) && isString(slot.startTime) && isString(slot.endTime))) return false
  return isString(value.consentTitle) && isString(value.consentText)
}

function isPayment(value: unknown): value is PaymentOptionDraft {
  return isRecord(value) &&
    hasOnlyKeys(value, ['type', 'enabled', 'isDefault']) &&
    isString(value.type) &&
    PAYMENT_TYPES.has(value.type) &&
    isBoolean(value.enabled) &&
    isBoolean(value.isDefault)
}

function isTrustBadge(value: unknown): value is StorefrontBadgeDraft {
  return isRecord(value) &&
    hasOnlyKeys(value, ['id', 'icon', 'title', 'subtitle', 'enabled']) &&
    isString(value.id) &&
    isString(value.icon) &&
    isString(value.title) &&
    isString(value.subtitle) &&
    isBoolean(value.enabled)
}

function isStorefront(value: unknown): value is StorefrontDraft {
  return isRecord(value) &&
    hasOnlyKeys(value, [
      'storeName',
      'tagline',
      'businessLocation',
      'instagram',
      'primaryColor',
      'accentColor',
      'backgroundColor',
      'textColor',
      'fontFamily',
      'themePreset',
      'buttonShape',
      'cardStyle',
      'welcomeMessage',
      'announcementBar',
      'heroBadges',
      'trustStrip',
    ]) &&
    isString(value.storeName) &&
    isString(value.tagline) &&
    isString(value.businessLocation) &&
    isString(value.instagram) &&
    isString(value.primaryColor) &&
    isString(value.accentColor) &&
    isString(value.backgroundColor) &&
    isString(value.textColor) &&
    isString(value.fontFamily) &&
    (value.themePreset === null || (isString(value.themePreset) && THEME_PRESETS.has(value.themePreset))) &&
    isString(value.buttonShape) && BUTTON_SHAPES.has(value.buttonShape) &&
    isString(value.cardStyle) && CARD_STYLES.has(value.cardStyle) &&
    isString(value.welcomeMessage) &&
    isString(value.announcementBar) &&
    Array.isArray(value.heroBadges) && value.heroBadges.every(isString) &&
    Array.isArray(value.trustStrip) && value.trustStrip.every(isTrustBadge)
}

function isPublication(value: unknown): boolean {
  if (!isRecord(value) || !hasOnlyKeys(value, ['state', 'draftSlug', 'completedAt'])) return false
  if (value.state === 'draft') return value.draftSlug === null && value.completedAt === null
  return value.state === 'prototype-complete' && isString(value.draftSlug) &&
    value.draftSlug.length > 0 && isIsoDate(value.completedAt)
}

/** The format before version 5: no per-field saved values. Read and migrated, never written. */
const PREVIOUS_DRAFT_VERSION = 4

function isPersistedDraft(value: unknown, version: number = ONBOARDING_DRAFT_VERSION): value is PersistedOnboardingDraftV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'version',
    'currentStep',
    'completedSteps',
    'catalogSource',
    'mobileVerified',
    'business',
    'categories',
    'products',
    'skus',
    'delivery',
    'payments',
    'storefront',
    'publication',
  ])) return false
  if (value.version !== version || !isStep(value.currentStep)) return false
  if (!Array.isArray(value.completedSteps) || !value.completedSteps.every(isStep)) return false
  if (value.catalogSource !== 'account' && value.catalogSource !== 'sample') return false
  if (!isBoolean(value.mobileVerified)) return false
  // ownerName and contactPerson are no longer collected; drafts saved with them stay readable.
  if (!isRecord(value.business) || !hasOnlyKeys(value.business, ['businessType', 'businessName', 'ownerName', 'contactPerson'])) return false
  if (value.business.businessType !== null && !isBusinessTypeReference(value.business.businessType)) return false
  if (!isString(value.business.businessName)) return false
  if (!Array.isArray(value.categories) || value.categories.length > ONBOARDING_CONFIG.maxPersistedCategories || !value.categories.every(isCategoryReference)) return false
  if (!Array.isArray(value.products) || !value.products.every(isSelectedProduct)) return false
  if (!Array.isArray(value.skus) || !value.skus.every(isDraftSku)) return false
  if (!isDelivery(value.delivery)) return false
  if (!Array.isArray(value.payments) || value.payments.length !== PAYMENT_TYPES.size || !value.payments.every(isPayment)) return false
  if (new Set(value.payments.map((payment) => payment.type)).size !== PAYMENT_TYPES.size) return false
  if (!isStorefront(value.storefront) || !isPublication(value.publication)) return false

  const business = value.business as PersistedOnboardingDraftV1['business']
  const categories = value.categories as PersistedOnboardingDraftV1['categories']
  const products = value.products as PersistedOnboardingDraftV1['products']
  const skus = value.skus as PersistedOnboardingDraftV1['skus']
  const selectedIds = [
    business.businessType?.id,
    ...categories.map((category) => category.id),
    ...products.map((product) => product.id),
  ].filter((id): id is number => typeof id === 'number')
  // Sample catalog: every selected id is a synthetic negative fixture. Unchanged.
  if (value.catalogSource === 'sample' && selectedIds.some((id) => id > 0)) return false
  // Account catalog: an id is either a real positive account id, or a pending-band id that
  // carries `pending: true`. A business type is never authored, so it must be positive.
  if (value.catalogSource === 'account') {
    if (business.businessType && business.businessType.id <= 0) return false
    const isAccountEntry = (id: number, pending?: true) => id > 0 || (isPendingId(id) && pending === true)
    if (categories.some((category) => !isAccountEntry(category.id, category.pending))) return false
    if (products.some((product) => !isAccountEntry(product.id, product.pending))) return false
  }
  const categoryIds = new Set(categories.map((category) => category.id))
  if (products.some((product) => !categoryIds.has(product.categoryId))) return false
  const productIds = new Set(products.map((product) => product.id))
  if (skus.some((sku) => !productIds.has(sku.productId))) return false
  return true
}

function isPreviewSnapshot(value: unknown, version: number): value is LocalPreviewSnapshotV1 {
  return isRecord(value) &&
    hasOnlyKeys(value, ['slug', 'completedAt', 'draft']) &&
    isString(value.slug) &&
    isIsoDate(value.completedAt) &&
    isPersistedDraft(value.draft, version) &&
    value.draft.publication.state === 'prototype-complete' &&
    value.draft.publication.draftSlug === value.slug &&
    value.draft.publication.completedAt === value.completedAt
}

const EMPTY_DRAFT = createEmptyOnboardingDraft()

/** A recorded saved value, checked as strictly as the draft field it stands for. */
function isSavedValue(field: DraftField, value: unknown): boolean {
  if (field === 'businessType') return value === null || isBusinessTypeReference(value)
  if (field === 'businessName') return isString(value)
  if (field === 'categories') return Array.isArray(value) && value.every(isCategoryReference)
  if (field === 'products') return Array.isArray(value) && value.every(isSelectedProduct)
  if (field === 'skus') return Array.isArray(value) && value.every(isDraftSku)
  if (field === 'payments') return Array.isArray(value) && value.every(isPayment)
  const [section, key] = field.split('.')
  if (section === 'delivery') return isDelivery({ ...EMPTY_DRAFT.delivery, [key]: value })
  return isStorefront({ ...EMPTY_DRAFT.storefront, [key]: value })
}

function isFieldEdits(value: unknown): value is FieldEdits {
  return isRecord(value) && Object.entries(value).every(([field, entry]) =>
    isDraftField(field) &&
    isRecord(entry) &&
    hasOnlyKeys(entry, ['at', 'saved']) &&
    isFiniteNumber(entry.at) && entry.at >= 0 &&
    (!('saved' in entry) || isSavedValue(field, entry.saved)))
}

const ENVELOPE_KEYS = [
  'version',
  'revision',
  'updatedAt',
  'ownerId',
  'furthestVisitedStep',
  'editedSteps',
  'draft',
  'previewSnapshot',
] as const

/**
 * A stored envelope, or `null` when it cannot be read: unknown or damaged drafts are
 * discarded, silently, and the wizard rebuilds from the account.
 *
 * A version-4 envelope (no per-field saved values) is migrated: it keeps its edited steps,
 * whose fields then count as edited with no known saved value (an edit with no `saved`), so
 * they only fill what the account has not saved (`mergeAccountFields`). Step 9's details the
 * account cannot show before approval then stay pending until saved. The oldest shape, with
 * no `editedSteps` and `hasLocalEdits` absent or true, marked every step edited whatever was
 * changed, so its Step 9 records only the store name the account can show: the other details
 * count as saved. `hasLocalEdits` is read for the last time here.
 */
export function parsePersistedEnvelope(stored: unknown): VendorOnboardingPersistedEnvelopeV1 | null {
  const value = withCleanEnvelopeAssets(stored)
  if (!isRecord(value)) return null
  const previous = value.version === PREVIOUS_DRAFT_VERSION
  if (!previous && value.version !== ONBOARDING_DRAFT_VERSION) return null
  if (!hasOnlyKeys(value, [...ENVELOPE_KEYS, previous ? 'hasLocalEdits' : 'edits'])) return null
  if (value.ownerId !== null && !isString(value.ownerId)) return null
  if (!Number.isSafeInteger(value.revision) || Number(value.revision) < 0) return null
  if (!isIsoDate(value.updatedAt) || !isStep(value.furthestVisitedStep)) return null
  // Optional: envelopes written before the field existed are still valid.
  if (value.hasLocalEdits !== undefined && typeof value.hasLocalEdits !== 'boolean') return null
  if (value.editedSteps !== undefined && !(Array.isArray(value.editedSteps) && value.editedSteps.every(isStep))) return null
  if (value.edits !== undefined && !isFieldEdits(value.edits)) return null
  const version = Number(value.version)
  if (!isPersistedDraft(value.draft, version)) return null
  if (value.previewSnapshot !== null && !isPreviewSnapshot(value.previewSnapshot, version)) return null
  if (!previous) return value as unknown as VendorOnboardingPersistedEnvelopeV1

  const snapshot = value.previewSnapshot as LocalPreviewSnapshotV1 | null
  const everyStep = value.editedSteps === undefined && value.hasLocalEdits !== false
  return {
    version: ONBOARDING_DRAFT_VERSION,
    revision: value.revision as number,
    updatedAt: value.updatedAt as string,
    ownerId: value.ownerId as string | null,
    furthestVisitedStep: value.furthestVisitedStep as OnboardingStep,
    editedSteps: restoredEditedSteps(value as LegacyEditedSteps),
    ...(everyStep ? { edits: Object.fromEntries(RESOURCE_FIELDS.profile.map((field) => [field, { at: 0 }])) } : {}),
    draft: { ...(value.draft as PersistedOnboardingDraftV1), version: ONBOARDING_DRAFT_VERSION },
    previewSnapshot: snapshot && { ...snapshot, draft: { ...snapshot.draft, version: ONBOARDING_DRAFT_VERSION } },
  }
}

/** Steps 3-9 only, sorted and unique: the only steps an account copy can replace. */
export function normalizeEditedSteps(steps: Iterable<OnboardingStep>): OnboardingStep[] {
  return [...new Set(steps)].filter((step) => step >= 3 && step <= 9).sort((a, b) => a - b)
}

type LegacyEditedSteps = { editedSteps?: OnboardingStep[]; hasLocalEdits?: boolean }

/**
 * The edited steps an envelope restores. Envelopes written before `editedSteps` existed
 * carry the legacy flag: `false` means nothing edited; `true` or absent means every step
 * edited, with no known saved values.
 */
export function restoredEditedSteps(envelope: LegacyEditedSteps): OnboardingStep[] {
  if (envelope.editedSteps) return normalizeEditedSteps(envelope.editedSteps)
  return envelope.hasLocalEdits === false ? [] : [3, 4, 5, 6, 7, 8, 9]
}

/** The edit record as stored: saved catalog values with the same asset rules as the draft. */
export function toPersistedEdits(edits: FieldEdits): FieldEdits {
  const persisted: FieldEdits = {}
  for (const [field, entry] of Object.entries(edits) as [DraftField, DraftFieldEdit][]) {
    if (!('saved' in entry)) {
      persisted[field] = { at: entry.at }
      continue
    }
    const sections = { ...EMPTY_DRAFT, business: { ...EMPTY_DRAFT.business } }
    if (field === 'businessType') sections.business.businessType = entry.saved as typeof sections.business.businessType
    if (field === 'categories') sections.categories = entry.saved as typeof sections.categories
    if (field === 'products') sections.products = entry.saved as typeof sections.products
    const safe = toPersistedDraft(sections)
    const saved = field === 'businessType' ? safe.business.businessType
      : field === 'categories' || field === 'products' ? safe[field]
        : entry.saved
    persisted[field] = { at: entry.at, saved }
  }
  return persisted
}

function safeAssetUrl(value: string | null): string | null {
  return isSafeAssetUrl(value) ? value : null
}

export function toPersistedDraft(draft: VendorOnboardingDraftV1): PersistedOnboardingDraftV1 {
  return {
    version: ONBOARDING_DRAFT_VERSION,
    currentStep: draft.currentStep,
    completedSteps: [...draft.completedSteps],
    catalogSource: draft.catalogSource,
    mobileVerified: draft.mobileVerified,
    business: {
      businessType: draft.business.businessType
        ? { ...draft.business.businessType, icon: safeAssetUrl(draft.business.businessType.icon) }
        : null,
      businessName: draft.business.businessName,
    },
    categories: draft.categories.map((category) => ({
      ...category,
      imageUrl: safeAssetUrl(category.imageUrl),
      ...(category.icon === undefined ? {} : { icon: safeAssetUrl(category.icon) }),
    })),
    products: draft.products.map((product) => ({
      ...product,
      imageUrl: safeAssetUrl(product.imageUrl),
      ...(product.icon === undefined ? {} : { icon: safeAssetUrl(product.icon) }),
    })),
    skus: draft.skus.map((sku) => ({ ...sku })),
    delivery: {
      ...draft.delivery,
      fixedWindow: { ...draft.delivery.fixedWindow },
      customerSelectDate: { ...draft.delivery.customerSelectDate },
      predefinedDays: {
        ...draft.delivery.predefinedDays,
        days: [...draft.delivery.predefinedDays.days],
      },
      instant: { ...draft.delivery.instant },
      shipping: { ...draft.delivery.shipping },
      slots: draft.delivery.slots.map((slot) => ({ ...slot })),
    },
    payments: draft.payments.map((payment) => ({ ...payment })),
    storefront: {
      ...draft.storefront,
      heroBadges: [...draft.storefront.heroBadges],
      trustStrip: draft.storefront.trustStrip.map((badge) => ({ ...badge })),
    },
    publication: { ...draft.publication },
  }
}

export function hydratePersistedDraft(
  draft: PersistedOnboardingDraftV1,
): VendorOnboardingDraftV1 {
  const safe = toPersistedDraft({ ...draft, maskedPhone: null })
  return { ...safe, maskedPhone: null }
}

export function reconcilePersistedDraft(
  persisted: PersistedOnboardingDraftV1,
  persistedFurthestStep: OnboardingStep,
): { draft: VendorOnboardingDraftV1; furthestVisitedStep: OnboardingStep } {
  const draft = hydratePersistedDraft(persisted)
  if (!draft.mobileVerified) {
    return {
      draft: {
        ...draft,
        currentStep: 1,
        completedSteps: [],
        publication: { state: 'draft', draftSlug: null, completedAt: null },
      },
      furthestVisitedStep: 1,
    }
  }

  const needsPaymentDetails = draft.payments.some(
    (payment) => payment.enabled && payment.type === 'PRE_PAID',
  )
  const reopenAt: OnboardingStep = needsPaymentDetails ? 8 : 9
  const requestedStep = Math.max(3, draft.currentStep) as OnboardingStep
  const currentStep = Math.min(requestedStep, reopenAt) as OnboardingStep
  const furthestVisitedStep = Math.min(
    Math.max(3, persistedFurthestStep),
    reopenAt,
  ) as OnboardingStep
  return {
    draft: {
      ...draft,
      currentStep: Math.min(currentStep, furthestVisitedStep) as OnboardingStep,
      completedSteps: draft.completedSteps.filter((step) => step < reopenAt),
      publication: { state: 'draft', draftSlug: null, completedAt: null },
    },
    furthestVisitedStep,
  }
}

function parseSerializedEnvelope(raw: string): VendorOnboardingPersistedEnvelopeV1 | null {
  try {
    return parsePersistedEnvelope(JSON.parse(raw))
  } catch {
    return null
  }
}

export const onboardingDraftStorage = {
  read(): DraftReadResult {
    if (typeof window === 'undefined') return { kind: 'unavailable' }
    try {
      const raw = window.localStorage.getItem(ONBOARDING_DRAFT_STORAGE_KEY)
      if (raw === null) return { kind: 'empty' }
      const envelope = parseSerializedEnvelope(raw)
      return envelope ? { kind: 'valid', envelope } : { kind: 'corrupt' }
    } catch {
      return { kind: 'unavailable' }
    }
  },

  write(envelope: VendorOnboardingPersistedEnvelopeV1): void {
    window.localStorage.setItem(ONBOARDING_DRAFT_STORAGE_KEY, JSON.stringify(envelope))
  },

  clear(): void {
    clearOnboardingDraft()
  },

  subscribe(listener: (envelope: VendorOnboardingPersistedEnvelopeV1) => void): () => void {
    if (typeof window === 'undefined') return () => undefined
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== ONBOARDING_DRAFT_STORAGE_KEY || !event.newValue) return
      const envelope = parseSerializedEnvelope(event.newValue)
      if (envelope) listener(envelope)
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  },
}

let delayHandle: number | null = null
let idleHandle: number | null = null
let pendingTask: (() => void) | null = null

export function cancelScheduledDraftSave(): void {
  if (typeof window !== 'undefined') {
    if (delayHandle !== null) window.clearTimeout(delayHandle)
    if (idleHandle !== null) (window as IdleWindow).cancelIdleCallback?.(idleHandle)
  }
  delayHandle = null
  idleHandle = null
  pendingTask = null
}

function runPendingTask(): void {
  const task = pendingTask
  pendingTask = null
  delayHandle = null
  idleHandle = null
  task?.()
}

export function scheduleDraftSave(task: () => void): void {
  cancelScheduledDraftSave()
  pendingTask = task
  if (typeof window === 'undefined') return
  delayHandle = window.setTimeout(() => {
    delayHandle = null
    const idleWindow = window as IdleWindow
    if (idleWindow.requestIdleCallback) {
      idleHandle = idleWindow.requestIdleCallback(runPendingTask, { timeout: 500 })
    } else {
      delayHandle = window.setTimeout(runPendingTask, 0)
    }
  }, ONBOARDING_CONFIG.draftSaveDelayMs)
}

export function flushScheduledDraftSave(task?: () => void): void {
  if (task) pendingTask = task
  if (!pendingTask) return
  if (typeof window !== 'undefined') {
    if (delayHandle !== null) window.clearTimeout(delayHandle)
    if (idleHandle !== null) (window as IdleWindow).cancelIdleCallback?.(idleHandle)
  }
  runPendingTask()
}
