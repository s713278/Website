import { FeaturesSection, HowItWorksSection } from '@/modules/marketing/components/MarketingLandingSections'
import { MarketingFooter } from '@/modules/marketing/components/MarketingFooter'
import { VendorSupport } from '@/modules/marketing/components/VendorSupport'
import { useRef } from 'react'

export function MarketingFeaturesPage() {
  const openSupport = useRef<(opener: HTMLElement) => void>(() => {})
  return (
    <>
      <header className="marketing-gutter bg-white pt-16">
        <div className="marketing-measure max-w-3xl">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
            MithraDirect features
          </h1>
          <p className="mt-4 text-pretty text-base leading-7 text-slate-600 sm:text-lg">
            A branded storefront, product catalogue, WhatsApp enquiries and orders, store QR code, and local
            marketplace discovery for neighbourhood businesses.
          </p>
        </div>
      </header>
      <FeaturesSection />
      <HowItWorksSection />
      <MarketingFooter onOpenSupport={(opener) => openSupport.current(opener)} />
      <VendorSupport openSupport={openSupport} />
    </>
  )
}
