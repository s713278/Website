import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { ADMIN_HOME_HREF } from '@/app/router/role-home'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { PageLoaderScreen } from '@/shared/components'

/**
 * Keeps administrators out of vendor setup, whose routes sit outside `ProtectedRoute`.
 *
 * It wraps every surface that binds the browser draft, so for an administrator the draft is
 * neither read nor created. Everyone else passes through, signed in or not.
 */
export function VendorSetupGate({ children }: { children: ReactNode }) {
  const isAdmin = useAuthStore((state) => state.user?.roles.includes('admin') ?? false)
  const isHydrated = useAuthStore((state) => state.isHydrated)

  if (!isAdmin) return children
  // Until restoration finishes, a saved administrator may turn out to be signed out.
  return isHydrated ? <Navigate to={ADMIN_HOME_HREF} replace /> : <PageLoaderScreen />
}
