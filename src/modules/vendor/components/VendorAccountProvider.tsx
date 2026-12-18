import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { deriveStoreState } from '@/modules/vendor/lib/store-state'
import {
  contextSnapshotMayReplace,
  invalidateVendorContext,
  loadVendorContext,
  peekVendorContext,
} from '@/modules/vendor/lib/vendor-context-cache'
import {
  VendorAccountContext,
  type VendorAccount,
  type VendorWorkspaceMode,
} from '@/modules/vendor/hooks/use-vendor-account'
import {
  getErrorMessage,
  isApiError,
  isLiveApi,
  mapVendorPlan,
  vendorOnboardingService,
  type VendorContext,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { Button, EmptyState, LoadError, PageLoaderScreen } from '@/shared/components'

export type VendorAccountErrorContext = {
  error: string
  status?: number
  reload: () => void
}

export type VendorAccountProviderProps = {
  children: ReactNode
  vendorId?: string
  mode?: VendorWorkspaceMode
  basePath?: string
  renderError?: (ctx: VendorAccountErrorContext) => ReactNode
}

/**
 * Loads the vendor account once and shares it with every dashboard surface.
 *
 * The cache filled at sign-in is checked first, so a vendor arriving from login pays
 * nothing. Only a direct visit to a dashboard URL costs a request, and it is the narrow
 * context read rather than the full account hydration the wizard needs.
 *
 * In `managed` mode, an administrator inspects or edits a store by explicit `vendorId`
 * under `/admin/stores/:vendorId`. Context loading, caching, and stale-response guards
 * key solely on the explicit `vendorId` and never compare against or mutate the signed-in
 * user's own `vendorId` or header hint.
 */
export function VendorAccountProvider({
  children,
  vendorId: explicitVendorId,
  mode = 'vendor',
  basePath = '/vendor',
  renderError,
}: VendorAccountProviderProps) {
  const sessionVendorId = useAuthStore((s) => s.user?.vendorId)
  const memberships = useAuthStore((s) => s.user?.vendors)
  const vendorId = mode === 'managed' ? explicitVendorId : (explicitVendorId ?? sessionVendorId)
  const rememberHeaderHint = mode !== 'managed'

  const vendorIdRef = useRef(vendorId)
  vendorIdRef.current = vendorId

  const isCurrentVendor = useCallback(
    (targetVendorId: string) => {
      if (vendorIdRef.current !== targetVendorId) return false
      if (mode === 'managed' || explicitVendorId !== undefined) return true
      return useAuthStore.getState().user?.vendorId === targetVendorId
    },
    [mode, explicitVendorId],
  )

  /**
   * The context is held **with the id it was loaded for**, not on its own.
   *
   * `selectVendor()` or managed-store navigation can change `vendorId` without remounting
   * this provider. Keeping the context alone made the freshness check "have I loaded
   * anything?", so a second store would have been rendered with the first store's figures
   * until something remounted. Pairing them makes the check "have I loaded *this* store?",
   * and the key compared is the one used to fetch rather than a field the backend fills in.
   */
  const [loaded, setLoaded] = useState<{ vendorId: string; context: VendorContext } | null>(() => {
    if (!vendorId) return null
    const cached = peekVendorContext(vendorId)
    return cached ? { vendorId, context: cached } : null
  })
  const loadedRef = useRef(loaded)
  const [loadError, setLoadError] = useState<{
    vendorId: string
    message: string
    status?: number
  } | null>(null)
  const [contextStale, setContextStale] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const refreshClaim = useRef(0)

  const reload = useCallback(() => {
    refreshClaim.current += 1
    if (vendorId) invalidateVendorContext(vendorId)
    loadedRef.current = null
    setLoaded(null)
    setLoadError(null)
    setContextStale(false)
    setReloadToken((token) => token + 1)
  }, [vendorId])

  const refreshContext = useCallback(async (): Promise<VendorContext> => {
    if (!vendorId) throw new Error('Choose a vendor before refreshing billing.')
    // Asked for a store this provider has left, such as by a save that finished late: claiming
    // the refresh would discard the read of the store now on screen.
    if (!isCurrentVendor(vendorId)) throw new Error('The selected vendor changed during refresh.')
    const claim = ++refreshClaim.current
    invalidateVendorContext(vendorId)
    try {
      const context = await loadVendorContext(
        vendorId,
        (id) => vendorOnboardingService.getVendorContext(id),
        { rememberHeaderHint },
      )
      if (claim !== refreshClaim.current || !isCurrentVendor(vendorId)) {
        throw new Error('The selected vendor changed during refresh.')
      }
      const previous = loadedRef.current
      if (previous?.vendorId === vendorId && !contextSnapshotMayReplace(previous.context, context)) {
        invalidateVendorContext(vendorId)
        throw new Error('Vendor context is older than the last confirmed billing status. Please refresh.')
      }
      loadedRef.current = { vendorId, context }
      setLoaded(loadedRef.current)
      setLoadError(null)
      setContextStale(false)
      return context
    } catch (cause) {
      if (claim === refreshClaim.current && isCurrentVendor(vendorId)) setContextStale(true)
      throw cause
    }
  }, [vendorId, rememberHeaderHint, isCurrentVendor])

  useEffect(() => {
    if (!vendorId || loaded?.vendorId === vendorId) return
    let cancelled = false
    const claim = ++refreshClaim.current

    // A failure recorded against the previous store must not survive into this one.
    setLoadError((prev) => (prev?.vendorId === vendorId ? null : prev))

    void loadVendorContext(
      vendorId,
      (id) => vendorOnboardingService.getVendorContext(id),
      { rememberHeaderHint },
    )
      .then((context) => {
        if (!cancelled && claim === refreshClaim.current && isCurrentVendor(vendorId)) {
          loadedRef.current = { vendorId, context }
          setLoaded(loadedRef.current)
          setLoadError(null)
          setContextStale(false)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled && claim === refreshClaim.current && isCurrentVendor(vendorId)) {
          setLoadError({
            vendorId,
            message: getErrorMessage(err, 'Could not load your store'),
            status: isApiError(err) ? err.status : undefined,
          })
        }
      })

    return () => {
      cancelled = true
      refreshClaim.current += 1
    }
  }, [vendorId, loaded, reloadToken, rememberHeaderHint, isCurrentVendor])

  const account = useMemo<VendorAccount | null>(() => {
    if (!vendorId || !loaded || loaded.vendorId !== vendorId) return null
    const { context } = loaded

    // Demo reads its seeded context, an approved, active, completed store, without the
    // live-backend approval compensation. That compensation is for a vendor's own console;
    // a managed store keeps its real pending approval so it reads "under review" exactly as
    // `/admin/vendors` does, and never offers storefront links that 404 until approval.
    return {
      vendorId,
      mode,
      basePath,
      context,
      storeState: deriveStoreState(context, {
        coercePendingApproval: isLiveApi() && mode !== 'managed',
      }),
      plan: mapVendorPlan(context),
      contextStale,
      refreshContext,
      reload,
    }
  }, [vendorId, mode, basePath, loaded, reload, refreshContext, contextStale])

  /**
   * A session that holds several stores resolves no `vendorId`, deliberately — picking
   * the first would silently choose one. The dashboard says so rather than requesting a
   * store id it does not have; the previous pages fell back to the demo id `'r1'` and
   * asked the live API about somebody else's store.
   */
  if (!vendorId) {
    if (mode === 'managed') {
      if (renderError) {
        return <>{renderError({ error: 'Store not found.', status: 404, reload })}</>
      }
      return (
        <div className="grid min-h-dvh place-items-center bg-background p-4">
          <LoadError className="justify-items-center" onRetry={reload} />
        </div>
      )
    }

    const several = (memberships?.length ?? 0) > 1
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <EmptyState
          title={several ? 'Choose a store' : 'No store on this account'}
          description={
            several
              ? 'This account manages more than one store, and picking between them is not built yet. Sign in again from the store you want to manage.'
              : 'This account has no store yet. Set one up to get a dashboard.'
          }
        />
        {!several ? (
          <div className="mt-4 flex justify-center">
            <Link to="/onboarding">
              <Button>Set up your store</Button>
            </Link>
          </div>
        ) : null}
      </div>
    )
  }

  const error = loadError?.vendorId === vendorId ? loadError : null

  if (error) {
    if (renderError) {
      return <>{renderError({ error: error.message, status: error.status, reload })}</>
    }
    return (
      <div className="grid min-h-dvh place-items-center bg-background p-4">
        <LoadError className="justify-items-center" onRetry={reload} />
      </div>
    )
  }

  if (!account) return <PageLoaderScreen />

  return <VendorAccountContext.Provider value={account}>{children}</VendorAccountContext.Provider>
}
