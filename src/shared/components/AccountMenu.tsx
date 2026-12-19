import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { ClipboardList, LayoutDashboard, LogOut, Store, User } from 'lucide-react'
import { homePathForRole } from '@/app/router/role-home'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { accountLabel } from '@/shared/lib/account-label'

/**
 * The signed-in account's avatar menu, shared by every header. Renders nothing signed out;
 * each header keeps its own Sign in link for that. `onSignOut` lets a header close its own
 * mobile menu, which would otherwise stay open showing the signed-out actions. A vendor's
 * `storeHref` replaces Dashboard once the header shows Dashboard in its bar instead; it opens in a
 * new tab, so the vendor's own page stays put.
 *
 * `onStorefront` marks a storefront that knows its store, and `ordersHref` is that store's orders
 * page. An administrator is offered My orders only there; elsewhere they get Dashboard, unless
 * `dashboardInBar` says the header already shows it.
 */
export function AccountMenu({
  onStorefront,
  ordersHref,
  storeHref,
  dashboardInBar = false,
  onSignOut,
  className,
}: {
  onStorefront: boolean
  ordersHref?: string
  storeHref?: string | null
  dashboardInBar?: boolean
  onSignOut?: () => void
  className?: string
}) {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  if (!user) return null

  const label = accountLabel(user)
  const vendor = user.role === 'vendor'
  const adminOutsideStorefront = user.role === 'admin' && !onStorefront
  const showsDestination = !(adminOutsideStorefront && dashboardInBar)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          'inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700 outline-none transition hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-[var(--store-theme,var(--md-green-600))]/40 sm:size-10',
          className,
        )}
        aria-label="Account"
        title="Account"
      >
        <User className="size-[1.125rem]" strokeWidth={1.75} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {label ? (
          <>
            <DropdownMenuLabel className="px-2 py-1.5">
              <p className="truncate text-sm font-semibold text-slate-900">{label}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        ) : null}
        {showsDestination ? (
          <>
            <DropdownMenuItem asChild>
              {vendor && storeHref ? (
                <Link to={storeHref} target="_blank" rel="noopener noreferrer">
                  <Store />
                  Store
                </Link>
              ) : vendor || adminOutsideStorefront ? (
                <Link to={homePathForRole(user.role)}>
                  <LayoutDashboard />
                  Dashboard
                </Link>
              ) : (
                <Link to={ordersHref ?? '/orders'}>
                  <ClipboardList />
                  My orders
                </Link>
              )}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            onSignOut?.()
            void logout()
          }}
        >
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
