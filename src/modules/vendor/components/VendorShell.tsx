import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ClipboardList, Gauge, LayoutDashboard, Package, Settings, Share2, Users } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { AdminChromeFrame } from '@/modules/admin/components/AdminShell'
import {
  readAdminVendorsListState,
  type AdminVendorsListState,
} from '@/modules/admin/lib/vendor-list'
import { LiveHeaderButton, LiveShellBanner } from '@/modules/vendor/components/LiveBillingChrome'
import { ManagedStoreStateNotice } from '@/modules/vendor/components/ManagedStoreStateNotice'
import {
  VendorAccountProvider,
  type VendorAccountErrorContext,
} from '@/modules/vendor/components/VendorAccountProvider'
import {
  ManagedShellNoticeContext,
  useVendorAccount,
  type VendorWorkspaceMode,
} from '@/modules/vendor/hooks/use-vendor-account'
import type { PrototypeTone } from '@/modules/vendor/lib/billing-prototype-card'
import { liveBillingWording } from '@/modules/vendor/lib/live-billing-wording'
import { useStartedLiveBilling } from '@/modules/vendor/store/live-billing'
import { usesLiveBilling } from '@/shared/api'
import { SideSwitch } from '@/shared/auth/components/SideSwitch'
import { DashboardPanel } from '@/shared/components/DashboardPanel'
import { Button, DashboardShell, HeaderButton, type DashboardNavItem } from '@/shared/components'
import { cn } from '@/shared/lib/utils'

/**
 * The six surfaces of the console, in the order a vendor works through them.
 *
 * The first four and their labels are the shared design's, from
 * `design-reference/dashboard.html` — including "Store & Share", which says what that
 * screen is for where "Storefront" only said what it showed. Plan is the sixth: the
 * reference predates it, and it is one of the three surfaces v1 must carry.
 *
 * `short` is the bottom bar's label. A tab strip four across on a 390px screen has room
 * for one word.
 */
function buildVendorNav(basePath: string, mode: VendorWorkspaceMode): DashboardNavItem[] {
  const overviewPath = mode === 'managed' ? `${basePath}/overview` : basePath
  const items: DashboardNavItem[] = [
    { to: overviewPath, label: 'Overview', short: 'Overview', icon: LayoutDashboard, end: true },
    { to: `${basePath}/orders`, label: 'Orders', short: 'Orders', icon: ClipboardList, end: false },
    { to: `${basePath}/customers`, label: 'Customers', short: 'Customers', icon: Users, end: false },
    { to: `${basePath}/products`, label: 'Products', short: 'Products', icon: Package, end: false },
    { to: `${basePath}/storefront`, label: 'Store & Share', short: 'Share', icon: Share2, end: false },
    ...(mode === 'vendor'
      ? [{ to: `${basePath}/plan`, label: 'Plan', short: 'Plan', icon: Gauge, end: false }]
      : []),
    { to: `${basePath}/settings`, label: 'Settings', short: 'Settings', icon: Settings, end: false },
  ]
  return items
}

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
 * What the top bar calls the screen below it.
 *
 * Read off the path rather than announced by each page, so the title cannot arrive a frame
 * after the surface it names, and no page has to remember to declare one.
 *
 * The order id is matched here rather than taken from `useParams`, which in a parent route
 * element returns only that route's own params — `:orderId` belongs to a child and never
 * reaches this component. The static subscriptions path is tested first, exactly as the
 * router orders those two routes.
 */
function pageTitle(pathname: string, basePath = '/vendor'): string {
  const normalizedBase = basePath.replace(/\/+$/, '')
  if (pathname === normalizedBase || pathname === `${normalizedBase}/`) return 'Overview'
  const relative = pathname.startsWith(`${normalizedBase}/`)
    ? pathname.slice(normalizedBase.length)
    : pathname
  if (relative === '/overview' || relative === '/overview/') return 'Overview'
  if (relative.startsWith('/orders/subscriptions')) return 'Subscriptions'
  const order = /^\/orders\/([^/]+)\/?$/.exec(relative)
  if (order) return `Order #${order[1]}`
  if (relative.startsWith('/orders')) return 'Orders'
  if (relative.startsWith('/customers')) return 'Customers'
  if (relative.startsWith('/products')) return 'Products'
  if (relative.startsWith('/storefront')) return 'Store & Share'
  if (relative.startsWith('/plan')) return 'Plan'
  if (relative.startsWith('/settings')) return 'Settings'
  return 'Overview'
}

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
      title={pageTitle(pathname)}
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

const VALID_MANAGED_VENDOR_ID = /^[1-9]\d*$/

function isValidManagedVendorId(value: string | undefined): value is string {
  return Boolean(value && VALID_MANAGED_VENDOR_ID.test(value) && Number.isSafeInteger(Number(value)))
}

function ManagedStoreBanner({
  storeName,
  backState,
}: {
  storeName: string
  backState?: { vendorsList: AdminVendorsListState }
}) {
  return (
    <div
      role="status"
      aria-label="Managed store"
      className="mx-[var(--vc-gutter)] mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-[var(--vc-radius)] border border-amber-300 bg-amber-50/80 px-4 py-3 text-sm text-[var(--badge-warning-fg)] dark:border-amber-800 dark:bg-amber-950/30"
    >
      <p className="min-w-0 flex-1 basis-56">
        <strong className="font-semibold">{storeName}</strong> · Editing this store
      </p>
      <Link
        to="/admin/vendors"
        state={backState}
        className="rounded-full border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-[var(--badge-warning-fg)] transition hover:bg-amber-50 dark:border-amber-700 dark:bg-amber-950/60"
      >
        Back to all stores
      </Link>
    </div>
  )
}

