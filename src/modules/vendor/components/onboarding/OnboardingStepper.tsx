import { useEffect, useRef, useState } from 'react'
import { CheckIcon, LockKeyholeIcon, PlusIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ONBOARDING_STEPS, isAdditiveCatalogStep, type OnboardingStep } from '../../types/onboarding'

type StepState = 'settled' | 'done' | 'current' | 'open' | 'locked'

const STATE_LABEL: Record<StepState, string> = {
  settled: 'Verified, so this step is behind you',
  done: 'Done',
  current: 'You are here',
  open: 'Ready when you are',
  locked: 'Comes later',
}

// Matches the `.ob-stepper-scroll` fade (1.5rem), and the reach of a dot's focus outline.
const FADE_PX = 24
const OUTLINE_PX = 4

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

/**
 * Brings a keyboard-focused step clear of the edge fades. The browser leaves a partly visible
 * button where it is, and a pointer click must not move the row from under the pointer.
 */
function revealFocusedStep(scroller: HTMLElement | null, button: HTMLElement) {
  try {
    if (!scroller || !button.matches(':focus-visible')) return
  } catch {
    return // No `:focus-visible` support (jsdom).
  }
  const edges = scroller.getBoundingClientRect()
  const dot = button.getBoundingClientRect()
  const label = button.lastElementChild?.getBoundingClientRect() ?? dot
  const start = Math.min(dot.left - OUTLINE_PX, label.left) - edges.left - FADE_PX
  const end = Math.max(dot.right + OUTLINE_PX, label.right) - edges.right + FADE_PX
  const shift = start < 0 ? start : Math.max(end, 0)
  if (shift) scroller.scrollTo({ left: scroller.scrollLeft + shift, behavior: scrollBehavior() })
}

export type StepperProps = {
  currentStep: OnboardingStep
  completedSteps: OnboardingStep[]
  furthestVisitedStep: OnboardingStep
  /** The lowest step navigation may reach. Steps below it are settled and not offered. */
  firstNavigableStep: OnboardingStep
  /**
   * A submitted store can still grow its catalog on Steps 4-6. When true, those steps
   * carry an "open for additions" marker so the one place still actionable stays visible
   * from the progress bar, not only from inside the step.
   */
  catalogAdditiveOpen?: boolean
  storeIsApproved?: boolean
  /**
   * Steps already done that an earlier catalog edit left with missing work (see
   * `stepsNeedingAttention`). Each carries an amber ring and "!" badge on its dot, and says
   * so in its name; the bar adds no text, and the step stays as reachable as before.
   */
  attentionSteps?: readonly OnboardingStep[]
  onNavigate: (step: OnboardingStep) => void
}

/**
 * The ten steps, across the top.
 *
 * Every step stays on screen and keeps its name: the old version dropped its labels
 * below 1160px, which left ten identical dots and no way to tell where you were. Here a
 * narrow window scrolls the row instead, and the current step is scrolled into view, so
 * the labels never have to be traded away for the width.
 */
