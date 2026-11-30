import { LayoutDashboard, Package, Store, Tags } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { SideSwitch } from '@/shared/auth/components/SideSwitch'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { Button, DashboardShell, type DashboardNavItem } from '@/shared/components'

/**
 * The admin dashboard's surfaces. Each one joins this list only once its screen exists, so
 * the sidebar never opens an empty page.
 */
const NAV: DashboardNavItem[] = [
  { to: '/admin/overview', label: 'Overview', short: 'Overview', icon: LayoutDashboard, end: false },
  { to: '/admin/vendors', label: 'Vendors', short: 'Vendors', icon: Store, end: false },
  { to: '/admin/categories', label: 'Categories', short: 'Categories', icon: Tags, end: false },
  { to: '/admin/products', label: 'Products', short: 'Products', icon: Package, end: false },
]

/** What the top bar calls the screen below it, read off the path as the vendor shell does. */
function pageTitle(pathname: string): string {
  if (pathname.startsWith('/admin/overview')) return 'Overview'
  if (pathname.startsWith('/admin/vendors')) return 'Vendors'
  if (pathname.startsWith('/admin/products')) return 'Products'
  if (pathname.startsWith('/admin/categories')) return 'Categories'
  return 'Admin'
}

/** The rail's foot: the way out. Signing out ends every side of the session. */
function RailFoot() {
  const logout = useAuthStore((s) => s.logout)
  return (
    <div className="mt-auto grid gap-2.5 border-t border-[var(--vc-edge)] px-2 pt-3">
      <Button variant="outline" size="sm" fullWidth className="rounded-full" onClick={() => void logout()}>
        Sign out
      </Button>
    </div>
  )
}

/** The administrator's dashboard: the shared shell with the admin navigation. */
export function AdminShell() {
  const { pathname } = useLocation()
  return (
    <DashboardShell
      audience="Admin"
      nav={NAV}
      mobileNav={NAV}
      title={pageTitle(pathname)}
      subtitle="Platform catalog"
      railHead={<SideSwitch current="admin" />}
      railFoot={<RailFoot />}
    />
  )
}
