import { DatabaseIcon, RotateCcwIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { selectCatalogPolicy, selectCatalogSource } from '../../store/onboarding-store'
import { ONBOARDING_STEPS, type OnboardingStep } from '../../types/onboarding'
import { OtpSentTo } from './IdentitySteps'
import type { RefObject } from 'react'

/** The step's title and description, beside the catalog-source toggle and "Start over". */
export function WizardStepHeader({ identityStep, headingRef, stepMeta, stepDescription, currentStep, busy, onChangePhone: changeOtpPhone, storeIsSubmitted, catalogPolicy, catalogSource, requestSampleCatalog, requestLiveCatalog, catalogUnlocked, confirmStartOver }: {
  identityStep: boolean
  headingRef: RefObject<HTMLHeadingElement | null>
  stepMeta: (typeof ONBOARDING_STEPS)[number]
  stepDescription: string
  currentStep: OnboardingStep
  busy: boolean
  onChangePhone: () => void
  storeIsSubmitted: boolean
  catalogPolicy: ReturnType<typeof selectCatalogPolicy>
  catalogSource: ReturnType<typeof selectCatalogSource>
  requestSampleCatalog: () => void
  requestLiveCatalog: () => void
  catalogUnlocked: boolean
  confirmStartOver: () => void
}) {
  return (
          <div className={identityStep ? 'mx-auto flex w-full max-w-[24rem] flex-col-reverse gap-y-2 pt-6 sm:pt-10' : 'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5'}>
            {/* Off the identity steps the title shares its row with the actions and
                the description spans both columns, so a phone never squeezes the
                description into the width the actions leave over. */}
            <div className={identityStep ? 'text-center' : 'contents'}>
              <h1 ref={headingRef} tabIndex={-1} className={cn('font-display text-[var(--ob-ink)] outline-none', identityStep ? 'text-balance text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] sm:text-3xl' : 'text-[1.625rem] leading-[1.15] font-bold tracking-[-0.03em] sm:text-[1.875rem]')}>{stepMeta.title}</h1>
              {currentStep === 2 && identityStep ? (
                <OtpSentTo busy={busy} onChangePhone={changeOtpPhone} />
              ) : (
              <p className={identityStep ? 'mt-2 text-balance text-[0.9375rem] leading-relaxed text-[var(--ob-ink-soft)]' : 'col-span-2 max-w-2xl text-sm leading-6 text-[var(--ob-ink-soft)]'}>
                {stepMeta.emphasis
                  ? stepDescription.split(stepMeta.emphasis).flatMap((part, index) => index
                    ? [<strong key={index} className="font-semibold text-[var(--ob-ink)]">{stepMeta.emphasis}</strong>, part]
                    : [part])
                  : stepDescription}
              </p>
              )}
            </div>
            {/* The catalog-source toggle and "Start over" both act on the browser
                draft, and a submitted store is one an administrator holds — neither can
                touch it, so it is shown neither. "Start over" additionally needs a
                resolved vendor session to sign out of: the anonymous identity steps have
                nothing to end, and the dead-end notices below carry their own instead. */}
            <div className={cn('-mr-1 flex shrink-0 items-center gap-1 pt-1', identityStep ? 'self-end empty:hidden' : 'col-start-2 row-start-1')}>
              {storeIsSubmitted ? null : <>
              {catalogPolicy.sampleControlVisible ? (
              <button
                type="button"
                disabled={busy || !catalogPolicy.canSwitchTo(catalogSource === 'account' ? 'sample' : 'account')}
                onClick={catalogSource === 'account' ? requestSampleCatalog : requestLiveCatalog}
                aria-label={`${catalogSource === 'account' ? 'Live' : 'Sample'} catalog. Change catalog mode.`}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-[var(--ob-brand-soft)] disabled:cursor-not-allowed disabled:opacity-50',
                  catalogSource === 'account'
                    ? 'text-[var(--ob-ink-soft)] hover:bg-[var(--ob-sheet)] hover:text-[var(--ob-ink)]'
                    : 'bg-amber-100 text-amber-900 hover:bg-amber-200/80 dark:bg-amber-950/45 dark:text-amber-200',
                )}
              >
                <DatabaseIcon className="size-3.5" aria-hidden="true" />
                <span className="sm:hidden">{catalogSource === 'account' ? 'Live' : 'Sample'}</span>
                <span className="hidden sm:inline">{catalogSource === 'account' ? 'Live catalog' : 'Sample catalog'}</span>
              </button>
              ) : null}
              {catalogUnlocked ? (
              <button
                type="button"
                disabled={busy}
                onClick={confirmStartOver}
                aria-label="Start over"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold text-[var(--ob-ink-soft)] outline-none transition-colors hover:bg-[var(--ob-sheet)] hover:text-[var(--ob-ink)] focus-visible:ring-3 focus-visible:ring-[var(--ob-brand-soft)]"
              >
                <RotateCcwIcon className="size-3.5" aria-hidden="true" />
                <span className="hidden min-[700px]:inline">Start over</span>
              </button>
              ) : null}
              </>}
            </div>
          </div>
  )
}
