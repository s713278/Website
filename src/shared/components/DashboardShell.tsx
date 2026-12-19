import { Suspense, useEffect, useState, type MouseEventHandler, type ReactNode } from 'react'
import { Menu, X, type LucideIcon } from 'lucide-react'
import { NavLink, Link, Outlet, useLocation } from 'react-router-dom'
import logoDarkMd from '@/assets/logo_dark_md.png'
import { PageLoader } from '@/shared/components/PageLoader'
import { cn } from '@/shared/lib/utils'

/** One surface in a dashboard's navigation. `short` is the bottom bar's one-word label. */
export interface DashboardNavItem {
  to: string
  label: string
  short: string
  icon: LucideIcon
  end?: boolean
}

export interface DashboardShellProps {
  /** Which audience's dashboard this is, such as "Vendor"; it names the rail and its landmarks. */
  audience: string
  /** Every surface, in the rail. */
  nav: DashboardNavItem[]
  /** The surfaces the phone's bottom bar carries; a bar more than four across is too narrow to hit. */
  mobileNav: DashboardNavItem[]
  /** The top bar's title for the screen below it. */
  title: string
  /** The line under the title, such as the store's name. */
  subtitle: ReactNode
  /** The rail's foot, under the navigation. */
  railFoot?: ReactNode
  /** The top bar's right-hand actions. */
  headerActions?: ReactNode
  /** Banners under the top bar, above every surface. */
  banners?: ReactNode
  /** Runs before the brand, rail and bottom bar links are followed; preventing its default stops them. */
  onLinkClick?: MouseEventHandler<HTMLAnchorElement>
  /** Optional content rendered inside `<main>` in place of `<Outlet />` (e.g. inline error chrome). */
  children?: ReactNode
}

/**
 * The rail's active marker: an emerald wash and a rule down its left edge.
 *
 * The wash is the shared design's, and it replaces the neutral fill an earlier pass used.
 * The ink on it is `--vc-tint-ink` rather than the reference's own darkened brand green —
 * see the token's note in `global.css` for why that shade moved.
 */
function sidebarLinkClass({ isActive }: { isActive: boolean }) {
  return cn(
    'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold transition',
    isActive
      ? 'bg-[var(--vc-tint)] text-[var(--vc-tint-ink)] shadow-[inset_3px_0_0_var(--md-green-500)]'
      : 'text-slate-600 hover:bg-[var(--vc-tint)] hover:text-[var(--vc-tint-ink)]',
  )
}

function bottomLinkClass({ isActive }: { isActive: boolean }) {
  return cn(
    'flex flex-1 flex-col items-center gap-1 rounded-lg py-2 text-[0.7rem] font-bold transition',
    isActive ? 'bg-[var(--vc-tint)] text-[var(--vc-tint-ink)]' : 'text-slate-500',
  )
}

/**
 * The rail head: the real lockup, the same asset the marketing header uses, and one line
 * saying which of MithraDirect's consoles this is.
 */
function BrandMark({ audience, onLinkClick }: Pick<DashboardShellProps, 'audience' | 'onLinkClick'>) {
  return (
    <div className="px-2 pt-1 pb-2">
      <Link to="/" onClick={onLinkClick} aria-label="Mithra Direct home">
        <img
          src={logoDarkMd}
          alt="Mithra Direct — Shop Local, Support Local, Grow Together"
          // The marketing header's h-11 lockup is ~205px wide, which would fill the ~208px
          // content box of the 15.5rem rail at `lg`; h-10 (~186px) fits it and the drawer.
          className="h-10 w-auto"
        />
      </Link>
      <p className="mt-1.5 text-xs font-semibold tracking-wide text-[var(--md-muted)]">
        {audience} dashboard
      </p>
    </div>
  )
}

/**
 * The dashboard frame: rail, top bar and phone bottom bar around the routed surface. Each
 * audience supplies its own navigation, title and account context.
 *
 * Full-bleed rather than a centred column: a console occupies the window, and it is the
 * content inside that carries a measure. One 3px emerald rule runs across the head of both
 * columns, and both are sticky, so it stays on screen as the brand's signature.
 *
 * It wears `.vendor-console`, whose tokens style every dashboard, not only the vendor's.
 *
 * The rail becomes an off-canvas drawer below `lg` rather than `md`: at 1024px a
 * 15.5rem rail leaves a table under 730px and every cell in it wraps.
 */
