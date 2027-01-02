import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle2Icon,
  ChevronRightIcon,
  CircleAlertIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  LayoutDashboardIcon,
  MessageSquareIcon,
  PencilIcon,
  PlusIcon,
  QrCodeIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/shared/components/ui'
import { storefrontUrl } from '@/shared/lib/store-link'
import { isApprovalGranted } from '../../lib/onboarding-account-status'
import { buildReviewSummary } from '../../lib/onboarding-review-summary'
import { readinessIssues } from '../../lib/onboarding-validation'
import { pendingEditIssues, pendingSteps } from '../../lib/onboarding-progress'
import { withSavedCatalog } from '../../lib/onboarding-saved-catalog'
import { useSavedCatalog } from '../../hooks/use-saved-catalog'
import { StoreSharePanels } from '../StoreSharePanels'
import {
  selectCategoryLimit,
  selectProductLimit,
  selectSkuLimit,
  useOnboardingStore,
} from '../../store/onboarding-store'
import type {
  OnboardingRuntimeState,
  StoreSubmission,
  OnboardingStep,
  ValidationIssue,
  VendorOnboardingDraftV1,
} from '../../types/onboarding'
import { brandOutline, FieldError, Hint } from './StepPrimitives'
import { UnsavedStoreReview } from './UnsavedStoreNotice'

const card = 'rounded-xl border border-[var(--ob-line)] bg-[var(--ob-sheet)] shadow-[0_1px_2px_rgba(16,36,29,0.04)]'

