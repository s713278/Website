import { createEmptyRuntimeState } from '../data/onboarding-defaults'
import { ONBOARDING_THEME_PRESETS, storefrontPatchForPreset } from '../data/onboarding-theme-presets'
import type {
  OnboardingRuntimeState,
  OnboardingStep,
  ValidationIssue,
  VendorOnboardingDraftV1,
} from '../types/onboarding'

/**
 * Setup progress, unsaved input and where a save lands, kept apart.
 *
 * Saved progress is the account's: the vendor context's `next_step` decides which steps are
 * done and reachable, and only a confirmed save adds to it in a visit. Unsaved input is what
 * differs from the step's last saved values. An edit never takes progress away, so changing
 * an earlier step and changing it back leaves nothing pending and nothing locked.
 */

/** The steps an account copy, and so a saved baseline, can describe. */
export const ACCOUNT_STEPS = [3, 4, 5, 6, 7, 8, 9] as const satisfies readonly OnboardingStep[]
export type AccountStep = (typeof ACCOUNT_STEPS)[number]

/** What each step owns: the part of the draft it saves, plus any runtime-only fields. */
export type StepSnapshots = {
  3: Pick<VendorOnboardingDraftV1['business'], 'businessType'>
  4: Pick<VendorOnboardingDraftV1, 'categories'>
  5: Pick<VendorOnboardingDraftV1, 'products'>
  6: Pick<VendorOnboardingDraftV1, 'skus'>
  7: Pick<VendorOnboardingDraftV1, 'delivery'>
  8: Pick<VendorOnboardingDraftV1, 'payments'> & Pick<OnboardingRuntimeState, 'paymentDetails'>
  9: Pick<VendorOnboardingDraftV1['business'], 'businessName'>
    & Pick<VendorOnboardingDraftV1, 'storefront'>
    & Pick<OnboardingRuntimeState, 'orderWhatsapp' | 'supportWhatsapp'>
}

/**
 * Each step's last saved values: what an account read returned, or what a confirmed save
 * sent. In memory only and reset on every entry, because Step 8's payment details are
 * private and must never reach browser storage.
 */
export type SavedBaselines = { [S in AccountStep]?: StepSnapshots[S] }

/** Snapshot keys that live in runtime state rather than the persisted draft. */
const RUNTIME_KEYS = new Set(['paymentDetails', 'orderWhatsapp', 'supportWhatsapp'])

export function isAccountStep(step: OnboardingStep): step is AccountStep {
  return step >= 3 && step <= 9
}

export function stepSnapshot<S extends AccountStep>(
  step: S,
  draft: VendorOnboardingDraftV1,
  runtime: Pick<OnboardingRuntimeState, 'paymentDetails' | 'orderWhatsapp' | 'supportWhatsapp'>,
): StepSnapshots[S] {
  const snapshots: { [K in AccountStep]: () => StepSnapshots[K] } = {
    3: () => ({ businessType: draft.business.businessType }),
    4: () => ({ categories: draft.categories }),
    5: () => ({ products: draft.products }),
    6: () => ({ skus: draft.skus }),
    7: () => ({ delivery: draft.delivery }),
    8: () => ({ payments: draft.payments, paymentDetails: runtime.paymentDetails }),
    9: () => ({
      businessName: draft.business.businessName,
      storefront: draft.storefront,
      orderWhatsapp: runtime.orderWhatsapp,
      supportWhatsapp: runtime.supportWhatsapp,
    }),
  }
  return snapshots[step]()
}

/**
 * A business type as compared: by id only, because the vendor record names a type without the
 * icon and order the business type list adds.
 */
export function businessTypeIdOf(value: unknown): number | null {
  return (value as { id: number } | null)?.id ?? null
}

function sameValues(a: object, b: object, draftOnly: boolean): boolean {
  const keys = Object.keys(a).filter((key) => !draftOnly || !RUNTIME_KEYS.has(key))
  const pick = (value: object) => keys.map((key) => {
    const part = (value as Record<string, unknown>)[key]
    return key === 'businessType' ? businessTypeIdOf(part) : part
  })
  const left = pick(a)
  const right = pick(b)
  if (left.every((part, index) => part === right[index])) return true
  return JSON.stringify(left) === JSON.stringify(right)
}

