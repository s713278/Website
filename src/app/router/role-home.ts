import type { OnboardingEntry } from '@/modules/vendor/lib/onboarding-entry'
import type { User, UserRole } from '@/shared/types'

/** Vendor setup route (React page). New vendors run the onboarding wizard first. */
export const VENDOR_ONBOARDING_HREF = '/onboarding'

/** The admin dashboard's root. */
export const ADMIN_HOME_HREF = '/admin'

export function homePathForRole(role: UserRole) {
  if (role === 'admin') return ADMIN_HOME_HREF
  return role === 'vendor' ? '/vendor' : '/cart'
}

/** An administrator signs in on either screen; the vendor screen also hosts the demo admin. */
export function loginPathForRole(role?: UserRole) {
  return role === 'vendor' || role === 'admin' ? '/vendor/login' : '/login'
}

function isSafePath(path: string) {
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('://')
}

export function homePathForUser(user: User) {
  return homePathForRole(user.role)
}

const SHOP_ROLES: readonly User['role'][] = ['customer', 'vendor', 'admin']

/**
 * Shop cart, add, checkout, and orders.
 * Any signed-in role can shop. The active role stays as it is: a vendor stays a vendor
 * and an admin stays an admin. A signed-out visitor still has to use the customer login.
 */
export function canShopAsCustomer(user: User | null | undefined): boolean {
  return !!user && SHOP_ROLES.includes(user.role)
}

/**
 * Where a vendor lands, given what their account actually holds.
 *
 * A vendor who has already submitted their store has no unfinished setup, so sending
 * them to the wizard is wrong — they go to the dashboard. `/onboarding` stays reachable
 * on purpose: opening it deliberately shows the submitted store's status, link and QR.
 *
 * `entry` is `null` when the account could not be read. Setup is the safe default: a
 * vendor who still needs it must never be stranded on a dashboard with no route back.
 */
export function vendorLandingPath(entry: OnboardingEntry | null) {
  return entry?.kind === 'submitted' ? homePathForRole('vendor') : VENDOR_ONBOARDING_HREF
}

/**
 * Where a session lands after signing in.
 *
 * The login screen chooses the session. A customer login stays on the shop, even when
 * the same phone also has a vendor role. A vendor login stays on vendor setup or the
 * dashboard. The two sides do not share one landing. An administrator lands in the admin
 * dashboard from either screen.
 *
 * `entry` carries the vendor's account state when the caller has already resolved it,
 * so a submitted store is not routed into setup only to be bounced out again.
 */
function customerResumePath(from: string) {
  if (from === '/checkout' || from === '/orders') return from
  if (from === '/cart') return '/'
  if (!from.startsWith('/stores')) return from

  const pathname = from.split('?')[0]
  const cartOnShop = /^\/stores\/([^/]+)\/cart\/?$/.exec(pathname)
  return cartOnShop ? `/stores/${cartOnShop[1]}` : from
}

export function resumePathAfterLogin(
  user: User,
  from?: string | null,
  entry?: OnboardingEntry | null,
) {
  if (user.role === 'admin') return ADMIN_HOME_HREF
  if (user.role === 'vendor') return vendorLandingPath(entry ?? null)

  if (
    from &&
    isSafePath(from) &&
    (from === '/checkout' || from === '/orders' || from === '/cart' || from.startsWith('/stores'))
  ) {
    return customerResumePath(from)
  }

  // A customer who signs in with no shopping page to return to lands on the store directory.
  // (Was '/' before; restore that if the directory stays hidden past the first production phase.)
  return '/stores'
}
