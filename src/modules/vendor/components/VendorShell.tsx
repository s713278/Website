import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { LiveHeaderButton, LiveShellBanner } from '@/modules/vendor/components/LiveBillingChrome'
import { VendorAccountProvider } from '@/modules/vendor/components/VendorAccountProvider'
import { useVendorAccount } from '@/modules/vendor/hooks/use-vendor-account'
import type { PrototypeTone } from '@/modules/vendor/lib/billing-prototype-card'
import { liveBillingWording } from '@/modules/vendor/lib/live-billing-wording'
import { buildVendorNav, vendorPageTitle } from '@/modules/vendor/lib/vendor-shell-nav'
import { useStartedLiveBilling } from '@/modules/vendor/store/live-billing'
import { usesLiveBilling } from '@/shared/api'
import { SideSwitch } from '@/shared/auth/components/SideSwitch'
import { Button, DashboardShell, HeaderButton, type DashboardNavItem } from '@/shared/components'
import { cn } from '@/shared/lib/utils'

const NAV: DashboardNavItem[] = buildVendorNav('/vendor', 'vendor')

/**
 * Four on the phone, six in the rail.
 *
 * Six tabs on a bottom bar leaves each one too narrow to hit. The two that come out are the
 * two a vendor working the counter reaches for least, and neither is stranded: the rail is
 * a tap away behind the menu button at every width.
 */
const MOBILE_NAV = NAV.slice(0, 4)

/**
 * The rail's foot: which plan the store is on, and the way out to the customer view.
 *
 * The chip is withheld rather than guessed at when no plan name has loaded — a chip
 * reading "Free plan" on a store whose plan never loaded is the one mistake this corner
 * can make. Demo reads its context's plan; the live API's chip is the billing state's badge.
 */
function RailFoot() {
  const { context, plan, storeState } = useVendorAccount()
  const identifier = context.storeIdentifier
  const isOpen = storeState === 'OPEN'

  return (
    <div className="mt-auto grid gap-2.5 border-t border-[var(--vc-edge)] px-2 pt-3">
      {usesLiveBilling() ? <LivePlanChip /> : plan.name ? <PlanChip name={plan.name} /> : null}

      {isOpen && identifier ? (
        <Link to={`/stores/${identifier}`}>
          <Button variant="outline" size="sm" fullWidth className="rounded-full">
            View storefront
          </Button>
        </Link>
      ) : (
        <Link to="/onboarding">
          <Button variant="outline" size="sm" fullWidth className="rounded-full">
            Finish setup
          </Button>
        </Link>
      )}
    </div>
  )
}

const chipTone: Record<PrototypeTone, { chip: string; dot: string }> = {
  neutral: { chip: 'border-[var(--vc-tint-line)] bg-[var(--vc-tint)] text-[var(--vc-tint-ink)]', dot: 'bg-[var(--md-green-500)]' },
  danger: { chip: 'border-destructive/30 bg-destructive/[0.04] text-destructive', dot: 'bg-destructive' },
  warning: { chip: 'border-amber-300 bg-amber-50/70 text-[var(--badge-warning-fg)] dark:border-amber-800 dark:bg-amber-950/30', dot: 'bg-amber-500' },
}

/** The rail's pill; only the live API's badge sets `tone`, which it also marks on the element. */
function Chip({ tone, children }: { tone?: PrototypeTone; children: ReactNode }) {
  const colours = chipTone[tone ?? 'neutral']
  return (
    <span data-tone={tone} className={cn('inline-flex w-full items-center justify-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold', colours.chip)}>
      <span className={cn('size-1.5 rounded-full', colours.dot)} aria-hidden />
      {children}
    </span>
  )
}

function PlanChip({ name }: { name: string }) {
  return <Chip>{name} plan</Chip>
}

/**
 * The live API's chip is the billing state's badge from the read the chrome shares: days left,
 * the plan's name, the last open day, or Shop closed. It is withheld before go-live, while the
 * first read loads and after it fails.
 */
function LivePlanChip() {
  const { vendorId } = useVendorAccount()
  const { view } = useStartedLiveBilling(vendorId)
  const badge = view ? liveBillingWording(view).badge : null
  return badge ? <Chip tone={badge.tone}>{badge.text}</Chip> : null
}

