import { useRef, type ReactNode } from 'react'
import { MarketingFooter } from '@/modules/marketing/components/MarketingFooter'
import { VendorSupport } from '@/modules/marketing/components/VendorSupport'

export function MarketingDocPage({
  title,
  intro,
  children,
}: {
  title: string
  intro: string
  children: ReactNode
}) {
  const openSupport = useRef<(opener: HTMLElement) => void>(() => {})
  return (
    <>
      <article className="marketing-gutter bg-white py-16 sm:py-20">
        <div className="marketing-measure max-w-3xl">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">{title}</h1>
          <p className="mt-4 text-pretty text-base leading-7 text-slate-600 sm:text-lg">{intro}</p>
          <div className="mt-8 space-y-6 text-pretty text-base leading-7 text-slate-700">{children}</div>
        </div>
      </article>
      <MarketingFooter onOpenSupport={(opener) => openSupport.current(opener)} />
      <VendorSupport openSupport={openSupport} />
    </>
  )
}
