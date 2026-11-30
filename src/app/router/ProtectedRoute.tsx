import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { homePathForUser, loginPathForRole } from '@/app/router/role-home'
import { getCachedStore } from '@/modules/storefront/hooks/useStorePage'
import { customerLoginLink } from '@/modules/storefront/lib/cart-nav'
import { storeIdFromPath } from '@/modules/storefront/lib/store-paths'
import { getAccessToken, getRefreshToken } from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { PageLoader, PageLoaderScreen } from '@/shared/components'
import type { UserRole } from '@/shared/types'

type ProtectedRouteProps = {
  /** customer → storefront account flows; vendor → /vendor (store-setup); admin → /admin */
  roles?: UserRole[]
}

export function ProtectedRoute({ roles }: ProtectedRouteProps) {
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const isHydrated = useAuthStore((s) => s.isHydrated)
  const clearSession = useAuthStore((s) => s.clearSession)
  // A merely expired access token is still recoverable through refresh, so credentials
  // count as present while either token exists.
  const hasCredentials = Boolean(getAccessToken() || getRefreshToken())

  useEffect(() => {
    if (isHydrated && user && !getAccessToken() && !getRefreshToken()) {
      clearSession()
    }
  }, [isHydrated, user, clearSession])

  // The customer guard sits inside RootLayout, under its header; the vendor guard has no layout.
  if (!isHydrated) return roles?.includes('customer') ? <PageLoader /> : <PageLoaderScreen />

  if (!user || !hasCredentials) {
    const intended = roles?.length === 1 ? roles[0] : undefined
    const from = `${location.pathname}${location.search}`
    if (intended === 'customer' || (!intended && storeIdFromPath(from))) {
      const shopId = storeIdFromPath(from)
      const cached = shopId ? getCachedStore(shopId) : null
      const login = customerLoginLink(
        from,
        cached ? { name: cached.name, logoUrl: cached.theme?.logoImage } : undefined,
      )
      return <Navigate to={login.to} replace state={login.state} />
    }
    return <Navigate to={loginPathForRole(intended)} replace state={{ from: location.pathname }} />
  }

  // The admin side needs ADMIN among the verified roles. Anyone else signed in goes back to
  // their own side rather than to a sign-in screen that cannot grant it.
  if (roles?.includes('admin')) {
    if (!user.roles.includes('admin')) return <Navigate to={homePathForUser(user)} replace />
    return <Outlet />
  }

  // The vendor and admin sides share one sign-in: an administrator who is also a vendor opens
  // the vendor side without another OTP. The Vendor | Admin switch sets the active role.
  if (roles?.includes('vendor') && user.role === 'admin' && user.roles.includes('vendor')) {
    return <Outlet />
  }

  // The active login decides the session. A customer OTP must not open /vendor, and a
  // vendor OTP must not open customer orders, even when the same phone has both roles.
  if (roles && !roles.includes(user.role)) {
    const needed = roles[0]
    return <Navigate to={loginPathForRole(needed)} replace state={{ from: location.pathname }} />
  }

  return <Outlet />
}