/**
 * The plan banner, under the top bar on every surface.
 *
 * Shown only to an open store on the free plan, because that is the only vendor both
 * halves of it are true for: a store that is not open has no shop link to share, and a
 * store on a paid plan is not being told what the free one includes.
 */
function PlanBanner() {
  const { plan, storeState } = useVendorAccount()
  if (storeState !== 'OPEN' || plan.code !== 'FREE' || !plan.name) return null
  return <ShareLinkBanner lead={`${plan.name} plan active`} />
}

/**
 * The live API's plan banner. It has no free plan, so the banner follows the unpaid free days
 * instead: an open store sees it until T, from the subscription read, while the shared view is Free
 * days or 3 days left. It is hidden while a payment confirms and once paid, and sits below the
 * billing banner rather than replacing it.
 */
function LivePlanBanner() {
  const { vendorId, storeState } = useVendorAccount()
  const { view, trialEndsAt } = useStartedLiveBilling(vendorId)
  if (storeState !== 'OPEN' || !trialEndsAt || Date.now() >= Date.parse(trialEndsAt)) return null
  if (view?.state !== 'free_days' && view?.state !== 'three_days_left') return null
  return <ShareLinkBanner />
}

function ShareLinkBanner({ lead }: { lead?: string }) {
  return (
    <div
      role="status"
      className="mx-[var(--vc-gutter)] mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-[var(--vc-radius)] border border-[var(--vc-tint-line)] bg-[image:var(--vc-banner)] px-4 py-3 text-sm text-slate-700"
    >
      {lead ? (
        <p>
          <strong className="font-semibold">{lead}</strong> — share your shop link
          to get your first WhatsApp orders.
        </p>
      ) : (
        <p>Share your shop link to get your first WhatsApp orders.</p>
      )}
      <Link
        to="/vendor/storefront"
        className="rounded-full border border-[var(--vc-tint-line)] bg-white px-3 py-1.5 text-xs font-bold text-[var(--vc-tint-ink)] transition hover:bg-[var(--vc-tint)]"
      >
        Share store link
      </Link>
    </div>
  )
}

/** The vendor's dashboard: its navigation, title and account context in the shared shell. */
function VendorChrome() {
  const { context } = useVendorAccount()
  const { pathname } = useLocation()
  const live = usesLiveBilling()

  return (
    <DashboardShell
      audience="Vendor"
      nav={NAV}
      mobileNav={MOBILE_NAV}
      title={vendorPageTitle(pathname)}
      subtitle={context.businessName ?? 'Your store'}
      railHead={<SideSwitch current="vendor" />}
      railFoot={<RailFoot />}
      headerActions={
        <>
          <Link
            to="/onboarding"
            className="hidden text-sm font-semibold text-[var(--vc-tint-ink)] underline decoration-[var(--vc-tint-ink)]/35 underline-offset-4 transition hover:decoration-[var(--vc-tint-ink)] sm:block"
          >
            Setup
          </Link>
          {/*
            The reference's top-right pill points at marketing pricing and says "Upgrade".
            Neither is available here: `GET /v1/api/subscription-plans` answers 403 on a
            vendor token and pricing is undecided, so every tier but the current one would
            be invented. The pill keeps its place and says where it actually goes. With the
            live API it names the billing state's next step instead, and still links to Plan.
          */}
          {live ? (
            <LiveHeaderButton />
          ) : (
            <HeaderButton to="/vendor/plan" emphasis="primary">
              Your plan
            </HeaderButton>
          )}
        </>
      }
      banners={
        live ? (
          <>
            <LiveShellBanner />
            <LivePlanBanner />
          </>
        ) : (
          <PlanBanner />
        )
      }
    />
  )
}

/**
 * The vendor dashboard shell.
 *
 * Deliberately outside `RootLayout`: a vendor running their store has no use for the
 * customer header's store search and cart, and the old arrangement stacked that chrome on
 * top of a tab strip.
 */
export function VendorShell() {
  return (
    <VendorAccountProvider>
      <VendorChrome />
    </VendorAccountProvider>
  )
}
