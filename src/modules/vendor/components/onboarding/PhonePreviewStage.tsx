import { useDeferredValue, useMemo } from 'react'
import { StoreIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { phonePreviewAccountParts, type PhonePreviewAccountParts } from '../../lib/phone-preview-catalog'
import { selectCatalogSource, useOnboardingStore } from '../../store/onboarding-store'
import { StorefrontPreview } from './StorefrontPreview'
import { PreviewStats } from './PreviewStats'

function LivePreviewPane({ accountParts }: { accountParts: PhonePreviewAccountParts }) {
  const draft = useOnboardingStore((state) => state.draft)
  const logoUrl = useOnboardingStore((state) => state.runtime.logoUrl)
  const bannerUrl = useOnboardingStore((state) => state.runtime.bannerUrl)
  const deferredDraft = useDeferredValue(draft)
  return <StorefrontPreview onboardingBranding draft={deferredDraft} logoUrl={logoUrl} bannerUrl={bannerUrl} accountParts={accountParts} />
}

/** The bay where the shop takes shape: the storefront as a customer will see it. */
export function PhonePreviewStage({ className, id, labelledBy }: { className?: string; id?: string; labelledBy?: string }) {
  const catalogSource = useOnboardingStore(selectCatalogSource)
  const catalogPreview = useOnboardingStore((state) => state.catalogPreview)
  const loadedSteps = useOnboardingStore((state) => state.loadedSteps)
  const editedSteps = useOnboardingStore((state) => state.editedSteps)
  const accountParts = useMemo(
    () => phonePreviewAccountParts({ catalogSource, catalogPreview, loadedSteps, editedSteps }),
    [catalogSource, catalogPreview, loadedSteps, editedSteps],
  )
  return (
    <aside
      id={id}
      role={labelledBy ? 'tabpanel' : undefined}
      aria-labelledby={labelledBy}
      className={cn('onboarding-preview-stage relative min-h-0', className)}
      aria-label={labelledBy ? undefined : 'Storefront preview'}
    >
      <div className="flex w-[var(--phone-w)] shrink-0 items-center justify-center gap-2 text-[var(--ob-ink-soft)]">
        <StoreIcon className="size-3.5" aria-hidden="true" />
        <span className="ob-eyebrow">Live preview</span>
      </div>
      <LivePreviewPane accountParts={accountParts} />
      <PreviewStats className="shrink-0" accountParts={accountParts} />
    </aside>
  )
}
