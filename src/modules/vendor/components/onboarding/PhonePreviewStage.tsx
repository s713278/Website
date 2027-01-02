import { useDeferredValue } from 'react'
import { cn } from '@/lib/utils'
import type { PhonePreviewAccountParts } from '../../lib/phone-preview-catalog'
import { useOnboardingStore } from '../../store/onboarding-store'
import { StorefrontPreview } from './StorefrontPreview'

function LivePreviewPane({ accountParts }: { accountParts: PhonePreviewAccountParts }) {
  const draft = useOnboardingStore((state) => state.draft)
  const logoUrl = useOnboardingStore((state) => state.runtime.logoUrl)
  const bannerUrl = useOnboardingStore((state) => state.runtime.bannerUrl)
  const deferredDraft = useDeferredValue(draft)
  return <StorefrontPreview onboardingBranding draft={deferredDraft} logoUrl={logoUrl} bannerUrl={bannerUrl} accountParts={accountParts} />
}

/** The bay where the shop takes shape: the storefront as a customer will see it. */
export function PhonePreviewStage({ accountParts, className, id, labelledBy }: { accountParts: PhonePreviewAccountParts; className?: string; id?: string; labelledBy?: string }) {
  return (
    <aside
      id={id}
      role={labelledBy ? 'tabpanel' : undefined}
      aria-labelledby={labelledBy}
      className={cn('onboarding-preview-stage relative min-h-0', className)}
      aria-label={labelledBy ? undefined : 'Storefront preview'}
    >
      <div className="flex w-[var(--phone-w)] shrink-0 justify-center">
        <span className="ob-eyebrow leading-4 text-[var(--ob-ink-soft)]">Storefront preview</span>
      </div>
      <LivePreviewPane accountParts={accountParts} />
    </aside>
  )
}
