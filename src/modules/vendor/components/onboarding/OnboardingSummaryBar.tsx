import { cn } from '@/lib/utils'
import { selectStoreIsApproved, selectStoreIsSubmitted, useOnboardingStore } from '../../store/onboarding-store'
import { validateDraftSku } from '../../lib/onboarding-validation'
import type { PhonePreviewAccountParts } from '../../lib/phone-preview-catalog'

/**
 * What the shop amounts to so far, across the foot of setup.
 *
 * One list for three layouts. Tall desktop stacks label over value in four columns; a short
 * desktop puts each pair on one line; below 900px only the three counts show, read as
 * "2 Categories".
 */
export function OnboardingSummaryBar({ accountParts = {} }: { accountParts?: PhonePreviewAccountParts }) {
  const categories = useOnboardingStore((state) => state.draft.categories.length)
  const products = useOnboardingStore((state) => state.draft.products.length)
  const skus = useOnboardingStore((state) => state.draft.skus)
  const submitted = useOnboardingStore(selectStoreIsSubmitted)
  const approved = useOnboardingStore(selectStoreIsApproved)

  // A size counts once it could actually be sold, which is the same bar Step 6 sets.
  const configured = skus.filter(
    (sku) => sku.active && validateDraftSku(sku, skus.filter((sibling) => sibling.productId === sku.productId)).length === 0,
  ).length

  // The three counts carry a suffix; the leading time or status item does not.
  const items = [
    submitted
      ? { label: 'Store status', value: approved ? 'Approved' : 'Under review' }
      : { label: 'Total time', value: '~10 Minutes' },
    { label: 'Categories', value: accountParts.categories?.length ?? categories, suffix: 'Selected' },
    { label: 'Products', value: accountParts.products?.length ?? products, suffix: 'Added' },
    { label: 'Sizes', value: accountParts.sizes ?? configured, suffix: 'Configured' },
  ]

  return (
    <footer aria-label="Setup summary" className="w-full shrink-0 border-t border-[var(--ob-summary-line)] bg-[var(--ob-summary)] px-[var(--ob-gutter)] pb-[env(safe-area-inset-bottom)]">
      <dl className="mx-auto flex w-full max-w-[var(--ob-measure)] items-baseline justify-center gap-x-2 py-2.5 min-[900px]:grid min-[900px]:grid-cols-4 min-[900px]:gap-x-6 min-[900px]:[@media(min-height:701px)]:py-2.75">
        {items.map(({ label, value, suffix }, index) => (
          <div
            key={index}
            className={cn(
              'flex min-w-0 items-baseline gap-x-1 whitespace-nowrap min-[900px]:gap-x-2 min-[900px]:[@media(min-height:701px)]:flex-col min-[900px]:[@media(min-height:701px)]:items-start',
              !suffix && 'max-[900px]:hidden',
              // Dots part the counts on the one-line narrow strip.
              index > 1 && "max-[900px]:before:mr-1 max-[900px]:before:text-sm max-[900px]:before:leading-5 max-[900px]:before:text-emerald-200/60 max-[900px]:before:content-['·']",
            )}
          >
            <dt className="order-last text-[10px] leading-3.5 font-semibold tracking-[0.08em] text-emerald-200 uppercase min-[900px]:order-none">{label}</dt>
            <dd className="ob-numeric font-sans text-sm leading-5 font-semibold text-white">
              {value}
              {suffix ? <span className="max-[900px]:hidden"> {suffix}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    </footer>
  )
}