export function DashboardShell({
  audience,
  nav,
  mobileNav,
  title,
  subtitle,
  railFoot,
  headerActions,
  banners,
  onLinkClick,
  children,
}: DashboardShellProps) {
  const { key: locationKey } = useLocation()
  const [navOpen, setNavOpen] = useState(false)
  const railId = `${audience.toLowerCase()}-rail`

  // Arriving somewhere is what closing the drawer means, so the navigation is what closes it —
  // not each link having to remember to. By key, as a link may only change the page's section.
  useEffect(() => setNavOpen(false), [locationKey])

  useEffect(() => {
    if (!navOpen) return
    const onKey = (event: KeyboardEvent) => {
      // Already taken by a dialog over the drawer, which is all it should close.
      if (event.key === 'Escape' && !event.defaultPrevented) setNavOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navOpen])

  return (
    <div className="vendor-console min-h-screen lg:grid lg:grid-cols-[var(--vc-rail)_1fr]">
      <aside
        id={railId}
        aria-label={`${audience} navigation`}
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[min(17rem,86vw)] flex-col gap-3 border-t-[3px] border-r border-t-[var(--md-green-500)] border-r-[var(--vc-edge)] bg-[var(--vc-rail-bg)] px-3 py-4 shadow-[0_24px_48px_rgba(6,78,59,0.14)] transition-transform duration-200 motion-reduce:transition-none',
          navOpen ? 'translate-x-0' : '-translate-x-[105%]',
          'lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-auto lg:translate-x-0 lg:shadow-none',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <BrandMark audience={audience} onLinkClick={onLinkClick} />
          <button
            type="button"
            onClick={() => setNavOpen(false)}
            aria-label="Close menu"
            className="mt-1 rounded-lg p-1.5 text-slate-500 transition hover:bg-white hover:text-[var(--md-ink)] lg:hidden"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <nav className="grid gap-1">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={onLinkClick} className={sidebarLinkClass}>
              <Icon className="size-4 shrink-0 opacity-80" aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>

        {railFoot}
      </aside>

      {/* Only ever hit-testable while the drawer is open; the rail at `lg` has no overlay. */}
      {navOpen ? (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setNavOpen(false)}
          className="fixed inset-0 z-30 bg-slate-900/35 lg:hidden"
        />
      ) : null}

      <div className="flex min-w-0 flex-col pb-24 lg:pb-8">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-t-[3px] border-b border-t-[var(--md-green-500)] border-b-[var(--vc-edge)] bg-[var(--vc-bar-bg)] px-[var(--vc-gutter)] py-3 backdrop-blur">
          {/* Left, unlike the marketing and general headers' right-hand menu: this opens the
              side rail, which slides in from the left, not a menu of header actions. */}
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="Open menu"
            aria-expanded={navOpen}
            aria-controls={railId}
            className="flex size-10 shrink-0 items-center justify-center rounded-full border border-[var(--vc-edge)] bg-white text-[var(--md-ink)] transition hover:bg-slate-50 lg:hidden"
          >
            <Menu className="size-5" aria-hidden />
          </button>

          <div className="min-w-0 flex-1">
            {/*
              The one `h1` on every console screen. A page that set its own would compete
              with this for the document outline, so the surfaces below carry `h2`s.
            */}
            <h1 className="font-display truncate text-xl font-bold">{title}</h1>
            <p className="truncate text-xs text-[var(--md-muted)]">{subtitle}</p>
          </div>

          {headerActions ? (
            <div className="flex shrink-0 items-center gap-3">{headerActions}</div>
          ) : null}
        </header>

        {banners}

        <main className="flex-1 px-[var(--vc-gutter)] pt-4 pb-6">
          {children ?? (
            /* A page chunk still downloading loads here, with the chrome around it. */
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          )}
        </main>
      </div>

      {/* Bottom bar on small screens: a vendor working the counter is on a phone. */}
      {/*
        Below the backdrop, not beside it. At the same stacking level the later element in
        the DOM wins, which left this bar bright and tappable over a dimmed page whenever
        the drawer was open.

        The bottom inset keeps the labels clear of a home indicator.
      */}
      <nav
        aria-label={`${audience} sections`}
        className="fixed inset-x-0 bottom-0 z-20 flex gap-1 border-t border-[var(--vc-edge)] bg-white/95 px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] backdrop-blur lg:hidden"
      >
        {mobileNav.map(({ to, short, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} onClick={onLinkClick} className={bottomLinkClass}>
            <Icon className="size-5" aria-hidden />
            {short}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
