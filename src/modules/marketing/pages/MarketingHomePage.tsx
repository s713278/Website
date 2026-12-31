import { useRef } from 'react'
import { MarketingHero } from '@/modules/marketing/components/MarketingHero'
import { MarketingFooter } from '@/modules/marketing/components/MarketingFooter'
import { VendorSupport } from '@/modules/marketing/components/VendorSupport'
import {
  CategoriesSection,
  ExploreStoresSection,
  FaqSection,
  FeaturesSection,
  HowHelpsSection,
  HowItWorksSection,
  InvitationSection,
  SampleStoresSection,
} from '@/modules/marketing/components/MarketingLandingSections'
import { PricingSection } from '@/modules/marketing/components/PricingSection'
import { useSmoothScroll } from '@/modules/marketing/hooks/useSmoothScroll'

export function MarketingHomePage() {
  useSmoothScroll()
  const openSupport = useRef<(opener: HTMLElement) => void>(() => {})
  return (
    <>
      <MarketingHero />
      <HowHelpsSection />
      <FeaturesSection />
      <ExploreStoresSection />
      <HowItWorksSection />
      <CategoriesSection />
      <SampleStoresSection />
      <PricingSection />
      <FaqSection />
      <InvitationSection />
      <MarketingFooter onOpenSupport={(opener) => openSupport.current(opener)} />
      <VendorSupport openSupport={openSupport} />
    </>
  )
}
