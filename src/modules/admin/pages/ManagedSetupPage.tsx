import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type MouseEvent } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { useManagedSetup } from '@/modules/admin/hooks/use-managed-setup'
import { opensElsewhere, useUnsavedChangesGuard } from '@/modules/admin/hooks/use-unsaved-changes-guard'
import {
  MANAGED_SETUP_SECTIONS,
  managedSetupSection,
  type ManagedSetupSectionId,
  type ManagedSetupSectionProps,
} from '@/modules/admin/lib/managed-setup-sections'
import { StepNotice } from '@/modules/vendor/components/onboarding/AccessNotice'
import { CategoryStep, ProductStep } from '@/modules/vendor/components/onboarding/CatalogSteps'
import { useOnboardingFeedback } from '@/modules/vendor/components/onboarding/onboarding-feedback'
import { OnboardingFeedbackProvider } from '@/modules/vendor/components/onboarding/OnboardingFeedbackProvider'
import { SkuStep } from '@/modules/vendor/components/onboarding/OperationsSteps'
import { SetupCopyContext, type SetupCopy } from '@/modules/vendor/components/onboarding/setup-copy'
import type { RequestConfirmation } from '@/modules/vendor/components/onboarding/StepPrimitives'
import { useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import { catalogDependencyGaps, stepsNeedingAttention } from '@/modules/vendor/lib/onboarding-catalog-dependencies'
import { focusSetupField } from '@/modules/vendor/lib/onboarding-focus'
import { savedCatalog } from '@/modules/vendor/lib/onboarding-saved-catalog'
import {
  selectStoreIsApproved,
  selectStoreIsSubmitted,
  type OnboardingStore,
} from '@/modules/vendor/store/onboarding-store'
import { OnboardingStoreContext } from '@/modules/vendor/store/onboarding-store-context'
import type { ValidationIssue } from '@/modules/vendor/types/onboarding'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { Button, LoadError, PageLoader } from '@/shared/components'
import { ConfirmDialog, type ConfirmDialogState } from '@/shared/components/ConfirmDialog'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { cn } from '@/shared/lib/utils'

/** Each section's screen. A section added to the registry fails to compile until it has one. */
const SECTION_SCREENS: Record<ManagedSetupSectionId, ComponentType<ManagedSetupSectionProps>> = {
  categories: ({ issues, confirm }) => <CategoryStep issues={issues} confirm={confirm} requiresBusinessType={false} />,
  products: ProductStep,
  sizes: SkuStep,
}

/** Setup's shared steps, worded for an administrator, who sees sections instead of step numbers. */
const ADMINISTRATOR_COPY: SetupCopy = {
  chooseCategoriesFirst: 'Save at least one category in Categories, then choose its products here.',
  chooseProductsFirst: 'Save at least one product in Products, then set its sizes here.',
  productSaved: (name) => `${name} is saved and can’t be removed here.`,
  productLimitReached: (limit) => `This store has reached its plan’s limit of ${limit} products, counting those already saved.`,
  sizeLimitReached: 'This store has reached its plan’s limit, counting sizes already saved.',
}

// The toast sits just above the save bar, pinned or in flow; the fixed lifts apply only while the
// bar is hidden. Below lg the bar itself sits above the bottom navigation.
const SAVE_BAR_LIFT = '--managed-setup-save-bar-lift'
const TOAST_VIEWPORT = '[--toast-lift:var(--managed-setup-save-bar-lift,10rem)] lg:[--toast-lift:var(--managed-setup-save-bar-lift,5.5rem)]'
const TOAST_GAP_PX = 12

/** Ref callback: publishes how far the save bar's top sits above the viewport's bottom edge. */
function liftToastAboveSaveBar(bar: HTMLDivElement) {
  const root = document.documentElement
  const update = () => {
    root.style.setProperty(SAVE_BAR_LIFT, `${Math.ceil(window.innerHeight - bar.getBoundingClientRect().top) + TOAST_GAP_PX}px`)
  }
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
  // The bar's own size, and the page above it, which moves the bar while it is in flow.
  observer?.observe(bar)
  if (bar.parentElement) observer?.observe(bar.parentElement)
  window.addEventListener('scroll', update, { passive: true })
  window.addEventListener('resize', update)
  update()
  return () => {
    observer?.disconnect()
    window.removeEventListener('scroll', update)
    window.removeEventListener('resize', update)
    root.style.removeProperty(SAVE_BAR_LIFT)
  }
}

const CLOSED_CONFIRM: ConfirmDialogState = {
  open: false,
  title: '',
  description: '',
  confirmLabel: 'Continue',
  onConfirm: () => undefined,
}

/** `recheck` marks problems validation found, which clear as they are fixed; a failed save's stay. */
type ShownIssues = {
  sectionId: string
  issues: ValidationIssue[]
  recheck?: (state: OnboardingStore) => ValidationIssue[]
  /** Nothing on screen to mark, so the toast alone says it. */
  toastOnly?: boolean
}

const isMissingChoice = (item: ValidationIssue) => item.message.startsWith('Choose ')

function ManagedSetupWorkspace() {
  const { basePath, context } = useVendorAccount()
  const [searchParams] = useSearchParams()
  const section = managedSetupSection(searchParams.get('section'))
  const { store, load, retry, dirtySections, saving, save, discardAll } = useManagedSetup(section)
  const { hold, guardLink } = useUnsavedChangesGuard()
  const feedback = useOnboardingFeedback()
  const [shown, setShown] = useState<ShownIssues | null>(null)
  const [confirmState, setConfirmState] = useState(CLOSED_CONFIRM)
  const Component = SECTION_SCREENS[section.id]
  const description = useStore(store, section.description)
  const locked = section.lock(context)
  const dirty = dirtySections.includes(section.id)

  // The indexes still true of the draft, compared item by item, so typing re-renders only when one is fixed.
  const shownHere = shown?.sectionId === section.id ? shown : null
  const standing = useStore(store, useShallow((state) => {
    if (!shownHere) return []
    const current = shownHere.recheck?.(state)
    return shownHere.issues.flatMap((item, index) => !current
      || current.some((next) => next.field === item.field && next.message === item.message) ? [index] : [])
  }))
  // Keeps its identity while the same problems stand: Sizes opens a group for newly arrived ones.
  const issues = useMemo(() => {
    const kept = new Set(standing)
    return shownHere && !shownHere.toastOnly ? shownHere.issues.filter((_, index) => kept.has(index)) : []
  }, [shownHere, standing])

  // A section saved earlier this visit and left with missing work marks it, as in setup.
  const missingWork = useStore(store, (state) => stepsNeedingAttention(
    catalogDependencyGaps(savedCatalog(state)),
    state.draft.completedSteps,
    selectStoreIsSubmitted(state),
    selectStoreIsApproved(state),
  ).some((step) => step === section.step))

  const openSection = useRef(section)
  useEffect(() => {
    openSection.current = section
    feedback.clear()
    setShown(null)
  }, [section, feedback])

  // A layout effect, so a link clicked right after the first edit is already guarded.
  const unsaved = dirtySections.length > 0 || saving
  useLayoutEffect(() => {
    if (!unsaved) return
    hold({ saving, discard: discardAll })
    return () => hold(null)
  }, [unsaved, saving, discardAll, hold])

  const switchSection = (event: MouseEvent<HTMLAnchorElement>, sectionId: string) => {
    if (opensElsewhere(event)) return
    // The open section has nowhere to go, and a running save keeps its section on screen.
    if (saving || sectionId === section.id) event.preventDefault()
    else guardLink(event)
  }

  const confirm: RequestConfirmation = (request) => setConfirmState({ ...request, open: true })

  const handleSave = async () => {
    feedback.clear()
    setShown(null)
    const outcome = await save()
    if (!outcome || outcome.kind === 'ended') return
    if (outcome.kind === 'saved') return feedback.show(`${section.label} saved.`, 'success')
    if (outcome.kind === 'locked') return feedback.show(outcome.message, 'warning')
    const found = outcome.kind === 'invalid' ? outcome.issues : [outcome.issue]
    const toastOnly = outcome.kind === 'invalid' && found.every(isMissingChoice)
    if (openSection.current !== section) {
      // The administrator has moved on; the edits are still in their section.
      return feedback.show(`${section.label} not saved. ${found[0].message}`, 'error')
    }
    setShown({ sectionId: section.id, issues: found, recheck: outcome.kind === 'invalid' ? section.validate : undefined, toastOnly })
    // Sizes marks the field itself; a problem with a whole list, or a failed save, is also announced.
    if (section.step !== 6 || outcome.kind === 'failed') feedback.show(found[0].message, 'error')
    if (!toastOnly || found[0].field.startsWith('category-products-')) focusSetupField(found[0].field, () => undefined)
  }

  return (
    <OnboardingStoreContext value={store}>
      <SetupCopyContext value={ADMINISTRATOR_COPY}>
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Catalog setup sections" className="flex w-full gap-1 rounded-full border border-[var(--vc-edge)] bg-white p-1 sm:w-auto">
              {MANAGED_SETUP_SECTIONS.map((item) => (
                <Link
                  key={item.id}
                  to={{ search: `?section=${item.id}` }}
                  onClick={(event) => switchSection(event, item.id)}
                  aria-disabled={(saving && item.id !== section.id) || undefined}
                  aria-current={item.id === section.id ? 'page' : undefined}
                  className={cn(
                    'inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold whitespace-nowrap outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--md-green-500)] aria-disabled:cursor-not-allowed aria-disabled:opacity-50 motion-reduce:transition-none sm:px-5',
                    item.id === section.id
                      ? 'bg-[var(--vc-tint)] text-[var(--vc-tint-ink)]'
                      : 'text-slate-600 hover:bg-[var(--vc-tint)] hover:text-[var(--vc-tint-ink)]',
                  )}
                >
                  {item.label}
                  {dirtySections.includes(item.id) ? (
                    <>
                      <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                      <span className="sr-only">, unsaved changes</span>
                    </>
                  ) : null}
                </Link>
              ))}
            </nav>
            <Button asChild size="sm" variant="outline" className="rounded-full bg-white max-sm:h-11">
              <Link to={`${basePath}/products`} onClick={guardLink}>
                <ArrowLeftIcon aria-hidden /> Back to Products
              </Link>
            </Button>
          </div>

          <DashboardPanel title={section.label}>
            <div className="setup-step-scope @container">
              <p className="-mt-2 mb-4 max-w-2xl text-sm leading-6 text-[var(--md-muted)]">{description}</p>
              {locked ? <div className="mb-4"><StepNotice tone="info" message={locked} /></div> : null}
              {load.status === 'loading' ? <PageLoader label={`Loading ${section.label.toLowerCase()}`} /> : null}
              {load.status === 'failed' ? <LoadError message={load.error} onRetry={retry} /> : null}
              {load.status === 'ready' ? (
                // One switch for every control: while a save runs, and while the section is locked.
                <fieldset disabled={saving || locked !== null} aria-busy={saving || undefined} className="min-w-0 border-0 p-0">
                  <Component key={section.id} issues={issues} confirm={confirm} markMissing={missingWork} />
                </fieldset>
              ) : null}
            </div>
          </DashboardPanel>

          {locked ? null : (
            <div ref={liftToastAboveSaveBar} className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 rounded-[var(--vc-radius)] border border-[var(--vc-edge)] bg-white/95 px-4 py-3 shadow-[var(--vc-shadow-lift)] backdrop-blur lg:bottom-4">
              {section.saveNote ? <p className="min-w-0 flex-1 basis-48 text-xs leading-5 text-[var(--md-muted)]">{section.saveNote}</p> : null}
              <Button
                className="h-11 px-6 max-sm:w-full"
                disabled={load.status !== 'ready' || !dirty}
                pending={saving}
                onClick={() => void handleSave()}
              >
                Save {section.label.toLowerCase()}
              </Button>
            </div>
          )}
        </div>
        <ConfirmDialog {...confirmState} onOpenChange={(open) => setConfirmState((current) => ({ ...current, open }))} />
      </SetupCopyContext>
    </OnboardingStoreContext>
  )
}

/**
 * An administrator's setup of a managed store: its catalog, one section at a time, saved in place.
 * Keyed by store and administrator, so neither can inherit the other's draft.
 */
export function ManagedSetupPage() {
  const { vendorId } = useVendorAccount()
  const userId = useAuthStore((state) => state.user?.id)
  return (
    <OnboardingFeedbackProvider viewportClassName={TOAST_VIEWPORT}>
      <ManagedSetupWorkspace key={`${vendorId}:${userId}`} />
    </OnboardingFeedbackProvider>
  )
}