export function OnboardingStepper({
  currentStep,
  completedSteps,
  furthestVisitedStep,
  firstNavigableStep,
  catalogAdditiveOpen = false,
  storeIsApproved = false,
  attentionSteps = [],
  onNavigate,
}: StepperProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const currentRef = useRef<HTMLButtonElement>(null)
  const [hidden, setHidden] = useState({ before: false, after: false })

  const stateOf = (step: OnboardingStep): StepState => {
    if (step < firstNavigableStep) return 'settled'
    if (step === currentStep) return 'current'
    if (completedSteps.includes(step)) return 'done'
    return step <= furthestVisitedStep ? 'open' : 'locked'
  }

  // Keep the active step visible when the row overflows. Scoped to the row's own
  // scroller rather than `scrollIntoView`, which would also scroll the form behind it.
  useEffect(() => {
    const scroller = scrollRef.current
    const node = currentRef.current
    if (!scroller || !node) return
    const scrollerBox = scroller.getBoundingClientRect()
    const nodeBox = node.getBoundingClientRect()
    const left = nodeBox.left - scrollerBox.left + scroller.scrollLeft - scroller.clientWidth / 2 + nodeBox.width / 2
    scroller.scrollTo({ left: Math.max(0, left), behavior: scrollBehavior() })
  }, [currentStep])

  // An end fades only while steps are scrolled out past it. A fade at the true first or
  // last step would wash out a dot that is fully in view.
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const measure = () => {
      const before = scroller.scrollLeft > 1
      const after = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1
      setHidden((current) => current.before === before && current.after === after ? current : { before, after })
    }
    measure()
    scroller.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [])

  return (
    <nav aria-label="Onboarding progress">
      <div
        ref={scrollRef}
        data-fade-before={hidden.before || undefined}
        data-fade-after={hidden.after || undefined}
        className="ob-stepper-scroll -mx-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {/* Dots sit at fixed width with the links between them taking the slack, so the
            first and last dots land on the form’s edges (inset only by a focus outline) and
            every link is the same length. The row runs 8px past the form on each side, so the
            current step’s glow is not cut off at either end. */}
        <ol className="flex w-full min-w-max items-start px-3 pt-3 pb-1.5">
          {ONBOARDING_STEPS.map((item, index) => {
            const state = stateOf(item.step)
            const reachable = state === 'done' || state === 'open' || state === 'current'
            // A submitted store's catalog steps stay open for additions, so they carry a
            // small marker even while every other submitted step reads as done-and-locked.
            const additive = catalogAdditiveOpen && isAdditiveCatalogStep(item.step, storeIsApproved)
            // Only a step the vendor can open is marked; the current step gets the badge alone.
            const attention = reachable && attentionSteps.includes(item.step)
            const previous = ONBOARDING_STEPS[index - 1]
            // Read from completion, not the dot: a finished step being revisited is `current`,
            // and the line must not break after it.
            const linkDone = previous
              ? stateOf(previous.step) === 'settled' || completedSteps.includes(previous.step)
              : false

            return (
              <li
                key={item.step}
                className={cn('flex items-start', index > 0 && 'min-w-[3.75rem] flex-1')}
              >
                {index > 0 ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      // 15px centres the 2px link on the 32px dot.
                      'mt-[15px] h-0.5 flex-1 rounded-full transition-colors motion-reduce:transition-none',
                      linkDone ? 'bg-[var(--ob-brand)]' : 'bg-[var(--ob-line)]',
                    )}
                  />
                ) : null}

                <button
                  ref={state === 'current' ? currentRef : undefined}
                  type="button"
                  disabled={!reachable || state === 'current'}
                  aria-current={state === 'current' ? 'step' : undefined}
                  aria-label={`Step ${item.step}, ${item.short}. ${STATE_LABEL[state]}.${attention ? ' Needs attention.' : ''}${additive ? ' You can still add here.' : ''}`}
                  title={`${item.short}: ${STATE_LABEL[state].toLowerCase()}${attention ? ', needs attention' : ''}${additive ? ', still open for additions' : ''}`}
                  onClick={() => onNavigate(item.step)}
                  onFocus={(event) => revealFocusedStep(scrollRef.current, event.currentTarget)}
                  // The button is as wide as its dot, so the links stay equal; the label
                  // overflows it and `before:` widens the target to 44px. The end targets lean
                  // inward, so they never add scroll width and switch a fade on.
                  className={cn(
                    'group relative flex w-8 shrink-0 flex-col gap-1.5 outline-none before:absolute before:inset-y-0',
                    index === 0 ? 'items-start before:-right-2 before:-left-1'
                      : index === ONBOARDING_STEPS.length - 1 ? 'items-end before:-right-1 before:-left-2'
                        : 'items-center before:-inset-x-1.5',
                    !reachable ? 'cursor-not-allowed' : state !== 'current' && 'cursor-pointer',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'ob-numeric relative z-10 grid size-8 place-items-center rounded-full border text-xs font-extrabold transition-[background-color,border-color,color,box-shadow] duration-150 motion-reduce:transition-none',
                      // Keyboard focus is drawn on the dot, not around the whole button.
                      'group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[var(--ob-brand)] group-focus-visible:outline-solid',
                      // Finished steps are solid emerald, as in design-reference/onboarding.html; the
                      // current one adds the gradient and glow. No border there: a gradient repeats
                      // under a transparent one.
                      state === 'done' && 'border-[var(--ob-brand)] bg-[var(--ob-brand)] text-white group-hover:border-[var(--md-green-700)] group-hover:bg-[var(--md-green-700)]',
                      state === 'current' && 'border-0 bg-gradient-to-br from-[var(--md-green-500)] to-[var(--md-green-700)] text-white shadow-[0_4px_12px_rgba(16,185,129,0.35)]',
                      state === 'open' && 'border-[var(--md-green-500)] bg-[var(--ob-sheet)] text-[var(--ob-brand-ink)] group-hover:bg-[color-mix(in_srgb,var(--md-green-500)_14%,var(--ob-sheet))]',
                      state === 'locked' && 'border-[var(--ob-line)] bg-[var(--ob-canvas)] text-[var(--ob-ink-soft)]',
                      // Verified steps are done but closed: the same emerald as a tint, with a lock.
                      state === 'settled' && 'border-[var(--ob-brand)]/45 bg-[color-mix(in_srgb,var(--ob-brand)_18%,var(--ob-sheet))] text-[var(--ob-brand-ink)]',
                      attention && state !== 'current' && 'ring-2 ring-[var(--md-warning)] ring-offset-2 ring-offset-[var(--ob-canvas-base)]',
                    )}
                  >
                    {state === 'done' ? (
                      <CheckIcon className="size-4 stroke-[3]" />
                    ) : state === 'settled' ? (
                      <LockKeyholeIcon className="size-3.5" />
                    ) : (
                      item.step
                    )}
                    {attention ? (
                      <span
                        aria-hidden="true"
                        data-attention-badge=""
                        className="absolute -top-1 -right-1 grid size-3.5 place-items-center rounded-full bg-[var(--md-warning)] text-[9px] leading-none font-extrabold text-white ring-2 ring-[var(--ob-canvas-base)]"
                      >
                        !
                      </span>
                    ) : additive ? (
                      <span
                        aria-hidden="true"
                        className="absolute -top-1 -right-1 grid size-3.5 place-items-center rounded-full bg-[var(--ob-brand)] text-white ring-2 ring-[var(--ob-canvas-base)]"
                      >
                        <PlusIcon className="size-2.5 stroke-[3]" />
                      </span>
                    ) : null}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      // The button's alignment centres it, or hangs the end labels inward from
                      // their dots so they never pass the form's edges.
                      'text-[0.6875rem] leading-4 whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none',
                      state === 'current' && 'font-semibold text-[var(--ob-brand-ink)]',
                      (state === 'done' || state === 'open') && 'font-medium text-[var(--ob-ink)] group-hover:text-[var(--ob-brand-ink)]',
                      state === 'settled' && 'font-medium text-[var(--ob-ink-soft)]',
                      state === 'locked' && 'font-normal text-[var(--ob-ink-soft)]',
                    )}
                  >
                    {item.short}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </div>

    </nav>
  )
}
