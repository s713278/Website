import { ClipboardList, Gauge, LayoutDashboard, Package, Settings, Share2, SlidersHorizontal, Users } from 'lucide-react'
import type { VendorWorkspaceMode } from '@/modules/vendor/hooks/use-vendor-account'
import type { DashboardNavItem } from '@/shared/components'

/**
 * The six surfaces of the console, in the order a vendor works through them.
 *
 * The first four and their labels are the shared design's, from
 * `design-reference/dashboard.html` — including "Store & Share", which says what that
 * screen is for where "Storefront" only said what it showed. Plan is the sixth: the
 * reference predates it, and it is one of the three surfaces v1 must carry.
 *
 * A managed store has Store setup in place of Plan; a vendor's own setup is `/onboarding`.
 * It follows the first four, so the bottom bar, which carries only those, is unchanged.
 *
 * `short` is the bottom bar's label. A tab strip four across on a 390px screen has room
 * for one word.
 */
export function buildVendorNav(basePath: string, mode: VendorWorkspaceMode): DashboardNavItem[] {
  const overviewPath = mode === 'managed' ? `${basePath}/overview` : basePath
  const items: DashboardNavItem[] = [
    { to: overviewPath, label: 'Overview', short: 'Overview', icon: LayoutDashboard, end: true },
    { to: `${basePath}/orders`, label: 'Orders', short: 'Orders', icon: ClipboardList, end: false },
    { to: `${basePath}/customers`, label: 'Customers', short: 'Customers', icon: Users, end: false },
    { to: `${basePath}/products`, label: 'Products', short: 'Products', icon: Package, end: false },
    ...(mode === 'managed'
      ? [{ to: `${basePath}/setup`, label: 'Store setup', short: 'Setup', icon: SlidersHorizontal, end: false }]
      : []),
    { to: `${basePath}/storefront`, label: 'Store & Share', short: 'Share', icon: Share2, end: false },
    ...(mode === 'vendor'
      ? [{ to: `${basePath}/plan`, label: 'Plan', short: 'Plan', icon: Gauge, end: false }]
      : []),
    { to: `${basePath}/settings`, label: 'Settings', short: 'Settings', icon: Settings, end: false },
  ]
  return items
}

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
export function vendorPageTitle(pathname: string, basePath = '/vendor'): string {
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
  if (relative === '/setup' || relative === '/setup/') return 'Store setup'
  if (relative.startsWith('/storefront')) return 'Store & Share'
  if (relative.startsWith('/plan')) return 'Plan'
  if (relative.startsWith('/settings')) return 'Settings'
  return 'Overview'
}
