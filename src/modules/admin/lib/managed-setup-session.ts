import { createStore } from 'zustand/vanilla'
import { createEmptyOnboardingDraft } from '@/modules/vendor/data/onboarding-defaults'
import { invalidateReferenceCache } from '@/modules/vendor/lib/onboarding-catalog-cache'
import {
  mergeAccountFields,
  RESOURCE_FIELDS,
  withoutSteps,
  type DraftField,
  type FieldEdits,
} from '@/modules/vendor/lib/onboarding-draft-merge'
import { mergeRuntimeRecord, mergeRuntimeValue } from '@/modules/vendor/lib/onboarding-freshness'
import { ImageSaveError, savePendingImages } from '@/modules/vendor/lib/onboarding-images'
import { UpiQrSaveError } from '@/modules/vendor/lib/onboarding-upi-qr'
import { checkoutWriteInput, completedBefore, stepSnapshot, type AccountStep, type SavedBaselines } from '@/modules/vendor/lib/onboarding-progress'
import { invalidateOnboardingResources, setOnboardingResource } from '@/modules/vendor/lib/onboarding-resource-cache'
import {
  accountBusinessType,
  applyBusinessType,
  applyCategories,
  applyCheckout,
  applyProducts,
  applySkus,
  applyStorefront,
  backendResumeStep,
  checkoutBaselines,
  loadAccountResource,
  loadPlatformMeasurements,
  resumeOrderWhatsapp,
  resumeStorefrontWhatsapp,
  type ResourceStatus,
} from '@/modules/vendor/lib/onboarding-resume'
import { savedCatalog, stepSaveDraft } from '@/modules/vendor/lib/onboarding-saved-catalog'
import { isAccountSkuId, serverSkuIdOf } from '@/modules/vendor/lib/onboarding-sku-id'
import { persistStep, savedResources, stepErrorField } from '@/modules/vendor/lib/onboarding-sync'
import { announceAccountWrite, pageAwayEpoch } from '@/modules/vendor/lib/page-away'
import { invalidateVendorContext, vendorContextIsCurrent } from '@/modules/vendor/lib/vendor-context-cache'
import { createOnboardingStore } from '@/modules/vendor/store/onboarding-store'
import type {
  OnboardingRuntimeState,
  OnboardingStep,
  ValidationIssue,
  VendorOnboardingDraftV1,
} from '@/modules/vendor/types/onboarding'
import {
  getErrorMessage,
  vendorOnboardingService,
  type CheckoutOptionsSnapshot,
  type VendorCategoryRef,
  type VendorContext,
  type VendorImageKind,
  type VendorProductRef,
  type VendorProfile,
  type VendorSkuRef,
  type VendorStorefrontSettings,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import {
  awaitingApproval,
  isUntouchedSize,
  managedStoreState,
  type ManagedSetupResource,
  type ManagedSetupSection,
} from './managed-setup-sections'

/** `ended`: the workspace closed or the session changed, so there is nobody to tell. */
export type ManagedSetupSaveOutcome =
  | { kind: 'saved' }
  | { kind: 'invalid'; issues: ValidationIssue[] }
  | { kind: 'failed'; issue: ValidationIssue }
  /** Chosen images the store refused, one issue each. Any other image is stored; no details were sent. */
  | { kind: 'images-failed'; issues: ValidationIssue[] }
  | { kind: 'locked'; message: string }
  | { kind: 'ended' }

type AccountReads = {
  categories?: VendorCategoryRef[]
  products?: VendorProductRef[]
  sizes?: { skus: VendorSkuRef[]; products: VendorProductRef[] }
  /** `null` is an answer too: no checkout is saved yet. */
  checkout?: CheckoutOptionsSnapshot | null
  storefront?: { settings: VendorStorefrontSettings; profile: VendorProfile | null }
}

/** What sections need to know of the account beyond the draft and its saved copy. */
export type ManagedSetupAccount = {
  /** Whether a checkout is saved. Taken as saved until a read says otherwise. */
  checkoutSaved: boolean
  /** Where the read of each saved image stands. Neither holds up a section or a save. */
  images: Record<VendorImageKind, ResourceStatus>
  /** Images uploaded here that no storefront save has carried yet, so that save is still to be made. */
  unsentImages: readonly VendorImageKind[]
}

const IMAGE_KINDS = ['logo', 'banner'] as const satisfies readonly VendorImageKind[]
const UNREAD_IMAGES: Record<VendorImageKind, ResourceStatus> = { logo: 'idle', banner: 'idle' }

/** What sections save from outside the draft. */
type RuntimeInput = Pick<OnboardingRuntimeState, 'paymentDetails' | 'orderWhatsapp' | 'supportWhatsapp'>

/** The account's own copy, whatever is edited here. */
const ACCOUNT_COPY = { edited: new Set<OnboardingStep>(), submitted: false }

/** Delivery and Payments share one write, which replaces the whole checkout. */
const savesCheckout = (step: AccountStep): step is 7 | 8 => step === 7 || step === 8

/**
 * One visit to a managed store's setup: its in-memory draft, the account reads behind it and the
 * saves made from it. It belongs to the store it was created for and the administrator signed in
 * when it started; once either has gone, nothing more is applied or written.
 *
 * Reads are merged field by field with unsaved edits, as in a vendor's own setup, and a section's
 * save sends only that section, so unsaved edits elsewhere stay where they are.
 */
export function createManagedSetupSession(vendorId: string, refreshContext: () => Promise<VendorContext>) {
  const store = createOnboardingStore('memory')
  const account = createStore<ManagedSetupAccount>(() => ({ checkoutSaved: true, images: UNREAD_IMAGES, unsentImages: [] }))
  let active = false
  let ownerId: string | null = null
  let context: VendorContext | null = null
  let measurementsLoaded = false
  /** The away count (`page-away`) each resource was read at. */
  const readAt: Partial<Record<ManagedSetupResource, number>> = {}
  /** The away count each image was last read or uploaded at, and which of those is the latest. */
  const imageReadAt: Partial<Record<VendorImageKind, number>> = {}
  const imageVersion: Record<VendorImageKind, number> = { logo: 0, banner: 0 }
  /** Resources a failed save may have changed in ways not read back. */
  const unsettled = new Set<ManagedSetupResource>()
  /** Saves that have landed or failed; a read begun before one may predate it. */
  let writes = 0

  /** The administrator who started the visit is still the one signed in. */
  const ownerSignedIn = () => {
    const user = useAuthStore.getState().user
    return user?.id === ownerId && user.role === 'admin'
  }

  const isCurrent = () => active && ownerSignedIn()

  const lockOf = (section: ManagedSetupSection) => context && section.lock(context)

  /** Locked, with its images still to be read and changed. */
  const onlyImages = (section: ManagedSetupSection) => Boolean(section.onlyImagesWhileLocked && lockOf(section))

  /** Payment details and WhatsApp numbers live outside the draft: as typed, unless given. */
  const writeDraft = (
    draft: VendorOnboardingDraftV1,
    edits: FieldEdits,
    runtime: Partial<RuntimeInput> = {},
  ) => {
    const { paymentDetails } = store.getState().runtime
    store.getState().applyResumedDraft(draft, 10, { paymentDetails, ...runtime }, { frameApplied: false, edits })
  }

  const applyContext = (next: VendorContext) => {
    context = next
    const state = store.getState()
    const { limits, usage } = next.subscription
    state.setCategoryLimit(limits.maxCategories)
    state.setProductLimit(limits.maxProducts)
    state.setSkuLimit(limits.maxSkus)
    state.setAccountCatalog({ skuUsage: usage.skus })
    // Only these follow a submitted store's rules: sizes locked while approval is awaited, even
    // when suspended, then edited in place once open. Any other store is edited as one setting up.
    state.setStoreSubmission(awaitingApproval(next) || managedStoreState(next) === 'OPEN'
      ? { storeIdentifier: next.storeIdentifier, approvalStatus: next.approvalStatus, vendorStatus: next.vendorStatus }
      : null)
    const completedSteps = completedBefore(backendResumeStep(next) ?? 3)
    writeDraft({
      ...state.draft,
      completedSteps: [...new Set([...state.draft.completedSteps, ...completedSteps])].sort((a, b) => a - b),
    }, state.fieldEdits)
  }

  /**
   * The account's sizes with the products they belong to. The size list leaves out switched-off
   * sizes, so those this visit knows are read by id: they stay editable and keep counting.
   */
  const readSizes = async (): Promise<NonNullable<AccountReads['sizes']>> => {
    const [listed, products] = await Promise.all([
      loadAccountResource(vendorId, 'skus'),
      loadAccountResource(vendorId, 'products'),
    ])
    const listedIds = new Set(listed.map((sku) => sku.skuId))
    const unlisted = await Promise.all(store.getState().accountCatalog.skuIds
      .filter((id) => !listedIds.has(id))
      .map((id) => vendorOnboardingService.getVendorSku(vendorId, id, { withPrice: true })))
    return { skus: [...listed, ...unlisted.filter((sku): sku is VendorSkuRef => sku !== null)], products }
  }

  const applyReads = (reads: AccountReads) => {
    const state = store.getState()
    const empty = createEmptyOnboardingDraft()
    const baselines: SavedBaselines = {}
    let { draft, fieldEdits: edits } = state
    let { paymentDetails, orderWhatsapp, supportWhatsapp } = state.runtime
    const merge = (accountCopy: VendorOnboardingDraftV1, fields: readonly DraftField[]) => {
      ({ draft, edits } = mergeAccountFields({ local: draft, account: accountCopy, fields, edits, submitted: false }))
    }
    if (reads.categories) {
      merge(applyCategories(draft, reads.categories, ACCOUNT_COPY), RESOURCE_FIELDS.categories)
      baselines[4] = { categories: applyCategories(empty, reads.categories, ACCOUNT_COPY).categories }
      state.setAccountCatalog({ categoryIds: reads.categories.map((item) => item.platformCategoryId) })
    }
    if (reads.products) {
      merge(applyProducts(draft, reads.products, ACCOUNT_COPY), RESOURCE_FIELDS.products)
      baselines[5] = { products: applyProducts(empty, reads.products, ACCOUNT_COPY).products }
      state.setAccountCatalog({ productIds: reads.products.map((item) => item.platformProductId) })
    }
    if (reads.sizes) {
      const { skus, products } = reads.sizes
      const measurements = state.measurementCatalog
      // An empty starter row gives way to sizes the account now holds; Sizes adds it back if needed.
      draft = { ...draft, skus: draft.skus.filter((sku) => !isUntouchedSize(sku, measurements)) }
      merge(applySkus(draft, skus, products, measurements, ACCOUNT_COPY), RESOURCE_FIELDS.skus)
      baselines[6] = { skus: applySkus(empty, skus, products, measurements, ACCOUNT_COPY).skus }
      state.setAccountCatalog({ skuIds: skus.map((sku) => sku.skuId) })
    }
    if (reads.checkout !== undefined) {
      merge(applyCheckout(draft, reads.checkout, ACCOUNT_COPY), RESOURCE_FIELDS.checkout)
      const saved = checkoutBaselines(reads.checkout)
      // Before the first read nothing can have been typed, so what is there counts as saved.
      const savedDetails = state.savedBaselines[8]?.paymentDetails ?? paymentDetails
      paymentDetails = mergeRuntimeRecord(paymentDetails, savedDetails, saved[8]!.paymentDetails)
      Object.assign(baselines, saved)
      account.setState({ checkoutSaved: reads.checkout !== null })
    }
    if (reads.storefront) {
      const { settings, profile } = reads.storefront
      // Only to suggest taglines for; its own step is not among the sections.
      merge(applyBusinessType(draft, accountBusinessType(profile, true), ACCOUNT_COPY), RESOURCE_FIELDS.businessType)
      merge(applyStorefront(draft, settings), RESOURCE_FIELDS.storefront)
      const numbers = resumeStorefrontWhatsapp(settings)
      if (!settings.orderWhatsapp.trim()) numbers.orderWhatsapp = resumeOrderWhatsapp(profile)
      // As for payment details: before the first read nothing can have been typed.
      const savedNumbers = state.savedBaselines[9] ?? { orderWhatsapp, supportWhatsapp }
      orderWhatsapp = mergeRuntimeValue(orderWhatsapp, savedNumbers.orderWhatsapp, numbers.orderWhatsapp)
      supportWhatsapp = mergeRuntimeValue(supportWhatsapp, savedNumbers.supportWhatsapp, numbers.supportWhatsapp)
      baselines[9] = stepSnapshot(9, applyStorefront(empty, settings), { paymentDetails, ...numbers })
    }
    state.recordSavedBaselines(baselines)
    writeDraft(draft, edits, { paymentDetails, orderWhatsapp, supportWhatsapp })
  }

  const setImageStatus = (kind: VendorImageKind, status: ResourceStatus) =>
    account.setState((state) => ({ images: { ...state.images, [kind]: status } }))

  /** Read one saved image. A newer read or an upload supersedes it, and it never replaces a chosen file. */
  const readImage = (kind: VendorImageKind) => {
    const version = ++imageVersion[kind]
    const isLatest = () => isCurrent() && version === imageVersion[kind]
    imageReadAt[kind] = pageAwayEpoch(vendorId)
    setImageStatus(kind, 'loading')
    loadAccountResource(vendorId, kind).then((url) => {
      if (!isLatest()) return
      store.getState().restoreImage(kind, url)
      setImageStatus(kind, 'loaded')
    }, () => {
      if (isLatest()) setImageStatus(kind, 'failed')
    })
  }

  const recordUpload = (kind: VendorImageKind, file: File, url: string) => {
    imageVersion[kind] += 1
    store.getState().recordUploadedImage(kind, file, url)
    setOnboardingResource(vendorId, kind, url)
    setImageStatus(kind, 'loaded')
    account.setState(({ unsentImages }) => ({ unsentImages: [...unsentImages.filter((item) => item !== kind), kind] }))
  }

  /** Put the saved images back in place of files chosen but not uploaded, revoking their previews. */
  const dropChosenImages = () => {
    const { runtime, setImage } = store.getState()
    if (runtime.logoFile) setImage('logo', null, null)
    if (runtime.bannerFile) setImage('banner', null, null)
  }

  const missingReads = (section: ManagedSetupSection) => {
    if (onlyImages(section)) return []
    const now = pageAwayEpoch(vendorId)
    return section.resources.filter((resource) => readAt[resource] !== now)
  }

  /** Images whose read has not begun since the page was last away. */
  const missingImages = (section: ManagedSetupSection) =>
    section.usesImages ? IMAGE_KINDS.filter((kind) => imageReadAt[kind] !== pageAwayEpoch(vendorId)) : []

  const isLoaded = (section: ManagedSetupSection) => context !== null && vendorContextIsCurrent(vendorId)
    && !missingReads(section).length && !missingImages(section).length
    && (measurementsLoaded || !section.usesMeasurements)

  /** Read what the section still needs and merge it in. Rejects if a read fails, applying none. */
  const load = async (section: ManagedSetupSection): Promise<void> => {
    if (!vendorContextIsCurrent(vendorId)) {
      const fresh = await refreshContext()
      if (!isCurrent()) return
      applyContext(fresh)
    }
    for (;;) {
      if (section.onlyImagesWhileLocked && !context) return
      for (const kind of missingImages(section)) readImage(kind)
      if (onlyImages(section)) return
      const missing = missingReads(section)
      const now = pageAwayEpoch(vendorId)
      const startedAt = writes
      const wants = (resource: ManagedSetupResource) => missing.includes(resource)
      const [measurements, categories, products, sizes, checkout, profile, settings] = await Promise.all([
        section.usesMeasurements && !measurementsLoaded ? loadPlatformMeasurements() : undefined,
        wants('categories') ? loadAccountResource(vendorId, 'categories') : undefined,
        wants('products') ? loadAccountResource(vendorId, 'products') : undefined,
        wants('skus') ? readSizes() : undefined,
        wants('checkout') ? loadAccountResource(vendorId, 'checkout') : undefined,
        // Read together: the storefront's order number falls back to the profile's contact number.
        wants('storefront') ? loadAccountResource(vendorId, 'profile') : undefined,
        wants('storefront') ? loadAccountResource(vendorId, 'storefront') : undefined,
      ])
      if (!isCurrent()) return
      if (measurements) {
        store.getState().setMeasurementCatalog(measurements)
        store.getState().setProductMeasurementCatalog(measurements)
        measurementsLoaded = true
      }
      // A save landed meanwhile, so these may be from before it.
      if (startedAt !== writes) continue
      applyReads({ categories, products, sizes, checkout, storefront: settings && { settings, profile: profile ?? null } })
      for (const resource of missing) readAt[resource] = now
      return
    }
  }

  /** What any write attempt may have made stale: here, in the shell's account and in other tabs. */
  const accountWritten = (section: ManagedSetupSection, authored: boolean) => {
    writes += 1
    invalidateOnboardingResources(vendorId, savedResources(section.step))
    if (authored) invalidateReferenceCache()
    invalidateVendorContext(vendorId)
    announceAccountWrite(vendorId)
    // Plan usage and store state, for this workspace and every managed screen after it. A failed
    // read leaves the context marked stale, and the next load or save reads it again.
    if (ownerSignedIn()) void refreshContext().catch(() => undefined)
  }

  /**
   * After a size save that failed part way: what the account now holds becomes the saved copy, and
   * a row whose size did get stored takes that size's id, so a retry updates it instead of adding
   * it again. What was typed stays.
   */
  const settleSizes = async () => {
    const { skus, products } = await readSizes()
    if (!isCurrent()) return
    const state = store.getState()
    const saved = applySkus(createEmptyOnboardingDraft(), skus, products, state.measurementCatalog, ACCOUNT_COPY).skus
    const claimed = new Set(state.draft.skus.map((sku) => sku.id))
    const skuIdByDraftId: Record<string, number> = {}
    for (const sku of state.draft.skus) {
      if (isAccountSkuId(sku.id)) continue
      const stored = saved.find((item) => !claimed.has(item.id) && item.productId === sku.productId
        && item.quantity === sku.quantity && item.unit === sku.unit
        && item.listPrice === sku.listPrice && item.salePrice === sku.salePrice)
      if (!stored) continue
      claimed.add(stored.id)
      skuIdByDraftId[sku.id] = serverSkuIdOf(stored.id)!
    }
    state.recordAssignment({ skuIds: skus.map((sku) => sku.skuId), skuIdByDraftId })
    state.recordSavedBaselines({ 6: { skus: saved } })
    const { draft, fieldEdits } = store.getState()
    if (fieldEdits.skus) writeDraft(draft, { ...fieldEdits, skus: { ...fieldEdits.skus, saved } })
  }

  const forgetReads = (section: ManagedSetupSection) => {
    for (const resource of section.resources) delete readAt[resource]
  }

  /** An upload that reported an error may still have landed, so read what the store holds now. */
  const rereadFailedImages = ({ issues }: ImageSaveError) => {
    for (const kind of IMAGE_KINDS) {
      if (!issues.some((item) => item.field === `store-${kind}-file`)) continue
      invalidateOnboardingResources(vendorId, [kind])
      readImage(kind)
    }
  }

  /** Keep what a failed save did store out of reach of a discard, and off a retry. */
  const keepStoredPart = async (section: ManagedSetupSection) => {
    // Stored whole or not at all, and Delivery or Payments may write next: read it again first.
    if (section.storedWhole) return forgetReads(section)
    for (const resource of savedResources(section.step)) unsettled.add(resource as ManagedSetupResource)
    const { categories, products } = savedCatalog(store.getState())
    const { recordSavedBaselines } = store.getState()
    if (section.step === 4) recordSavedBaselines({ 4: { categories } })
    if (section.step === 5) recordSavedBaselines({ 5: { products } })
    if (section.step !== 6) return
    try {
      await settleSizes()
      unsettled.delete('skus')
    } catch {
      // Still unsettled: a retry reads the account itself, and a discard reads it again.
    }
  }

  const failure = (section: ManagedSetupSection, error: unknown): ManagedSetupSaveOutcome => ({
    kind: 'failed',
    issue: {
      step: section.step,
      field: stepErrorField(section.step),
      message: getErrorMessage(error, `Could not save ${section.label.toLowerCase()}. Please try again.`),
    },
  })

  /** Only images uploaded here go with the details: the server keeps any it is not sent. */
  const withImagesToSend = (runtime: OnboardingRuntimeState): OnboardingRuntimeState => {
    const { unsentImages } = account.getState()
    return {
      ...runtime,
      savedLogoUrl: unsentImages.includes('logo') ? runtime.savedLogoUrl : null,
      savedBannerUrl: unsentImages.includes('banner') ? runtime.savedBannerUrl : null,
    }
  }

  /** Upload the chosen images and send nothing else, as the section's details are locked. */
  const saveOnlyImages = async (section: ManagedSetupSection): Promise<ManagedSetupSaveOutcome> => {
    try {
      await savePendingImages(vendorId, store.getState().runtime, { isCurrent, onUploaded: recordUpload })
      return isCurrent() ? { kind: 'saved' } : { kind: 'ended' }
    } catch (error) {
      if (!isCurrent()) return { kind: 'ended' }
      if (!(error instanceof ImageSaveError)) return failure(section, error)
      rereadFailedImages(error)
      return { kind: 'images-failed', issues: error.issues }
    } finally {
      accountWritten(section, false)
      // Stored by the upload itself, so no save of the details is still to carry them.
      account.setState({ unsentImages: [] })
    }
  }

  const save = async (section: ManagedSetupSection): Promise<ManagedSetupSaveOutcome> => {
    if (!isCurrent()) return { kind: 'ended' }
    // As it was when saving was asked for: images only, even if the store turns out to be open by now.
    const imagesOnly = onlyImages(section)
    // Another tab or device may have changed the account while this page was away.
    if (!isLoaded(section)) {
      try {
        await load(section)
      } catch (error) {
        return isCurrent() ? failure(section, error) : { kind: 'ended' }
      }
    }
    if (!isCurrent() || !context) return { kind: 'ended' }
    if (imagesOnly) return saveOnlyImages(section)
    const locked = section.lock(context)
    if (locked) return { kind: 'locked', message: locked }
    const issues = section.validate(store.getState())
    if (issues.length) return { kind: 'invalid', issues }

    const { step } = section
    const state = store.getState()
    // Loading the section recorded the other checkout section's saved values.
    const sent = savesCheckout(step)
      ? checkoutWriteInput(step, state.draft, state.runtime, state.savedBaselines)!
      : { draft: stepSaveDraft(step, state), runtime: section.usesImages ? withImagesToSend(state.runtime) : state.runtime }
    let authored = false
    const assertCurrent = () => {
      if (!isCurrent()) throw new Error('This store is no longer open here, so saving stopped.')
    }
    try {
      await persistStep(step, vendorId, sent.draft, sent.runtime, (assignment) => {
        if (isCurrent()) store.getState().recordAssignment(assignment)
      }, (entry) => {
        authored = true
        // Throws before the entry is assigned: the steps make no such check themselves.
        assertCurrent()
        store.getState().recordCreatedEntry(entry)
      }, state.accountCatalog.skuIds, {
        isCurrent: () => isCurrent() && !lockOf(section),
        onUploaded: recordUpload,
        onUploadedQr: (file, url) => {
          store.getState().recordUploadedUpiQr(file, url)
        },
      }, isCurrent)
    } catch (error) {
      accountWritten(section, authored)
      if (!isCurrent()) return { kind: 'ended' }
      if (error instanceof ImageSaveError) {
        rereadFailedImages(error)
        return { kind: 'images-failed', issues: error.issues }
      }
      if (error instanceof UpiQrSaveError) return { kind: 'invalid', issues: error.issues }
      await keepStoredPart(section)
      if (!isCurrent()) return { kind: 'ended' }
      // Store details also stop when the store stops being open part way.
      const lockedNow = section.usesImages && lockOf(section)
      if (!lockedNow) return failure(section, error)
      // Any image uploaded first is stored, and no details can follow it now.
      account.setState({ unsentImages: [] })
      return { kind: 'locked', message: lockedNow }
    }
    accountWritten(section, authored)
    if (!isCurrent()) return { kind: 'ended' }
    for (const resource of savedResources(step)) unsettled.delete(resource as ManagedSetupResource)
    const latest = store.getState()
    if (savesCheckout(step)) {
      latest.recordSavedBaselines({ 7: stepSnapshot(7, sent.draft, sent.runtime), 8: stepSnapshot(8, sent.draft, sent.runtime) })
      account.setState({ checkoutSaved: true })
    } else {
      // Read after the save: authored entries and new sizes have taken their stored ids.
      latest.recordSavedBaselines({ [step]: stepSnapshot(step, stepSaveDraft(step, latest), latest.runtime) })
    }
    latest.completeStep(step, latest.draft.currentStep)
    if (section.usesImages) account.setState({ unsentImages: [] })
    if (section.storedWhole) {
      // The server trims, rewrites and drops some details, so what it holds is the saved copy that
      // later edits start from. Unread, what was sent stands until the next load.
      forgetReads(section)
      await load(section).catch(() => undefined)
      if (!isCurrent()) return { kind: 'ended' }
    }
    return { kind: 'saved' }
  }

  /**
   * Put the section back to its saved copy. Returns whether everything it needs is still loaded;
   * after a failed save that could not be read back, it must be loaded again.
   */
  const discard = (section: ManagedSetupSection): boolean => {
    const state = store.getState()
    const baseline = state.savedBaselines[section.step] as
      (Partial<VendorOnboardingDraftV1> & Partial<RuntimeInput> & { businessName?: string }) | undefined
    if (baseline) {
      const { businessName = state.draft.business.businessName, paymentDetails, orderWhatsapp, supportWhatsapp, ...saved } = baseline
      const { runtime } = state
      const draft = { ...state.draft, ...saved, business: { ...state.draft.business, businessName } }
      // Unsaved picks under what just left go with it; anything saved stays, whatever it is under.
      const keep = { products: new Set(state.savedBaselines[5]?.products.map((item) => item.id)), skus: new Set(state.savedBaselines[6]?.skus.map((item) => item.id)) }
      const products = draft.products.filter((product) => keep.products.has(product.id)
        || draft.categories.some((category) => category.id === product.categoryId))
      const skus = draft.skus.filter((sku) => keep.skus.has(sku.id) || products.some((product) => product.id === sku.productId))
      writeDraft({ ...draft, products, skus }, withoutSteps(state.fieldEdits, [section.step]), {
        paymentDetails: paymentDetails ?? runtime.paymentDetails, orderWhatsapp, supportWhatsapp,
      })
    }
    if (section.usesImages) {
      dropChosenImages()
      // What was uploaded is stored, as an upload from Settings is; only the choice to save it goes.
      account.setState({ unsentImages: [] })
    }
    for (const resource of section.resources) if (unsettled.delete(resource)) delete readAt[resource]
    return isLoaded(section)
  }

  return {
    store,
    account,
    /** Begin the visit. Lists and account data from an earlier one are read again. */
    start() {
      active = true
      ownerId = useAuthStore.getState().user?.id ?? null
      invalidateOnboardingResources(vendorId, ['categories', 'products', 'skus', 'checkout', 'profile', 'storefront', 'logo', 'banner'])
      invalidateReferenceCache()
      for (const kind of IMAGE_KINDS) {
        imageVersion[kind] += 1
        delete imageReadAt[kind]
      }
      account.setState({ images: UNREAD_IMAGES, unsentImages: [] })
    },
    end() {
      active = false
      dropChosenImages()
    },
    applyContext,
    /** Make the section the one being edited; `false` when it must be loaded first. */
    open(section: ManagedSetupSection): boolean {
      store.getState().goToStep(section.step)
      return isLoaded(section)
    },
    load,
    /** Read one image again after its read failed. */
    retryImage(kind: VendorImageKind) {
      if (isCurrent() && account.getState().images[kind] === 'failed') readImage(kind)
    },
    save,
    discard,
  }
}

export type ManagedSetupSession = ReturnType<typeof createManagedSetupSession>