/**
 * Whether the step's persisted draft section still matches its saved baseline. `null` when
 * no baseline is known this visit. Runtime fields are left out: the persisted edited set
 * only says which draft sections outrank the account copy.
 */
export function draftMatchesBaseline(
  step: AccountStep,
  draft: VendorOnboardingDraftV1,
  baselines: SavedBaselines,
): boolean | null {
  const baseline = baselines[step]
  if (!baseline) return null
  return sameValues(baseline, stepSnapshot(step, draft, createEmptyRuntimeState()), true)
}

type PendingState = {
  draft: VendorOnboardingDraftV1
  runtime: OnboardingRuntimeState
  editedSteps: readonly OnboardingStep[]
  savedBaselines: SavedBaselines
}

/**
 * Steps 3-9 holding input that has not been saved. Against a known baseline that is any
 * difference, runtime fields included, so reverting a change leaves nothing pending. Without
 * one (a step not read this visit, or the demo before its first simulated save) the persisted
 * edited set stands in. A chosen but unsent logo, banner or UPI QR is always pending.
 */
export function pendingSteps(state: PendingState): AccountStep[] {
  return ACCOUNT_STEPS.filter((step) => {
    if (step === 9 && (state.runtime.logoFile || state.runtime.bannerFile)) return true
    if (step === 8 && state.runtime.upiQrFile) return true
    const baseline = state.savedBaselines[step]
    if (!baseline) return state.editedSteps.includes(step)
    return !sameValues(baseline, stepSnapshot(step, state.draft, state.runtime), false)
  })
}

const PENDING_SUBJECT: Record<Exclude<AccountStep, 9>, string> = {
  3: 'business type',
  4: 'categories',
  5: 'products',
  6: 'sizes and prices',
  7: 'delivery',
  8: 'payments',
}

/**
 * Submission waits until the input of Steps 3-8 is saved or undone. Step 9 never waits:
 * submitting saves it first. A step that already has a more specific item in `listed` (such as
 * "Add a size for …") gets no generic line as well.
 */
export function pendingEditIssues(steps: readonly AccountStep[], listed: readonly ValidationIssue[] = []): ValidationIssue[] {
  const blocking = steps.filter((step): step is Exclude<AccountStep, 9> => step !== 9)
  return blocking.filter((step) => !listed.some((item) => item.step === step)).map((step) => ({
    step,
    field: `pending-step-${step}`,
    message: `Save or undo your changes to ${PENDING_SUBJECT[step]}.`,
  }))
}

type Step9State = PendingState & { fieldEdits: Partial<Record<string, { saved?: unknown }>> }

/** Step 9's draft fields, keyed as `fieldEdits` keys them, and what the vendor calls each. */
const STEP9_LABELS: readonly (readonly [string, string])[] = [
  ['businessName', 'Store name'],
  ['storefront.storeName', 'Store name'],
  ['storefront.tagline', 'Tagline'],
  ['storefront.businessLocation', 'Location'],
  ['orderWhatsapp', 'Order WhatsApp'],
  ['supportWhatsapp', 'Support WhatsApp'],
  ['storefront.instagram', 'Instagram'],
  ['storefront.themePreset', 'Theme'],
  ['storefront.primaryColor', 'Colors'],
  ['storefront.accentColor', 'Colors'],
  ['storefront.backgroundColor', 'Colors'],
  ['storefront.textColor', 'Colors'],
  ['storefront.fontFamily', 'Font'],
  ['storefront.buttonShape', 'Button shape'],
  ['storefront.cardStyle', 'Card style'],
  ['storefront.welcomeMessage', 'Messages'],
  ['storefront.announcementBar', 'Messages'],
  ['storefront.heroBadges', 'Hero badges'],
  ['storefront.trustStrip', 'Trust strip'],
]

function step9Value(snapshot: StepSnapshots[9], key: string): unknown {
  return key.startsWith('storefront.')
    ? (snapshot.storefront as unknown as Record<string, unknown>)[key.slice('storefront.'.length)]
    : (snapshot as unknown as Record<string, unknown>)[key]
}

/**
 * What differs on Step 9, as the vendor would name it. Against the saved values when known,
 * else from the recorded unsaved fields. A picked theme stands for the colors and font it set.
 */
