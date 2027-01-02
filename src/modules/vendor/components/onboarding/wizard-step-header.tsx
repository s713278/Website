import { DatabaseIcon, RotateCcwIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { selectCatalogPolicy, selectCatalogSource } from '../../store/onboarding-store'
import { ONBOARDING_STEPS, type OnboardingStep } from '../../types/onboarding'
import { OtpSentTo } from './IdentitySteps'
import type { RefObject } from 'react'

// Header utilities: visually 36px, with `before:` taking the target to 44px.
const UTILITY_BUTTON = 'relative inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 before:absolute before:-inset-x-[3px] before:-inset-y-[5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)] focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none sm:px-3'
const UTILITY_QUIET = 'border-[var(--ob-line)] bg-[var(--ob-sheet)] text-[var(--ob-ink-soft)] enabled:hover:border-[var(--ob-brand)]/40 enabled:hover:text-[var(--ob-ink)]'
const UTILITY_SAMPLE = 'border-amber-300 bg-amber-50 text-amber-900 enabled:hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/45 dark:text-amber-200 dark:enabled:hover:bg-amber-950/70'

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
          <div className={identityStep ? 'mx-auto flex w-full max-w-[24rem] flex-col-reverse gap-y-2 pt-3 sm:pt-5' : 'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-0.5 sm:gap-x-4'}>
            {/* Off the identity steps the title shares its row with the actions and
                the description spans both columns, so a phone never squeezes the
                description into the width the actions leave over. */}
            <div className={identityStep ? 'text-center' : 'contents'}>
              <h1 ref={headingRef} tabIndex={-1} className={cn('font-display text-[var(--ob-ink)] outline-none', identityStep ? 'text-balance text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] sm:text-3xl' : 'text-balance text-[1.375rem] leading-[1.2] font-bold tracking-[-0.02em] sm:text-[1.625rem]')}>{stepMeta.title}</h1>
              {currentStep === 2 && identityStep ? (
                <OtpSentTo busy={busy} onChangePhone={changeOtpPhone} />
              ) : (
              <p className={identityStep ? 'mt-1.5 text-balance text-[0.9375rem] leading-normal text-[var(--ob-ink-soft)]' : 'col-span-2 max-w-2xl text-sm leading-5 text-[var(--ob-ink-soft)]'}>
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
            <div className={cn('flex shrink-0 items-center gap-1.5', identityStep ? 'self-end pt-1 empty:hidden' : 'col-start-2 row-start-1 -mt-1 -mb-0.5 sm:-mt-0.5')}>
              {storeIsSubmitted ? null : <>
              {catalogPolicy.sampleControlVisible ? (
              <button
                type="button"
                disabled={busy || !catalogPolicy.canSwitchTo(catalogSource === 'account' ? 'sample' : 'account')}
                onClick={catalogSource === 'account' ? requestSampleCatalog : requestLiveCatalog}
                aria-label={`${catalogSource === 'account' ? 'Live' : 'Sample'} catalog. Change catalog mode.`}
                className={cn(UTILITY_BUTTON, catalogSource === 'account' ? UTILITY_QUIET : UTILITY_SAMPLE)}
              >
                {/* Dropped on a phone, so a long title still fits two lines beside it. */}
                <DatabaseIcon className="hidden size-3.5 sm:block" aria-hidden="true" />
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
                // Icon only below 700px: a square, so the title keeps the room.
                className={cn(UTILITY_BUTTON, UTILITY_QUIET, 'max-[699px]:w-9 max-[699px]:justify-center max-[699px]:px-0 max-[699px]:before:-inset-x-[5px]')}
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
