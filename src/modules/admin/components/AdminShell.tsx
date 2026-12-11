import { type ReactNode } from 'react'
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

/** What the top bar calls the screen below it: the label of the nav entry whose path it is under. */
function pageTitle(pathname: string): string {
  return NAV.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))?.label ?? 'Admin'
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

/**
 * Says whose work this side is, under the top bar of every admin page. The reference's banner
 * is a note to whoever edits that file; this keeps its shape with words for the administrator.
 */
function AdminBanner() {
  return (
    <div
      role="note"
      className="mx-[var(--vc-gutter)] mt-4 rounded-[var(--vc-radius)] border border-[var(--vc-tint-line)] bg-[image:var(--vc-banner)] px-4 py-3 text-sm text-slate-700 dark:text-slate-200"
    >
      <strong className="font-semibold">Admin.</strong> You look after the shared catalog and see every store. Each
      vendor manages only their own store.
    </div>
  )
}

/** Admin chrome frame around custom inline content (such as managed-store load errors). */
export function AdminChromeFrame({
  title,
  subtitle = 'Platform catalog',
  children,
}: {
  title: string
  subtitle?: string
  children: ReactNode
}) {
  return (
    <DashboardShell
      audience="Admin"
      nav={NAV}
      mobileNav={NAV}
      title={title}
      subtitle={subtitle}
      railHead={<SideSwitch current="admin" />}
      railFoot={<RailFoot />}
    >
      {children}
    </DashboardShell>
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
      banners={<AdminBanner />}
    />
  )
}
