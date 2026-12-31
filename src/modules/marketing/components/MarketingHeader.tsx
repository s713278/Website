import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronDown, Menu, X } from 'lucide-react'
import logoDarkMd from '@/assets/logo_dark_md.png'
import { AccountMenu } from '@/shared/components'
import { cn } from '@/shared/lib/utils'
import { useHeaderActions } from '../hooks/useHeaderActions'
import { HeaderActionButton } from './HeaderActionButton'

const NAV: { label: string; href?: string; to: string }[] = [
  { label: 'About Us', href: '#about', to: '/about' },
  { label: 'Neighbourhood Market', to: '/stores' },
  { label: 'Demo Stores', to: '/demo-stores' },
  { label: 'Features', href: '#features', to: '/features' },
  { label: 'Pricing', href: '#pricing', to: '/pricing' },
]

function SectionLink({
  hash,
  pathname,
  className,
  onClick,
  children,
}: {
  hash: string
  pathname: string
  className?: string
  onClick?: () => void
  children: string
}) {
  // On the home page a hash only scrolls. From any other page a plain address reloads the app,
  // so the router link changes the page without loading it again.
  if (pathname === '/') {
    return (
      <a href={hash} className={className} onClick={onClick}>
        {children}
      </a>
    )
  }
  return (
    <Link to={{ pathname: '/', hash: hash.slice(1) }} className={className} onClick={onClick}>
      {children}
    </Link>
  )
}

function BrandMark() {
  return (
    <Link to="/" aria-label="Mithra Direct home">
      <img
        src={logoDarkMd}
        alt="Mithra Direct — Shop Local, Support Local, Grow Together"
        className="h-10 w-auto sm:h-11"
      />
    </Link>
  )
}

export function MarketingHeader() {
  const [open, setOpen] = useState(false)
  const [resourcesOpen, setResourcesOpen] = useState(false)
  // The onboarding wizard mounts this header, so these follow the vendor's account rather
  // than showing a login link to someone part-way through store setup.
  const { actions, storeHref } = useHeaderActions()

  // On the landing page the hero runs underneath the header, so at the top of the page the
  // header lets its background through. Once the page scrolls (or the menu opens over it) it
  // goes back to the solid bar every other page uses.
  const { pathname } = useLocation()
  const onHome = pathname === '/'
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    if (!onHome) return
    const update = () => setScrolled(window.scrollY > 8)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [onHome])
  const clear = onHome && !scrolled && !open

  return (
    <header
      className={cn(
        'sticky top-0 z-40 border-b transition-[background-color,border-color] duration-300',
        clear ? 'border-transparent bg-transparent' : 'border-emerald-100/70 bg-white/95 backdrop-blur',
      )}
    >
      {/* Same gutter and measure as the landing sections (padding outside the max-width box), so
          the logo and the last action sit on the same edges as the content. The links and both
          actions need about 1050px, more than the 960px a 1024 viewport leaves, so the menu
          button takes over until `xl`. */}
      <div className="marketing-gutter">
        <div data-marketing-header-bar className="marketing-measure flex h-(--header-height) items-center justify-between gap-6">
          {/* Logo and links read as one group; the actions stand apart on the right. */}
          <div className="flex items-center gap-10">
            <BrandMark />

            <nav className="hidden items-center gap-6 text-sm font-medium text-slate-700 xl:flex">
              {NAV.map((item) =>
                item.href && pathname === '/' ? (
                  <SectionLink key={item.label} hash={item.href} pathname={pathname} className="hover:text-emerald-700">
                    {item.label}
                  </SectionLink>
                ) : (
                  <Link
                    key={item.label}
                    to={item.to}
                    aria-current={pathname === item.to ? 'page' : undefined}
                    className={cn('hover:text-emerald-700', pathname === item.to && 'text-emerald-700')}
                  >
                    {item.label}
                  </Link>
                ),
              )}
              <div className="relative">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 hover:text-emerald-700"
                  onClick={() => setResourcesOpen((v) => !v)}
                  aria-expanded={resourcesOpen}
                >
                  Resources <ChevronDown className="size-4 opacity-70" />
                </button>
                {resourcesOpen ? (
                  <div className="absolute right-0 top-full mt-2 w-44 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                    <SectionLink
                      hash="#how-it-works"
                      pathname={pathname}
                      className="block rounded-lg px-3 py-2 text-sm hover:bg-emerald-50"
                      onClick={() => setResourcesOpen(false)}
                    >
                      How it works
                    </SectionLink>
                    <a
                      href="mailto:mithradirect@gmail.com?subject=Support"
                      className="block rounded-lg px-3 py-2 text-sm hover:bg-emerald-50"
                      onClick={() => setResourcesOpen(false)}
                    >
                      Help & support
                    </a>
                  </div>
                ) : null}
              </div>
            </nav>
          </div>

          {/* The account menu stays in the bar at every width, beside the menu button. */}
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-3 xl:flex">
              {actions.map((action) => (
                <HeaderActionButton key={action.label} action={action} newTab />
              ))}
            </div>
            <AccountMenu
              onStorefront={false}
              storeHref={storeHref}
              dashboardInBar={actions.some((action) => action.kind === 'dashboard')}
              onSignOut={() => setOpen(false)}
            />
            <button
              type="button"
              className="inline-flex size-10 items-center justify-center rounded-full border border-slate-200 xl:hidden"
              aria-label={open ? 'Close menu' : 'Open menu'}
              aria-expanded={open}
              aria-controls="marketing-header-menu"
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>
      </div>

      <div
        id="marketing-header-menu"
        className={cn('marketing-gutter border-t border-slate-100 bg-white py-4 xl:hidden', !open && 'hidden')}
      >
        <div className="marketing-measure flex flex-col gap-3 text-sm font-medium text-slate-700">
          {NAV.map((item) =>
            item.href && pathname === '/' ? (
              <SectionLink key={item.label} hash={item.href} pathname={pathname} onClick={() => setOpen(false)}>
                {item.label}
              </SectionLink>
            ) : (
              <Link
                key={item.label}
                to={item.to}
                aria-current={pathname === item.to ? 'page' : undefined}
                className={cn('hover:text-emerald-700', pathname === item.to && 'text-emerald-700')}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </Link>
            ),
          )}
          {actions.map((action) => (
            <HeaderActionButton
              key={action.label}
              action={action}
              mobile
              newTab
              onNavigate={() => setOpen(false)}
            />
          ))}
        </div>
      </div>
    </header>
  )
}