function ManagedRailFoot({ storeName }: { storeName: string }) {
  const { context, storeState } = useVendorAccount()
  const identifier = context.storeIdentifier
  const isOpen = storeState === 'OPEN'

  return (
    <div className="mt-auto grid gap-2.5 border-t border-[var(--vc-edge)] px-2 pt-3">
      <p className="text-xs leading-relaxed text-[var(--md-muted)]">
        Editing {storeName}. Plan stays on the vendor&apos;s own sign-in.
      </p>

      {isOpen && identifier ? (
        <Link to={`/stores/${identifier}`}>
          <Button variant="outline" size="sm" fullWidth className="rounded-full">
            View storefront
          </Button>
        </Link>
      ) : null}
    </div>
  )
}

function ManagedStoreErrorChrome({
  title,
  description,
  backState,
  onRetry,
}: {
  title: string
  description: string
  backState?: { vendorsList: AdminVendorsListState }
  onRetry?: () => void
}) {
  return (
    <AdminChromeFrame title="Vendors">
      <DashboardPanel title={title} className="max-w-[68ch]">
        <div role="alert" className="grid gap-4">
          <p className="-mt-1 text-sm text-[var(--md-muted)]">{description}</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link to="/admin/vendors" state={backState}>
              <Button variant="outline" size="sm" className="rounded-full">
                Back to all stores
              </Button>
            </Link>
            {onRetry ? (
              <Button type="button" size="sm" className="rounded-full" onClick={onRetry}>
                Try again
              </Button>
            ) : null}
          </div>
        </div>
      </DashboardPanel>
    </AdminChromeFrame>
  )
}

function managedErrorCopy(ctx: VendorAccountErrorContext): {
  title: string
  description: string
  retryable: boolean
} {
  if (ctx.status === 403) {
    return {
      title: 'Access denied',
      description: 'Your account does not have permission to open this store.',
      retryable: false,
    }
  }
  if (ctx.status === 404) {
    return {
      title: 'Store not found',
      description: 'We could not find a store with this ID.',
      retryable: false,
    }
  }
  return {
    title: 'Could not load this store',
    description: ctx.error || 'Something went wrong while loading this store. Please try again.',
    retryable: true,
  }
}

/**
 * The managed-store dashboard chrome: shared vendor navigation (minus Plan) wrapped in admin
 * identity chrome with the amber editing bar and non-blocking store-state notice.
 */
function ManagedStoreChrome({
  backState,
}: {
  backState?: { vendorsList: AdminVendorsListState }
}) {
  const { context, storeState, basePath } = useVendorAccount()
  const { pathname } = useLocation()
  const storeName = context.businessName ?? 'Managed store'
  const nav = useMemo(() => buildVendorNav(basePath, 'managed'), [basePath])
  const mobileNav = useMemo(() => nav.slice(0, 4), [nav])

  return (
    <ManagedShellNoticeContext.Provider value={true}>
      <DashboardShell
        audience="Admin"
        nav={nav}
        mobileNav={mobileNav}
        title={pageTitle(pathname, basePath)}
        subtitle={storeName}
        railHead={<SideSwitch current="admin" />}
        railFoot={<ManagedRailFoot storeName={storeName} />}
        banners={
          <>
            <ManagedStoreBanner storeName={storeName} backState={backState} />
            {storeState !== 'OPEN' ? (
              <ManagedStoreStateNotice
                state={storeState}
                className="mx-[var(--vc-gutter)] mt-3"
              />
            ) : null}
          </>
        }
      />
    </ManagedShellNoticeContext.Provider>
  )
}

/**
 * Administrator-managed store shell at `/admin/stores/:vendorId/*`.
 *
 * Scopes the shared vendor workspace strictly to the URL `:vendorId` without mutating
 * `auth-store`, the active `admin` role, or any vendor-owned session cache.
 */
export function ManagedStoreShell() {
  const { vendorId } = useParams<{ vendorId: string }>()
  const location = useLocation()
  const [vendorsList, setVendorsList] = useState<AdminVendorsListState | null>(() =>
    readAdminVendorsListState(location.state),
  )

  useEffect(() => {
    const incoming = readAdminVendorsListState(location.state)
    if (incoming) setVendorsList(incoming)
  }, [location.state])

  const backState = useMemo(
    () => (vendorsList ? { vendorsList } : undefined),
    [vendorsList],
  )

  if (!isValidManagedVendorId(vendorId)) {
    return (
      <ManagedStoreErrorChrome
        title="Invalid store ID"
        description="This link does not point to a valid store."
        backState={backState}
      />
    )
  }

  return (
    <VendorAccountProvider
      vendorId={vendorId}
      mode="managed"
      basePath={`/admin/stores/${vendorId}`}
      renderError={(ctx) => {
        const copy = managedErrorCopy(ctx)
        return (
          <ManagedStoreErrorChrome
            title={copy.title}
            description={copy.description}
            backState={backState}
            onRetry={copy.retryable ? ctx.reload : undefined}
          />
        )
      }}
    >
      <ManagedStoreChrome backState={backState} />
    </VendorAccountProvider>
  )
}