export function changedStep9Labels(state: Step9State): string[] {
  const current = stepSnapshot(9, state.draft, state.runtime)
  const saved = state.savedBaselines[9]
  const changed = STEP9_LABELS.map(([key]) => key).filter((key) => saved
    ? JSON.stringify(step9Value(saved, key)) !== JSON.stringify(step9Value(current, key))
    : key in state.fieldEdits)
    // Picking a color or font of one's own clears the theme, which is not a theme change.
    .filter((key) => key !== 'storefront.themePreset' || current.storefront.themePreset !== null)
  const preset = changed.includes('storefront.themePreset')
    ? ONBOARDING_THEME_PRESETS.find((item) => item.id === current.storefront.themePreset)
    : undefined
  const bundled: Record<string, unknown> = preset ? storefrontPatchForPreset(preset) : {}
  const labels = STEP9_LABELS.filter(([key]) => {
    if (!changed.includes(key)) return false
    const field = key.slice('storefront.'.length)
    // A color or font picked over the theme is still its own change.
    return field === 'themePreset' || !(field in bundled) || bundled[field] !== step9Value(current, key)
  }).map(([, label]) => label)
  if (state.runtime.logoFile) labels.push('Logo')
  if (state.runtime.bannerFile) labels.push('Banner')
  return [...new Set(labels)]
}

export function formatStep9Labels(labels: readonly string[]): string {
  const shown = labels.slice(0, 3).join(', ')
  return labels.length > 3 ? `${shown} +${labels.length - 3} more` : shown
}

/**
 * Whether every pending Step 9 change can be put back without guessing: the saved values are
 * known, only chosen images are pending, or each edited field records the value it started
 * from. WhatsApp numbers record none, so a typed one needs the saved values.
 */
export function canDiscardStep9(state: Step9State): boolean {
  if (!pendingSteps(state).includes(9)) return false
  if (state.savedBaselines[9] || !state.editedSteps.includes(9)) return true
  const edits = Object.entries(state.fieldEdits)
    .filter(([field]) => field === 'businessName' || field.startsWith('storefront.'))
  return edits.length > 0 && edits.every(([, edit]) => edit !== undefined && 'saved' in edit)
    && !state.runtime.orderWhatsapp && !state.runtime.supportWhatsapp
}

/**
 * The step a save returns to, after a move from `from` to `to`.
 *
 * Going back from a setup step remembers where the vendor was, and browsing other earlier
 * steps keeps it; reaching it, or anything past it, forgets it. Identity steps never take
 * part. In memory only: an entry or reload opens the account's `next_step` instead.
 */
export function returnStepAfterMove(
  returnStep: OnboardingStep | null,
  from: OnboardingStep,
  to: OnboardingStep,
): OnboardingStep | null {
  if (to < 3 || from < 3) return null
  if (returnStep !== null) return to >= returnStep ? null : returnStep
  return to < from ? from : null
}

/** Where a successful save of `step` lands: the remembered step, or the next one. */
export function stepAfterSave(step: OnboardingStep, returnStep: OnboardingStep | null): OnboardingStep {
  if (returnStep !== null && returnStep > step) return returnStep
  return Math.min(step + 1, 10) as OnboardingStep
}

/** The steps the account reports done: everything before the one it opens on. */
export function completedBefore(openAt: OnboardingStep): OnboardingStep[] {
  return ([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as OnboardingStep[]).filter((step) => step < openAt)
}

/**
 * The draft and runtime a Step 7 or 8 save sends. The two share one full checkout write, so
 * the other step's section comes from its last saved values, never its pending edits. `null`
 * while those values are unknown: the caller reads the account's checkout first.
 */
export function checkoutWriteInput(
  step: 7 | 8,
  draft: VendorOnboardingDraftV1,
  runtime: OnboardingRuntimeState,
  baselines: SavedBaselines,
): { draft: VendorOnboardingDraftV1; runtime: OnboardingRuntimeState } | null {
  if (step === 7) {
    const payments = baselines[8]
    if (!payments) return null
    return {
      draft: { ...draft, payments: payments.payments },
      runtime: { ...runtime, paymentDetails: payments.paymentDetails },
    }
  }
  const delivery = baselines[7]
  if (!delivery) return null
  return { draft: { ...draft, delivery: delivery.delivery }, runtime }
}
