import { MarketingFooter } from '@/modules/marketing/components/MarketingFooter'
import { PricingSection } from '@/modules/marketing/components/PricingSection'
import { VendorSupport } from '@/modules/marketing/components/VendorSupport'
import { formatPlanPrice, starterPlan } from '@/modules/marketing/lib/pricing-plans'
import { useRef } from 'react'

export function MarketingPricingPage() {
  const openSupport = useRef<(opener: HTMLElement) => void>(() => {})
  return (
    <>
      <header className="marketing-gutter bg-white pt-16">
        <div className="marketing-measure max-w-3xl">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
            MithraDirect pricing
          </h1>
          <p className="mt-4 text-pretty text-base leading-7 text-slate-600 sm:text-lg">
            Start with a {starterPlan.trialDays}-day free trial. After that the platform fee is{' '}
            {formatPlanPrice(starterPlan.price)} a month, before applicable taxes. MithraDirect charges no sales
            commission.
          </p>
        </div>
      </header>
      <PricingSection />
      <MarketingFooter onOpenSupport={(opener) => openSupport.current(opener)} />
      <VendorSupport openSupport={openSupport} />
    </>
  )
}
