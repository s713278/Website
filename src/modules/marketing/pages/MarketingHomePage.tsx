import { useRef } from 'react'
import { MarketingHero } from '@/modules/marketing/components/MarketingHero'
import { MarketingFooter } from '@/modules/marketing/components/MarketingFooter'
import { VendorSupport } from '@/modules/marketing/components/VendorSupport'
import {
  AudienceSection,
  ComparisonSection,
  ExploreStoresSection,
  FeaturesSection,
  HowItWorksSection,
  InvitationSection,
  TestimonialsSection,
  TrustedBySection,
} from '@/modules/marketing/components/MarketingLandingSections'
import { MarketingProductLoop } from '@/modules/marketing/components/MarketingProductLoop'
import { PricingSection } from '@/modules/marketing/components/PricingSection'
import { useSmoothScroll } from '@/modules/marketing/hooks/useSmoothScroll'

export function MarketingHomePage() {
  useSmoothScroll()
  const openSupport = useRef<(opener: HTMLElement) => void>(() => {})
  return (
    <>
      <MarketingHero />
      <MarketingProductLoop />
      <TrustedBySection />
      <FeaturesSection />
      <HowItWorksSection />
      <ExploreStoresSection />
      <AudienceSection />
      <div id="comparison" className="scroll-mt-24">
        <ComparisonSection />
      </div>
      <div id="testimonials" className="scroll-mt-24">
        <TestimonialsSection />
      </div>
      <PricingSection />
      <InvitationSection />
      <MarketingFooter onOpenSupport={(opener) => openSupport.current(opener)} />
      <VendorSupport openSupport={openSupport} />
    </>
  )
}
