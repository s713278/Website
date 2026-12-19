import { useState } from 'react'
import defaultBannerBg from '@/assets/storefront/default-banner-bg.png'
import { cn } from '@/lib/utils'

type OfferBannerProps = {
  title: string
  /** Store tagline under Welcome when no home banner is uploaded. */
  tagline?: string
  location?: string
  /** Vendor-uploaded home banner. When missing, themed default bg + Welcome text. */
  heroImage?: string
  badges?: string[]
  onShopNow?: () => void
  className?: string
}

const bannerShell =
  'store-offer-banner relative isolate aspect-[16/9] overflow-hidden rounded-2xl lg:aspect-auto lg:h-[32rem] lg:max-h-[32rem]'

export function OfferBanner({
  title,
  tagline,
  heroImage,
  className,
}: OfferBannerProps) {
  const uploaded = heroImage?.trim() || ''
  if (!uploaded) {
    return <DefaultStoreBanner title={title} tagline={tagline} className={className} />
  }

  return <UploadedStoreBanner title={title} imageUrl={uploaded} className={className} />
}

function UploadedStoreBanner({
  title,
  imageUrl,
  className,
}: {
  title: string
  imageUrl: string
  className?: string
}) {
  const [imgLoaded, setImgLoaded] = useState(false)

  return (
    <section
      id="top"
      className={cn(bannerShell, 'bg-slate-100 lg:bg-[var(--store-bg,#f0fdf4)]', className)}
    >
      <h1 className="sr-only">{title}</h1>
      <div
        className={cn(
          'absolute inset-0 bg-slate-200 transition-opacity duration-500',
          imgLoaded ? 'opacity-0' : 'opacity-100',
        )}
        aria-hidden
      />
      <img
        src={imageUrl}
        alt=""
        width={1600}
        height={900}
        onLoad={() => setImgLoaded(true)}
        className={cn(
          'store-offer-banner__image block size-full object-cover object-top transition-opacity duration-500',
          imgLoaded ? 'opacity-100' : 'opacity-0',
        )}
      />
    </section>
  )
}

function DefaultStoreBanner({
  title,
  tagline,
  className,
}: {
  title: string
  tagline?: string
  className?: string
}) {
  const line = tagline?.trim() || 'Shop Smart. Live Better.'

  return (
    <section
      id="top"
      className={cn(bannerShell, 'store-offer-banner--fallback bg-slate-950', className)}
      aria-label={title}
    >
      <img
        src={defaultBannerBg}
        alt=""
        width={1600}
        height={900}
        decoding="async"
        className="pointer-events-none absolute inset-0 size-full object-cover object-center"
        aria-hidden
      />
      {/* Very light dark wash */}
      <div
        className="pointer-events-none absolute inset-0 bg-black/5"
        aria-hidden
      />

      <h1 className="sr-only">{title}</h1>

      <div className="relative z-10 flex h-full min-h-0 flex-col items-center justify-center px-6 py-8 text-center sm:px-10">
        <p
          className="text-[10px] font-bold tracking-[0.22em] uppercase sm:text-[11px]"
          style={{ color: 'var(--store-ink, var(--store-theme, #e2e8f0))', opacity: 0.85 }}
        >
          Welcome
        </p>
        <p
          className="font-display mt-2 max-w-[18ch] text-balance text-[1.45rem] font-extrabold leading-[1.15] tracking-tight sm:mt-2.5 sm:text-[1.85rem] lg:text-[2.1rem]"
          style={{ color: 'var(--store-ink, var(--store-theme, #f8fafc))' }}
        >
          Welcome to Our Store
        </p>
        <p
          className="mt-2.5 max-w-md text-sm leading-relaxed sm:mt-3 sm:text-[0.95rem]"
          style={{ color: 'var(--store-ink, var(--store-theme, #e2e8f0))', opacity: 0.8 }}
        >
          {line}
        </p>
        <span
          className="mt-4 h-0.5 w-12 rounded-full sm:mt-5 sm:w-14"
          style={{ background: 'var(--store-accent, var(--store-theme, #34d399))' }}
          aria-hidden
        />
      </div>
    </section>
  )
}