function ShareStore({ submission }: { submission: StoreSubmission }) {
  const [copied, setCopied] = useState(false)
  const approved = isApprovalGranted(submission.approvalStatus)
  const identifier = submission.storeIdentifier
  const url = identifier ? storefrontUrl(identifier) : null
  const shareable = approved && Boolean(url)

  const copy = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className={cn(card, 'space-y-3 p-4')}>
      <h3 className="font-display text-sm font-semibold text-[var(--ob-ink)]">Share your store</h3>
      {!shareable ? (
        <p className="text-sm leading-6 text-[var(--ob-ink-soft)]">
          Sharing unlocks once MithraDirect approves your store. Until then the link would not open
          for anyone you sent it to.
        </p>
      ) : (
        <p className="break-all rounded-lg border border-[var(--ob-line)] bg-[var(--ob-canvas)] px-3 py-2 text-sm text-[var(--ob-ink)]">{url}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className={brandOutline} disabled={!shareable} onClick={() => void copy()}>
          <CopyIcon className="size-4" /> {copied ? 'Copied' : 'Copy link'}
        </Button>
        <Button size="sm" variant="outline" className={brandOutline} disabled={!shareable} asChild={shareable}>
          {shareable && url ? (
            <a href={`https://wa.me/?text=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">
              <MessageSquareIcon className="size-4" /> WhatsApp
            </a>
          ) : (
            // No wrapper element: the button lays out its own children, so a span would stack them.
            <>
              <MessageSquareIcon className="size-4" /> WhatsApp
            </>
          )}
        </Button>
        <Button size="sm" variant="outline" className={brandOutline} disabled title="QR sharing is not built yet">
          <QrCodeIcon className="size-4" /> QR code
        </Button>
      </div>
    </div>
  )
}

/** The headline of a finished Step 10: submitted, live, or saved as a private preview. */
function StatusBanner({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-[color-mix(in_srgb,var(--ob-brand)_30%,var(--ob-line))] bg-[var(--ob-brand-soft)] p-5 text-[var(--ob-ink)]">
      <span
        aria-hidden="true"
        className="grid size-10 place-items-center rounded-full bg-[var(--ob-sheet)] text-[var(--ob-brand-ink)] ring-1 ring-[color-mix(in_srgb,var(--ob-brand)_25%,var(--ob-line))] [&>svg]:size-5"
      >
        {icon}
      </span>
      <h3 className="mt-3 font-display text-xl font-semibold">{title}</h3>
      <p className="mt-1.5 text-sm leading-6">{children}</p>
    </div>
  )
}

function SubmissionStatus({
  submission,
  onGoToStep,
  storeName,
}: {
  submission: StoreSubmission
  onGoToStep: (step: OnboardingStep) => void
  storeName: string
}) {
  const approved = isApprovalGranted(submission.approvalStatus)
  return (
    <div className="space-y-5">
      <StatusBanner
        icon={approved ? <CheckCircle2Icon /> : <ClockIcon />}
        title={approved ? 'Your store is live' : 'Under review'}
      >
        {approved
          ? 'Customers can order from your storefront.'
          : 'Customers can reach your storefront after approval.'}
      </StatusBanner>
      {approved && submission.storeIdentifier ? (
        <StoreSharePanels identifier={submission.storeIdentifier} storeName={storeName} />
      ) : (
        <ShareStore submission={submission} />
      )}
      {/* A submitted store lands here, on Step 10, so the one thing it can still do — grow
          its catalog — needs a way in from here or it stays hidden behind the stepper.
          Sizes become available once the store is approved. */}
      <div className={cn(card, 'p-4')}>
        <h3 className="font-display text-sm font-semibold text-[var(--ob-ink)]">Add more to your catalog</h3>
        <p className="mt-1 text-sm leading-6 text-[var(--ob-ink-soft)]">
          {approved
            ? 'Add categories, products, and sizes within your plan limits. Existing setup is locked.'
            : 'Add categories and products while you wait. Sizes and prices unlock after approval.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className={brandOutline} onClick={() => onGoToStep(4)}><PlusIcon className="size-4" /> Categories</Button>
          <Button variant="outline" size="sm" className={brandOutline} onClick={() => onGoToStep(5)}><PlusIcon className="size-4" /> Products</Button>
          {approved ? <Button variant="outline" size="sm" className={brandOutline} onClick={() => onGoToStep(6)}><PlusIcon className="size-4" /> Sizes</Button> : null}
        </div>
      </div>
      {approved ? (
        <Button asChild>
          <Link to="/vendor"><LayoutDashboardIcon /> Go to dashboard</Link>
        </Button>
      ) : null}
    </div>
  )
}

function BriefChips({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <span className="font-normal text-[var(--ob-ink-soft)]">{empty}</span>
  return (
    <span className="flex flex-wrap justify-end gap-1">
      {items.map((item) => (
        <span key={item} className="rounded-full bg-[var(--ob-brand-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--ob-brand-ink)]">
          {item}
        </span>
      ))}
    </span>
  )
}

/** `numeric` lines up counts and phone numbers with tabular figures. */
function BriefRow({ label, numeric, children }: { label: string; numeric?: boolean; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <dt className="shrink-0 text-[var(--ob-ink-soft)]">{label}</dt>
      <dd className={cn('min-w-0 text-right font-medium break-words text-[var(--ob-ink)]', numeric && 'ob-numeric')}>{children}</dd>
    </div>
  )
}

function BriefGroup({
  title,
  editStep,
  onGoToStep,
  children,
}: {
  title: string
  editStep: OnboardingStep
  onGoToStep: (step: OnboardingStep) => void
  children: ReactNode
}) {
  return (
    <section className={card}>
      <div className="flex items-center justify-between gap-3 border-b border-[var(--ob-line-soft)] py-1.5 pr-2 pl-4">
        <h3 className="font-display text-sm font-semibold text-[var(--ob-ink)]">{title}</h3>
        {/* Routes through the wizard's `navigateToStep`, so it lands on the first editable
            step of this area and honours the same navigation floor as the stepper. */}
        <Button
          variant="ghost"
          size="sm"
          className="text-[var(--ob-brand-ink)] hover:bg-[var(--ob-brand-soft)] hover:text-[var(--ob-brand-ink)] dark:hover:bg-[var(--ob-brand-soft)]"
          aria-label={`Edit ${title.toLowerCase()}`}
          onClick={() => onGoToStep(editStep)}
        >
          <PencilIcon className="size-4" /> Edit
        </Button>
      </div>
      <dl className="divide-y divide-[var(--ob-line-soft)] px-4 text-sm">{children}</dl>
    </section>
  )
}

/**
 * The compact account of the store the vendor has configured — catalog, checkout options, and store
 * identity — each group carrying a way back to the step that owns it. Values come from the
 * pure `buildReviewSummary`, which drops credentials, so this component only lays them out.
 */
function JourneyBrief({
  draft,
  runtime,
  onGoToStep,
}: {
  draft: VendorOnboardingDraftV1
  runtime: OnboardingRuntimeState
  onGoToStep: (step: OnboardingStep) => void
}) {
  const { catalog, orders, store } = buildReviewSummary(draft, runtime)
  const categoryChips = [
    ...catalog.categoryNames,
    ...(catalog.extraCategoryCount ? [`+${catalog.extraCategoryCount}`] : []),
  ]
  return (
    <div className="space-y-3" aria-label="Store summary">
      <BriefGroup title="Catalog" editStep={3} onGoToStep={onGoToStep}>
        <BriefRow label="Business type">{catalog.businessType ?? <span className="font-normal text-[var(--ob-ink-soft)]">Not selected</span>}</BriefRow>
        <BriefRow label="Categories"><BriefChips items={categoryChips} empty="None chosen" /></BriefRow>
        <BriefRow label="Products" numeric>{catalog.productCount}</BriefRow>
        <BriefRow label="Sizes" numeric>{catalog.activeSizeCount} active · {catalog.inactiveSizeCount} inactive</BriefRow>
      </BriefGroup>

      <BriefGroup title="Checkout Options" editStep={7} onGoToStep={onGoToStep}>
        <BriefRow label="Fulfilment">{orders.fulfilment}</BriefRow>
        <BriefRow label="Payments"><BriefChips items={orders.paymentMethods} empty="None selected" /></BriefRow>
        <BriefRow label="Order WhatsApp" numeric>{orders.orderWhatsapp ?? <span className="font-normal text-[var(--ob-ink-soft)]">Not added</span>}</BriefRow>
        {orders.supportWhatsapp ? <BriefRow label="Support WhatsApp" numeric>{orders.supportWhatsapp}</BriefRow> : null}
      </BriefGroup>

      <BriefGroup title="Store" editStep={9} onGoToStep={onGoToStep}>
        <BriefRow label="Store name">{store.storeName ?? <span className="font-normal text-[var(--ob-ink-soft)]">Not named</span>}</BriefRow>
        <BriefRow label="Location">{store.businessLocation ?? <span className="font-normal text-[var(--ob-ink-soft)]">Not added</span>}</BriefRow>
      </BriefGroup>
    </div>
  )
}

export function ReviewStep({
  issues: shownIssues,
  onGoToStep,
  submitsToAccount,
}: {
  /**
   * The wizard's shown issues. Only Step 10's own (a failed submission, a blocked sample
   * catalog — both on field `store-name`) render here; readiness issues for Steps 3-9 are
   * recomputed below and listed on their own.
   */
  issues: ValidationIssue[]
  onGoToStep: (step: OnboardingStep) => void
  /**
   * Whether pressing the primary action will submit to the vendor account (live) rather than
   * save a private in-browser preview (demo or sample). Owned by the wizard because only it
   * knows the session and catalog source; it drives the consequence sentence's mode-accurate copy.
   */
  submitsToAccount: boolean
}) {
  const draft = useOnboardingStore((state) => state.draft)
  const runtime = useOnboardingStore((state) => state.runtime)
  const storeSubmission = useOnboardingStore((state) => state.storeSubmission)
  const categoryLimit = useOnboardingStore(selectCategoryLimit)
  const productLimit = useOnboardingStore(selectProductLimit)
  const skuLimit = useOnboardingStore(selectSkuLimit)
  const accountCatalog = useOnboardingStore((state) => state.accountCatalog)
  const measurementCatalog = useOnboardingStore((state) => state.measurementCatalog)
  const editedSteps = useOnboardingStore((state) => state.editedSteps)
  const savedBaselines = useOnboardingStore((state) => state.savedBaselines)
  // The catalog is counted and judged as saved; its unsaved input is one pending line per step.
  const savedCatalog = useSavedCatalog()
  const savedDraft = withSavedCatalog(draft, savedCatalog)
  const specific = readinessIssues(savedDraft, runtime, categoryLimit, measurementCatalog, {
    maxProducts: productLimit,
    maxSkus: skuLimit,
    account: accountCatalog,
  })
  // Unsaved changes on an earlier step come first: they are the work still to finish there.
  const issues = [...pendingEditIssues(pendingSteps({ draft, runtime, editedSteps, savedBaselines }), specific), ...specific]
  const submitIssues = shownIssues.filter((item) => item.step === 10)
  const completed =
    draft.publication.state === 'prototype-complete' &&
    draft.completedSteps.includes(10) &&
    Boolean(draft.publication.draftSlug)

  if (storeSubmission) {
    const storeName = draft.storefront.storeName.trim() || draft.business.businessName.trim() || 'your shop'
    return <SubmissionStatus submission={storeSubmission} onGoToStep={onGoToStep} storeName={storeName} />
  }

  if (!completed) {
    return (
      <div className="space-y-5">
        <div
          className={cn(
            'flex gap-3 rounded-xl border p-4',
            issues.length
              ? 'border-[color-mix(in_srgb,var(--md-warning)_35%,var(--ob-line))] bg-amber-50 text-amber-900 dark:bg-amber-950/35 dark:text-amber-100'
              : 'border-[color-mix(in_srgb,var(--ob-brand)_30%,var(--ob-line))] bg-[var(--ob-brand-soft)] text-[var(--ob-ink)]',
          )}
        >
          {issues.length ? (
            <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-300" />
          ) : (
            <CheckCircle2Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[var(--ob-brand-ink)]" />
          )}
          <div className="min-w-0">
            <h3 className="font-display font-semibold">{issues.length ? `${issues.length} readiness item${issues.length === 1 ? '' : 's'} to resolve` : 'Your store is ready'}</h3>
            {issues.length ? <p className="mt-1 text-sm leading-6">Fix these items before submitting.</p> : null}
          </div>
        </div>
        {specific.some((item) => item.step === 9) ? null : <UnsavedStoreReview submitsToAccount={submitsToAccount} />}
        {/* Readiness issues stay prominent and actionable, above the brief rather than hidden
            by it: the brief is the recap, the list is the work still to do. */}
        {issues.length ? (
          <ul id="readiness-issues" className="space-y-2" aria-label="Readiness issues">
            {issues.map((item, index) => (
              <li key={`${item.step}-${item.field}-${index}`}>
                <button
                  type="button"
                  onClick={() => onGoToStep(item.step)}
                  className={cn(
                    card,
                    'group flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-left text-sm text-[var(--ob-ink)] outline-none transition-[border-color,background-color] duration-150 hover:border-[color-mix(in_srgb,var(--ob-brand)_50%,var(--ob-line))] hover:bg-[var(--ob-brand-soft)]/50 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)] motion-reduce:transition-none',
                  )}
                >
                  <span className="min-w-0">{item.message}</span>
                  <span className="ob-numeric flex shrink-0 items-center gap-1 font-semibold text-[var(--ob-brand-ink)]">
                    Step {item.step}
                    <ChevronRightIcon aria-hidden="true" className="size-4 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {/* The journey brief is shown on every visit to Step 10, resolved or not. */}
        <JourneyBrief draft={savedDraft} runtime={runtime} onGoToStep={onGoToStep} />
        {/* A submission failure sits beside the action that raised it. Step 10 renders no
            store-name input, so this container takes the field's id as the focus target. */}
        {submitIssues.length ? (
          <div id="store-name" aria-describedby="store-name-error">
            <FieldError issues={submitIssues} field="store-name" />
          </div>
        ) : null}
        {/* The consequence sentence sits immediately above the primary action in the footer. */}
        <p className="text-sm leading-6 text-[var(--ob-ink-soft)]">
          {submitsToAccount
            ? 'Submitting sends your store for review. Setup stays locked while it is reviewed, except for adding categories and products.'
            : 'This saves a private preview in this browser only.'}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <StatusBanner icon={<CheckCircle2Icon />} title="Private preview saved">
        This preview is not public.
      </StatusBanner>
      <Hint tone="warning">
        <h3 className="font-display font-semibold">Private fields are not stored</h3>
        <p className="mt-1 leading-6">Contact and payment details, OTPs, and images are not stored.</p>
      </Hint>
      <Button asChild><Link to={`/onboarding/preview/${draft.publication.draftSlug}`}><ExternalLinkIcon /> Open private preview</Link></Button>
    </div>
  )
}
