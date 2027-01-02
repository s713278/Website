import { LoadError } from '@/shared/components/LoadError'
import { StoreImageLoadNotice } from './StoreImageInput'
import { PageLoader } from '@/shared/components/PageLoader'
import { writesReachAccount } from '../../lib/onboarding-sync'
import { selectCatalogPolicy, selectCatalogSource } from '../../store/onboarding-store'
import type { OnboardingStep, ValidationIssue } from '../../types/onboarding'
import { AccessNotice, StepNotice } from './AccessNotice'
import { BusinessStep, CategoryStep, ProductStep } from './CatalogSteps'
import { OtpStep, PhoneStep } from './IdentitySteps'
import { DeliveryStep, PaymentStep, SkuStep } from './OperationsSteps'
import { StorefrontStep } from './StoreSteps'
import { ReviewStep } from './ReviewStep'
import { UnsavedStoreStrip } from './UnsavedStoreNotice'
import type { RequestConfirmation } from './StepPrimitives'
import { type AccountLoadView, submittedStepIsReadOnly } from './wizard-helpers'
import type { AccountEntry } from './wizard-account-entry'
import type { RefObject, ComponentProps } from 'react'

/** Everything under the step header: the notices, load states and the open step's form. */
export function WizardStepContent({
  currentStep,
  identitySettled,
  issues,
  inlineIssues,
  busy,
  statusMessage,
  onContinue,
  onResend,
  catalogUnlocked,
  storeIsSubmitted,
  storeIsApproved,
  contextError,
  access,
  onSelectVendor,
  onSignOut,
  stepState,
  catalogSource,
  loadView,
  entryRef,
  catalogPolicy,
  onUseSample,
  confirm,
  attentionSteps,
  stepSavesInPlace,
  onGoToStep,
  submitsToAccount,
}: {
  currentStep: OnboardingStep
  identitySettled: boolean
  issues: ValidationIssue[]
  inlineIssues: ValidationIssue[]
  busy: boolean
  statusMessage: string | null
  onContinue: () => void
  onResend: ComponentProps<typeof OtpStep>['onResend']
  catalogUnlocked: boolean
  storeIsSubmitted: boolean
  storeIsApproved: boolean
  contextError: string | null
  access: ComponentProps<typeof AccessNotice>['access']
  onSelectVendor: ComponentProps<typeof AccessNotice>['onSelectVendor']
  onSignOut: () => void
  stepState: 'loading' | 'failed' | 'loaded'
  catalogSource: ReturnType<typeof selectCatalogSource>
  loadView: AccountLoadView
  entryRef: RefObject<AccountEntry | null>
  catalogPolicy: ReturnType<typeof selectCatalogPolicy>
  onUseSample: (() => void) | undefined
  confirm: RequestConfirmation
  attentionSteps: OnboardingStep[]
  stepSavesInPlace: boolean
  onGoToStep: (step: OnboardingStep) => void
  submitsToAccount: boolean
}) {
  return (
    <>
          {currentStep === 1 && !identitySettled ? <PhoneStep issues={issues} busy={busy} statusMessage={statusMessage} onContinue={onContinue} /> : null}
          {currentStep === 2 && !identitySettled ? <OtpStep issues={issues} busy={busy} statusMessage={statusMessage} onContinue={onContinue} onResend={onResend} /> : null}
          {catalogUnlocked && storeIsSubmitted && currentStep === 6 && !storeIsApproved ? (
            <div className="mb-4"><StepNotice tone="info" message="Sizes and prices unlock after approval." /></div>
          ) : null}
          {catalogUnlocked && currentStep >= 3 && contextError ? (
            <div className="mb-4"><StepNotice tone="error" message={contextError} /></div>
          ) : null}
          {!catalogUnlocked && (currentStep >= 3 || identitySettled) ? (
            <AccessNotice access={access} onSelectVendor={onSelectVendor} onSignOut={onSignOut} />
          ) : null}
          {/* A `fieldset` rather than a per-input `disabled` prop: read-only has to
              hold for every control on the locked steps, and threading
              a flag through those step components is a rule anything new can be added
              without. Categories/products and an approved store's sizes/branding stay interactive;
              Step 10 is the landing step and stays
              interactive too. The notices above carry the sign-out action, which
              stays available because it is the only route backwards. Step 3 locks
              only its cards, so its list can still be searched and paged. */}
          {stepState === 'loading' ? <PageLoader label="Loading this step" /> : null}
          {stepState === 'failed' ? <>
            {currentStep === 9 && storeIsSubmitted && storeIsApproved ? <p className="mb-3 text-sm text-destructive">Could not load your saved store settings. Retry before making changes.</p> : null}
            <LoadError onRetry={() => entryRef.current?.retry(currentStep)} />
          </> : null}
          {stepState === 'loaded' && writesReachAccount(catalogSource) && (currentStep === 10 || (currentStep === 9 && submittedStepIsReadOnly(9, storeIsSubmitted, storeIsApproved))) ? (
            <div className="space-y-3 empty:hidden [&:not(:empty)]:mb-5">
              {(['logo', 'banner'] as const).filter((kind) => loadView.resources[kind] === 'failed').map((kind) => (
                <StoreImageLoadNotice key={kind} kind={kind} onRetry={() => entryRef.current?.retryImage(kind)} />
              ))}
            </div>
          ) : null}
          <fieldset
            disabled={((currentStep === 9 || currentStep === 10) && busy) || (currentStep !== 3 && submittedStepIsReadOnly(currentStep, storeIsSubmitted, storeIsApproved))}
            className="min-w-0 border-0 p-0"
          >
          {stepState === 'loaded' ? <>
            {currentStep === 3 && catalogUnlocked && catalogPolicy.referenceReadsAllowed ? <BusinessStep issues={inlineIssues} onUseSample={onUseSample} readOnly={submittedStepIsReadOnly(3, storeIsSubmitted, storeIsApproved)} /> : null}
            {currentStep === 4 && catalogUnlocked && catalogPolicy.referenceReadsAllowed ? <CategoryStep issues={inlineIssues} confirm={confirm} onUseSample={onUseSample} /> : null}
            {currentStep === 5 && catalogUnlocked && catalogPolicy.referenceReadsAllowed ? <ProductStep issues={inlineIssues} confirm={confirm} onUseSample={onUseSample} markMissing={attentionSteps.includes(5)} /> : null}
            {currentStep >= 3 && currentStep <= 5 && catalogUnlocked && !catalogPolicy.referenceReadsAllowed ? (
              <StepNotice message={currentStep === 3
                ? 'Demo mode does not load your account catalog. Choose Sample catalog above to continue.'
                : 'Demo mode cannot load an account-catalog draft. Start over and choose Sample catalog before continuing.'}
              />
            ) : null}
            {currentStep === 6 && catalogUnlocked ? <SkuStep issues={issues} markMissing={attentionSteps.includes(6)} /> : null}
            {currentStep === 7 && catalogUnlocked ? <DeliveryStep issues={issues} /> : null}
            {currentStep === 8 && catalogUnlocked ? <PaymentStep issues={issues} vendorId={access.state === 'ready' ? access.vendorId : null} savesReachStore={writesReachAccount(catalogSource)} /> : null}
            {currentStep === 9 && catalogUnlocked && !submittedStepIsReadOnly(9, storeIsSubmitted, storeIsApproved) ? <UnsavedStoreStrip /> : null}
            {currentStep === 9 && catalogUnlocked ? <StorefrontStep issues={issues} savesInPlace={stepSavesInPlace} imageStates={writesReachAccount(catalogSource) ? { logo: loadView.resources.logo, banner: loadView.resources.banner } : undefined} onRetryImage={submittedStepIsReadOnly(9, storeIsSubmitted, storeIsApproved) ? undefined : (kind) => entryRef.current?.retryImage(kind)} /> : null}
            {currentStep === 10 && catalogUnlocked ? <ReviewStep issues={issues} onGoToStep={onGoToStep} submitsToAccount={submitsToAccount} /> : null}
          </> : null}
          </fieldset>
    </>
  )
}
